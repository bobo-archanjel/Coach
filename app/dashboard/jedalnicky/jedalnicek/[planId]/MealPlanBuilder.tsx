"use client";

import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { MealEntryRow } from "./MealEntryRow";
import { AddMealDayDialog } from "./AddMealDayDialog";
import { MealDayActions } from "./MealDayActions";
import { MacroChips } from "./MacroChips";
import { MealPublishActions } from "./MealPlanControls";
import { saveMealPlanDaysAction, type MealEntry } from "../actions";
import type { PortionUnit } from "@/lib/portions";
import { MEAL_SLOT_ORDER, scaleFoodMacros, sumMacros, type MealSlot } from "@/lib/meals";
import type { FoodSource, PortalFoodOption } from "@/lib/portal/types";
import { FoodPickerSheet } from "@/app/components/food/FoodPickerSheet";
import { AddRecipeDialog } from "./AddRecipeDialog";
import type { RecipeCardData } from "@/lib/recipesData";
import { MealSlotSection } from "@/app/components/food/MealSlotSection";
import food from "@/app/components/food/food.module.css";
import styles from "./builder.module.css";
import dashStyles from "../../../dashboard.module.css";
import { EmptyDayCard } from "@/app/components/EmptyDayCard";
import { useActiveTabInView } from "@/app/components/useActiveTabInView";
import wb from "@/app/components/workoutBuilder.module.css";

/** Riadok knižnice potravín (page.tsx: globálna knižnica + vlastné potraviny trénera). */
export interface LibraryFood {
  id: string;
  name: string;
  /** "import" = generická potravina (CIQUAL) — v paneli sa hľadá spolu s Open Food Facts */
  source?: FoodSource;
  kcal_100g: number;
  protein_100g: number;
  carbs_100g: number;
  fat_100g: number;
  /** porcie (0066) — chýbajú pred spustením migrácie */
  serving_g?: number | null;
  unit_base?: "g" | "ml";
  piece_g?: number | null;
  package_g?: number | null;
}

const toOption = (f: LibraryFood): PortalFoodOption => ({
  foodId: f.id,
  name: f.name,
  kcal100g: Number(f.kcal_100g),
  protein100g: Number(f.protein_100g),
  carbs100g: Number(f.carbs_100g),
  fat100g: Number(f.fat_100g),
  source: f.source,
  servingGrams: f.serving_g ?? null,
  unitBase: f.unit_base ?? "g",
  pieceGrams: f.piece_g ?? null,
  packageGrams: f.package_g ?? null,
});

interface Day {
  /** "new-…" = deň pridaný lokálne, v DB ešte nie je */
  id: string;
  day_number: number;
  name: string;
  meals: MealEntry[];
}

const NEW_PREFIX = "new-";
/** rovnaký limit ako saveMealPlanDaysAction (actions.ts) */
const MAX_DAYS = 31;

// crypto.randomUUID existuje len v secure contexte — na iPhone cez LAN (http://192.168…)
// by spadol. Server aj tak overí formát a prípadne pridelí vlastné ID.
function localId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Builder jedálnička. Úpravy (dni, potraviny, gramáže) sa držia LOKÁLNE a do DB idú
 * až na pokyn — predtým sa každý klik hneď zapísal, takže zverejnený jedálniček sa
 * klientovi menil priebežne a nechcená zmena sa nedala vziať späť. Koncept sa ukladá
 * len horným „Uložiť a poslať" (bez duplicitnej spodnej lišty); zverejnený jedálniček
 * má dole lištu „Uložiť zmeny" / „Zahodiť" (vráti posledný uložený stav).
 *
 * Deň = riadky jedál (Raňajky … Iné, zbalené ako v denníku klienta); „+“ otvorí panel
 * FoodPickerSheet pre to jedlo — Knižnica, značky online, skener, nová potravina.
 */
export function MealPlanBuilder({
  planId,
  published,
  days,
  library,
  recipientCount = 0,
  recipes = null,
}: {
  planId: string;
  published: boolean;
  days: Day[];
  library: LibraryFood[];
  /** ďalší príjemcovia konceptu (šablóna pre viacerých klientov, 0052) */
  recipientCount?: number;
  /** recepty trénera pre „Pridať recept“ (0094); null = tarifa ich nemá alebo migrácia ešte nebehla → tlačidlo sa neukáže */
  recipes?: RecipeCardData[] | null;
}) {
  const t = useTranslations("mealPlans.builder");
  const tl = useTranslations("labels");
  const tr = useTranslations("recipes.builder");
  const [saved, setSaved] = useState(days);
  const [draft, setDraft] = useState(days);
  const [activeDayId, setActiveDayId] = useState<string | null>(days[0]?.id ?? null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [savePending, startSave] = useTransition();
  // Knižnica pre panel — plus potraviny, ktoré tréner založí počas práce (do DB idú hneď,
  // stránka ich pri ďalšom načítaní dodá sama).
  const [libraryOptions, setLibraryOptions] = useState(() => library.map(toOption));
  const [expanded, setExpanded] = useState<ReadonlySet<MealSlot>>(() => new Set());
  const [addSlot, setAddSlot] = useState<MealSlot | null>(null);
  const [addingRecipe, setAddingRecipe] = useState(false);
  // okno „+ deň“; dráha dní (mobil) posunie vybraný deň do záberu
  const [addingDay, setAddingDay] = useState(false);
  const tabsRef = useRef<HTMLDivElement>(null);
  useActiveTabInView(tabsRef, activeDayId);
  const toggleSlot = (slot: MealSlot) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(slot)) next.delete(slot);
      else next.add(slot);
      return next;
    });

  // Nová serverová pravda (po uložení) → prepíše lokálny stav. Revalidácia z iného
  // dôvodu (premenovanie jedálnička, zverejnenie) dni nemení → rozpracované úpravy ostanú.
  const daysKey = JSON.stringify(days);
  useEffect(() => {
    // Práve uložený nový deň dostal skutočné ID — ostaň na ňom (poradie = day_number).
    setActiveDayId((prev) => {
      if (!prev?.startsWith(NEW_PREFIX)) return prev;
      return days[draft.findIndex((d) => d.id === prev)]?.id ?? prev;
    });
    setSaved(days);
    setDraft(days);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [daysKey]);

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(saved), [draft, saved]);

  // Ak aktívny deň zmizol alebo ešte nebol vybraný, spadni na prvý dostupný.
  useEffect(() => {
    if (draft.length === 0) {
      if (activeDayId !== null) setActiveDayId(null);
      return;
    }
    if (!draft.some((d) => d.id === activeDayId)) {
      setActiveDayId(draft[0].id);
    }
  }, [draft, activeDayId]);

  // Odchod zo stránky s neuloženými zmenami: reload/zatvorenie (beforeunload) aj klik
  // na odkaz v appke (App Router navigáciu inak zablokovať nejde).
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!a || a.getAttribute("target") === "_blank") return;
      const href = a.getAttribute("href") ?? "";
      if (href.startsWith("#") || href.startsWith("/api/")) return;
      if (!window.confirm(t("unsaved"))) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty, t]);

  useEffect(() => {
    if (!justSaved) return;
    const t = setTimeout(() => setJustSaved(false), 4000);
    return () => clearTimeout(t);
  }, [justSaved]);

  const edit = (fn: (days: Day[]) => Day[]) => {
    setJustSaved(false);
    setSaveError(null);
    setDraft(fn);
  };
  const editDay = (dayId: string, fn: (day: Day) => Day) =>
    edit((ds) => ds.map((d) => (d.id === dayId ? fn(d) : d)));

  const addDay = (name: string) => {
    const id = `${NEW_PREFIX}${localId()}`;
    edit((ds) => [...ds, { id, day_number: ds.length + 1, name, meals: [] }]);
    setActiveDayId(id);
  };

  /** Kópia dňa aj s potravinami (nové entry_id) na koniec; prepne sa na ňu. */
  const duplicateDay = (dayId: string) => {
    const src = draft.find((d) => d.id === dayId);
    if (!src || draft.length >= MAX_DAYS) return;
    const id = `${NEW_PREFIX}${localId()}`;
    const name = t("copyName", { name: src.name }).slice(0, 120);
    edit((ds) => [...ds, { id, day_number: ds.length + 1, name, meals: src.meals.map((m) => ({ ...m, entry_id: localId() })) }]);
    setActiveDayId(id);
  };

  /** Potravina z panela do jedla `slot` aktívneho dňa (panel zaručí food_id). */
  const addFood = (option: PortalFoodOption, grams: number, portion: { unit: PortionUnit; qty: number }, slot: MealSlot) => {
    if (!activeDayId || !option.foodId) return;
    const entry: MealEntry = {
      entry_id: localId(),
      food_id: option.foodId,
      food_name: option.name,
      meal_slot: slot,
      grams,
      portion_unit: portion.unit,
      portion_qty: portion.qty,
      portion_base: option.unitBase === "ml" ? "ml" : "g",
      kcal_100g: option.kcal100g,
      protein_100g: option.protein100g,
      carbs_100g: option.carbs100g,
      fat_100g: option.fat100g,
    };
    editDay(activeDayId, (d) => ({ ...d, meals: [...d.meals, entry] }));
    // pridané jedlo hneď vidno — jeho riadok sa rozbalí
    setExpanded((prev) => (prev.has(slot) ? prev : new Set(prev).add(slot)));
  };

  /** Recept do jedla `slot` aktívneho dňa ako JEDNA položka (makrá na 100 g z receptu; server ich pri uložení prepočíta z DB). */
  const addRecipe = (recipe: RecipeCardData, slot: MealSlot, servings: number) => {
    if (!activeDayId) return;
    const entry: MealEntry = {
      entry_id: localId(),
      food_id: null,
      food_name: recipe.name,
      meal_slot: slot,
      grams: Math.round(recipe.perServing.grams * servings * 10) / 10,
      kcal_100g: recipe.per100g.kcal_100g,
      protein_100g: recipe.per100g.protein_100g,
      carbs_100g: recipe.per100g.carbs_100g,
      fat_100g: recipe.per100g.fat_100g,
      recipe_id: recipe.id,
      recipe_servings: servings,
    };
    editDay(activeDayId, (d) => ({ ...d, meals: [...d.meals, entry] }));
    setExpanded((prev) => (prev.has(slot) ? prev : new Set(prev).add(slot)));
  };

  /** Uloží rozpracovaný stav; true = podarilo sa (volá ho aj „Uložiť a zverejniť"). */
  const save = () =>
    new Promise<boolean>((resolve) => {
      setSaveError(null);
      startSave(async () => {
        const res = await saveMealPlanDaysAction(
          planId,
          draft.map((d) => ({
            id: d.id.startsWith(NEW_PREFIX) ? null : d.id,
            name: d.name,
            meals: d.meals.map(({ entry_id, food_id, meal_slot, grams, portion_unit, portion_qty, recipe_id, recipe_servings }) => ({
              entry_id,
              food_id,
              meal_slot,
              grams,
              portion_unit,
              portion_qty,
              ...(recipe_id ? { recipe_id, recipe_servings } : {}),
            })),
          })),
        );
        if (res.error) {
          setSaveError(res.error);
          resolve(false);
          return;
        }
        // koncept: uloženie je súčasť „Uložiť a poslať" — potvrdí ho „Poslané…" hore
        if (published) setJustSaved(true);
        resolve(true);
      });
    });

  const discard = () => {
    setDraft(saved);
    setSaveError(null);
  };

  const activeDay = draft.find((d) => d.id === activeDayId) ?? null;

  const dayTotal = useMemo(() => {
    if (!activeDay) return null;
    return sumMacros(activeDay.meals.map((entry) => scaleFoodMacros(entry, entry.grams)));
  }, [activeDay]);

  return (
    <>
      {/* Vždy v DOM (aj po zverejnení) — inak by revalidácia odmontovala potvrdenie
          „Zverejnené"; prázdny blok skryje .planActions:empty. */}
      <div className={dashStyles.planActions} data-tour="meal-publish">
        <MealPublishActions
          planId={planId}
          published={published}
          dirty={dirty}
          saveFirst={save}
          saving={savePending}
          saveError={published ? null : saveError}
          recipientCount={recipientCount}
        />
      </div>

      <div className={styles.canvas}>
        {/* Výber dňa = prepínač (dráha) ako v buildri tréningu; číslo = počet potravín dňa */}
        <div ref={tabsRef} className={wb.dayTabs} role="group" aria-label={t("daysAria")} data-no-swipe data-tour="meal-days">
          {draft.map((day) => (
            <button
              key={day.id}
              type="button"
              className={`${wb.dayTab} ${day.id === activeDayId ? wb.dayTabActive : ""}`}
              onClick={() => setActiveDayId(day.id)}
              aria-current={day.id === activeDayId ? "true" : undefined}
              title={day.name}
            >
              <span className={wb.dayTabName}>{day.name}</span>
              <span className={wb.dayTabCount} aria-hidden="true">
                {day.meals.length}
              </span>
            </button>
          ))}
          <button type="button" className={wb.addDayTab} onClick={() => setAddingDay(true)}>
            {t("addDay")}
          </button>
        </div>

        {addingDay && (
          <AddMealDayDialog nextDayNumber={draft.length + 1} onAdd={addDay} onClose={() => setAddingDay(false)} />
        )}

        {activeDay && (
          // key: prepnutie/premenovanie dňa zahodí rozpracované potvrdenie zmazania
          <MealDayActions
            key={`${activeDay.id}-${activeDay.name}`}
            name={activeDay.name}
            foodCount={activeDay.meals.length}
            canDuplicate={draft.length < MAX_DAYS}
            onDuplicate={() => duplicateDay(activeDay.id)}
            onRename={(name) => editDay(activeDay.id, (d) => ({ ...d, name }))}
            onDelete={() => edit((ds) => ds.filter((d) => d.id !== activeDay.id))}
          />
        )}

        <div className={styles.dayPanel}>
          {activeDay ? (
            <>
              {dayTotal && activeDay.meals.length > 0 && (
                <div className={styles.dayTotals} data-tour="meal-totals">
                  <span>{t("kcalPerDay", { kcal: dayTotal.kcal })}</span>
                  <MacroChips proteinG={dayTotal.proteinG} carbsG={dayTotal.carbsG} fatG={dayTotal.fatG} size="lg" />
                </div>
              )}
              {recipes && (
                <div>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAddingRecipe(true)} data-testid="add-recipe" data-tour="meal-add-recipe">
                    + {tr("addRecipe")}
                  </button>
                </div>
              )}
              <div className={food.slots} data-tour="meal-slots">
                {MEAL_SLOT_ORDER.map((slot) => {
                  const entries = activeDay.meals.filter((m) => m.meal_slot === slot);
                  return (
                    <MealSlotSection
                      key={slot}
                      slot={slot}
                      label={tl(`mealSlot.${slot}`)}
                      kcal={sumMacros(entries.map((e) => scaleFoodMacros(e, e.grams))).kcal}
                      count={entries.length}
                      open={expanded.has(slot)}
                      onToggle={() => toggleSlot(slot)}
                      onAdd={() => setAddSlot(slot)}
                    >
                      {entries.map((entry) => (
                        <MealEntryRow
                          key={entry.entry_id}
                          entry={entry}
                          onUpdate={(patch) =>
                            editDay(activeDay.id, (d) => ({
                              ...d,
                              meals: d.meals.map((m) => (m.entry_id === entry.entry_id ? { ...m, ...patch } : m)),
                            }))
                          }
                          onRemove={() =>
                            editDay(activeDay.id, (d) => ({
                              ...d,
                              meals: d.meals.filter((m) => m.entry_id !== entry.entry_id),
                            }))
                          }
                        />
                      ))}
                    </MealSlotSection>
                  );
                })}
              </div>
            </>
          ) : (
            <EmptyDayCard title={t("noDays")} text={t("noDaysText")} />
          )}
        </div>
      </div>

      {addingRecipe && recipes && activeDay && (
        <AddRecipeDialog recipes={recipes} onAdd={addRecipe} onClose={() => setAddingRecipe(false)} />
      )}

      {addSlot && activeDay && (
        <FoodPickerSheet
          title={`${activeDay.name} · ${tl(`mealSlot.${addSlot}`)}`}
          library={libraryOptions}
          staples={libraryOptions.filter((f) => f.source === "import")}
          onSubmit={(option, grams, portion) => addFood(option, grams, portion, addSlot)}
          onFoodCreated={(option) => setLibraryOptions((prev) => [...prev, option])}
          onClose={() => setAddSlot(null)}
        />
      )}

      {/* len zverejnený jedálniček — koncept sa ukladá horným „Uložiť a poslať" */}
      {published && (dirty || saveError || justSaved) && (
        <div className={styles.saveBar} role="region" aria-label={t("saveRegion")}>
          <span className={`${styles.saveBarText} ${saveError ? styles.saveBarError : ""}`} role="status">
            {saveError
              ? saveError
              : dirty
                ? t("unsavedChanges")
                : t("saved")}
          </span>
          {dirty && (
            <div className={styles.saveBarActions}>
              <button type="button" className="btn btn-ghost btn-sm" onClick={discard} disabled={savePending}>
                {t("discard")}
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void save()} disabled={savePending}>
                {savePending ? t("saving") : t("saveChanges")}
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
