"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState, useTransition } from "react";
import { Badge, Button, ButtonLink, Card, EmptyState, Icon, NumberField, PageHeader, Select, Sheet, SheetFallback, TextField } from "../../ui";
import { publishMealPlanAction, renameMealPlanAction, saveMealPlanDaysAction, type MealEntry } from "@/app/dashboard/jedalnicky/jedalnicek/actions";
import { deleteMealPlan } from "../actions-ostatne";
import { saveMealTemplateAction } from "@/app/dashboard/sablony/actions";
import { MEAL_SLOT_ORDER, scaleFoodMacros, sumMacros, type MealSlot } from "@/lib/meals";
import { MAX_PORTION_GRAMS, type PortionUnit } from "@/lib/portions";
import { isValidPlanServings, RECIPE_MAX_PLAN_SERVINGS } from "@/lib/recipes";
import type { PortalFoodOption } from "@/lib/portal/types";
import type { RecipeCardData } from "@/lib/recipesData";
import { usePortionLabel } from "@/app/components/food/usePortionLabel";
import type { BuilderData } from "../_data-ostatne/jedalnicky";
import type { BuilderDay, LibraryFood } from "../_data-ostatne/types";
import { useHref, useO } from "../_i18n-ostatne";
import { FloatBar } from "./FloatBar";
import dynamic from "next/dynamic";

import { DownloadIcon, PencilIcon, TrashIcon } from "./icons";
import { MacroSummary } from "./MacroSummary";
import b from "./builder.module.css";
import o from "./o.module.css";

// vyhľadávač potravín sa načíta až pri otvorení (skener čiar. kódov a pod. nemusia byť v prvom načítaní)
const FoodPicker = dynamic(() => import("./FoodPicker").then((m) => m.FoodPicker), { ssr: false, loading: () => <SheetFallback /> });

const NEW_PREFIX = "new-";
const MAX_DAYS = 31;

function localId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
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

/** Builder jedálnička. Úpravy sú lokálne, do DB idú až „Uložiť“ / „Poslať“ (rovnako ako v pôvodnom builderi). */
export function MealBuilder({ data }: { data: BuilderData }) {
  const t = useTranslations("mealPlans.builder");
  const tc = useTranslations("mealPlans.controls");
  const tl = useTranslations("labels");
  const tr = useTranslations("recipes.builder");
  const to = useO();
  const href = useHref();
  const { planId, published, library, recipes, recipients, target } = data;

  const [name, setName] = useState(data.name);
  const [saved, setSaved] = useState(data.days);
  const [draft, setDraft] = useState(data.days);
  const [activeId, setActiveId] = useState<string | null>(data.days[0]?.id ?? null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savePending, startSave] = useTransition();
  const [options, setOptions] = useState(() => library.map(toOption));
  const [addSlot, setAddSlot] = useState<MealSlot | null>(null);
  const [addingRecipe, setAddingRecipe] = useState(false);
  const [dayDialog, setDayDialog] = useState<null | "new" | "rename" | "delete">(null);
  const [dayName, setDayName] = useState("");
  const [dayErr, setDayErr] = useState<string | null>(null);
  const [renamePlan, setRenamePlan] = useState(false);
  const [planName, setPlanName] = useState(data.name);
  const [planErr, setPlanErr] = useState<string | null>(null);
  const [sentMsg, setSentMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [templateMsg, setTemplateMsg] = useState<string | null>(null);
  const [busy, startBusy] = useTransition();

  const daysKey = JSON.stringify(data.days);
  useEffect(() => {
    setSaved(data.days);
    setDraft(data.days);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [daysKey]);

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(saved), [draft, saved]);

  useEffect(() => {
    if (draft.length === 0) {
      if (activeId !== null) setActiveId(null);
    } else if (!draft.some((d) => d.id === activeId)) setActiveId(draft[0].id);
  }, [draft, activeId]);

  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!a || a.getAttribute("target") === "_blank") return;
      const h = a.getAttribute("href") ?? "";
      if (h.startsWith("#") || h.startsWith("/api/")) return;
      if (!window.confirm(t("unsaved"))) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty, t]);

  const edit = (fn: (d: BuilderDay[]) => BuilderDay[]) => {
    setSaveError(null);
    setDraft(fn);
  };
  const editDay = (id: string, fn: (d: BuilderDay) => BuilderDay) => edit((ds) => ds.map((d) => (d.id === id ? fn(d) : d)));
  const active = draft.find((d) => d.id === activeId) ?? null;

  const addDay = (nm: string) => {
    const id = `${NEW_PREFIX}${localId()}`;
    edit((ds) => [...ds, { id, day_number: ds.length + 1, name: nm, meals: [] }]);
    setActiveId(id);
  };
  const duplicateDay = () => {
    if (!active || draft.length >= MAX_DAYS) return;
    const id = `${NEW_PREFIX}${localId()}`;
    edit((ds) => [...ds, { id, day_number: ds.length + 1, name: t("copyName", { name: active.name }).slice(0, 120), meals: active.meals.map((m) => ({ ...m, entry_id: localId() })) }]);
    setActiveId(id);
  };

  const addFood = (option: PortalFoodOption, grams: number, portion: { unit: PortionUnit; qty: number }, slot: MealSlot) => {
    if (!activeId || !option.foodId) return;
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
    editDay(activeId, (d) => ({ ...d, meals: [...d.meals, entry] }));
  };

  const addRecipe = (recipe: RecipeCardData, slot: MealSlot, servings: number) => {
    if (!activeId) return;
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
    editDay(activeId, (d) => ({ ...d, meals: [...d.meals, entry] }));
  };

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
        resolve(true);
      });
    });

  const publish = () =>
    startBusy(async () => {
      setActionErr(null);
      if (dirty && !(await save())) return;
      const fd = new FormData();
      fd.set("plan_id", planId);
      const res = await publishMealPlanAction({ error: null }, fd);
      if (res.error) setActionErr(res.error);
      else setSentMsg(recipients.length > 0 ? tc("sentToMany", { count: recipients.length + 1 }) : tc("sentOne"));
    });

  const remove = () =>
    startBusy(async () => {
      setActionErr(null);
      // pri úspechu server presmeruje (redirect); sem sa dostaneme len pri chybe
      const res = await deleteMealPlan(planId);
      if (res?.error) setActionErr(res.error);
    });

  const saveTemplate = () =>
    startBusy(async () => {
      const fd = new FormData();
      fd.set("plan_id", planId);
      fd.set("name", name);
      const res = await saveMealTemplateAction({ error: null }, fd);
      setTemplateMsg(res.error ?? to("meal.templateSaved"));
    });

  const dayTotals = useMemo(() => (active ? sumMacros(active.meals.map((e) => scaleFoodMacros(e, e.grams))) : null), [active]);

  const statusBadge = !published ? <Badge tone="amber">{tc("draftBadge")}</Badge> : <Badge tone="moss">{data.visibleToClient ? tc("publishedVisible") : tc("publishedNewer")}</Badge>;

  const sendLabel =
    savePending || busy
      ? tc("sending")
      : recipients.length > 0
        ? dirty
          ? tc("saveAndSendTo", { count: recipients.length + 1 })
          : tc("sendTo", { count: recipients.length + 1 })
        : dirty
          ? tc("saveAndSend")
          : tc("sendToClient");

  return (
    <div className={o.page}>
      <PageHeader
        meta={
          <span className={o.metaLinks}>
            <Link href={href(`/novy/trener/klienti/${data.clientId}`)} className={o.link}>
              {data.clientName}
            </Link>
            {statusBadge}
          </span>
        }
        title={
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            {name}
            <button type="button" className={o.iconBtn} aria-label={to("meal.renamePlan")} onClick={() => (setPlanName(name), setPlanErr(null), setRenamePlan(true))}>
              <PencilIcon />
            </button>
          </span>
        }
      />
      <div className={o.actions}>
            <ButtonLink variant="secondary" size="sm" href={`/api/export/meal-plan/${planId}/pdf`}>
              <DownloadIcon />
              {tc("downloadPdf")}
            </ButtonLink>
            {!published && (
              <Button size="sm" onClick={publish} busy={savePending || busy}>
                {sendLabel}
              </Button>
            )}
      </div>

      {recipients.length > 0 && !published && (
        <p className={o.sub}>
          {to("meal.alsoSentTo")} {recipients.map((r) => r.name).join(", ")}
        </p>
      )}
      {sentMsg && (
        <p className={`${o.notice} ${o.noticeOk}`} role="status">
          {sentMsg}
        </p>
      )}
      {actionErr && (
        <p className={`${o.notice} ${o.noticeError}`} role="alert">
          {actionErr}
        </p>
      )}

      <div className={b.dayBar} data-no-swipe>
        <div className={b.dayTabs} role="group" aria-label={t("daysAria")}>
          {draft.map((d) => (
            <button key={d.id} type="button" className={b.dayTab} aria-current={d.id === activeId ? "true" : undefined} onClick={() => setActiveId(d.id)} title={d.name}>
              <span className={b.dayTabName}>{d.name}</span>
              <span className={b.dayTabCount} aria-hidden="true">
                {d.meals.length}
              </span>
            </button>
          ))}
        </div>
        <Button variant="secondary" size="sm" onClick={() => (setDayName(t("defaultDayName", { n: draft.length + 1 })), setDayErr(null), setDayDialog("new"))} disabled={draft.length >= MAX_DAYS}>
          <Icon name="plus" size={16} />
          {to("meal.addDay")}
        </Button>
      </div>

      {active && (
        <div className={b.dayActions}>
          <Button variant="ghost" size="sm" onClick={() => (setDayName(active.name), setDayErr(null), setDayDialog("rename"))}>
            {t("rename")}
          </Button>
          <Button variant="ghost" size="sm" onClick={duplicateDay} disabled={draft.length >= MAX_DAYS} title={draft.length >= MAX_DAYS ? t("maxDays") : t("duplicateTitle")}>
            {t("duplicate")}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setDayDialog("delete")}>
            {t("deleteDay")}
          </Button>
          {recipes && (
            <Button variant="ghost" size="sm" onClick={() => setAddingRecipe(true)} data-testid="add-recipe">
              <Icon name="plus" size={16} />
              {tr("addRecipe")}
            </Button>
          )}
        </div>
      )}

      <div className={b.layout}>
        <aside className={b.summary} aria-label={to("meal.summary")}>
          {dayTotals && <MacroSummary totals={dayTotals} target={target} />}
        </aside>

        <div className={b.slots}>
          {active ? (
            MEAL_SLOT_ORDER.map((slot) => {
              const entries = active.meals.filter((m) => m.meal_slot === slot);
              const kcal = sumMacros(entries.map((e) => scaleFoodMacros(e, e.grams))).kcal;
              return (
                <Card key={slot} pad={0} className={b.slot}>
                  <div className={b.slotHead}>
                    <h3 className={b.slotName}>{tl(`mealSlot.${slot}`)}</h3>
                    {entries.length > 0 && <span className={b.slotKcal}>{kcal} kcal</span>}
                    <Button variant="secondary" size="sm" onClick={() => setAddSlot(slot)} aria-label={`${tl(`mealSlot.${slot}`)}: ${to("meal.addFood")}`}>
                      <Icon name="plus" size={16} />
                      {to("meal.addFood")}
                    </Button>
                  </div>
                  {entries.map((entry) => (
                    <EntryRow
                      key={entry.entry_id}
                      entry={entry}
                      onUpdate={(patch) => editDay(active.id, (d) => ({ ...d, meals: d.meals.map((m) => (m.entry_id === entry.entry_id ? { ...m, ...patch } : m)) }))}
                      onRemove={() => editDay(active.id, (d) => ({ ...d, meals: d.meals.filter((m) => m.entry_id !== entry.entry_id) }))}
                    />
                  ))}
                </Card>
              );
            })
          ) : (
            <Card pad={0}>
              <EmptyState icon="utensils" title={t("noDays")} text={t("noDaysText")} />
            </Card>
          )}
        </div>
      </div>

      <div className={b.footerActions}>
        <Button variant="secondary" size="sm" onClick={saveTemplate} busy={busy}>
          {tc("saveTemplate")}
        </Button>
        {confirmDelete ? (
          <div className={o.confirmRow} role="alertdialog" aria-label={tc("delete")}>
            <span className={o.confirmText}>
              {tc("deleteConfirm", { name })}
              {published && data.visibleToClient ? tc("deleteHides") : ""} {tc("diaryStays")}
            </span>
            <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)} disabled={busy}>
              {tc("cancel")}
            </Button>
            <Button size="sm" onClick={remove} busy={busy}>
              {busy ? tc("deleting") : tc("yesDelete")}
            </Button>
          </div>
        ) : (
          <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(true)}>
            <TrashIcon size={16} />
            {published ? tc("delete") : tc("deleteDraft")}
          </Button>
        )}
        {templateMsg && (
          <span className={o.muted} role="status">
            {templateMsg}
          </span>
        )}
      </div>

      {(dirty || saveError) && (
        <FloatBar
          label={t("saveRegion")}
          actions={
            <>
              <Button variant="ghost" size="sm" onClick={() => (setDraft(saved), setSaveError(null))} disabled={savePending}>
                {t("discard")}
              </Button>
              <Button size="sm" onClick={() => void save()} busy={savePending}>
                {savePending ? t("saving") : t("saveChanges")}
              </Button>
            </>
          }
        >
          <span role="status" className={saveError ? o.err : o.sub}>
            {saveError ?? t("unsavedChanges")}
          </span>
        </FloatBar>
      )}

      <Sheet open={dayDialog === "new" || dayDialog === "rename"} onClose={() => setDayDialog(null)} title={dayDialog === "new" ? t("newDayTitle") : t("renameDayTitle")} closeLabel={t("close")}>
        <form
          style={{ display: "grid", gap: 16 }}
          onSubmit={(e) => {
            e.preventDefault();
            const v = dayName.trim();
            if (!v) return setDayErr(t("dayNameRequired"));
            if (v.length > 120) return setDayErr(t("dayNameTooLong"));
            if (dayDialog === "new") addDay(v);
            else if (active) editDay(active.id, (d) => ({ ...d, name: v }));
            setDayDialog(null);
          }}
        >
          <TextField label={t("dayName")} value={dayName} onChange={(e) => setDayName(e.target.value)} error={dayErr} autoFocus maxLength={130} />
          <div className={o.actions}>
            <Button type="submit">{dayDialog === "new" ? t("add") : t("done")}</Button>
            <Button variant="ghost" onClick={() => setDayDialog(null)}>
              {t("cancel")}
            </Button>
          </div>
        </form>
      </Sheet>

      <Sheet open={dayDialog === "delete"} onClose={() => setDayDialog(null)} title={t("deleteDay")} closeLabel={t("close")}>
        {active && (
          <div style={{ display: "grid", gap: 16 }}>
            <p>{t("deleteDayConfirm", { name: active.name, count: active.meals.length })}</p>
            <div className={o.actions}>
              <Button
                onClick={() => {
                  edit((ds) => ds.filter((d) => d.id !== active.id));
                  setDayDialog(null);
                }}
              >
                {t("yesDeleteDay")}
              </Button>
              <Button variant="ghost" onClick={() => setDayDialog(null)}>
                {t("cancel")}
              </Button>
            </div>
          </div>
        )}
      </Sheet>

      <Sheet open={renamePlan} onClose={() => setRenamePlan(false)} title={to("meal.renamePlan")} closeLabel={t("close")}>
        <form
          style={{ display: "grid", gap: 16 }}
          onSubmit={(e) => {
            e.preventDefault();
            startBusy(async () => {
              const res = await renameMealPlanAction(planId, planName);
              if (res?.error) return setPlanErr(res.error);
              setName(planName.trim());
              setRenamePlan(false);
            });
          }}
        >
          <TextField label={to("meal.planName")} value={planName} onChange={(e) => setPlanName(e.target.value)} error={planErr} autoFocus maxLength={120} />
          <div className={o.actions}>
            <Button type="submit" busy={busy}>
              {t("done")}
            </Button>
            <Button variant="ghost" onClick={() => setRenamePlan(false)}>
              {t("cancel")}
            </Button>
          </div>
        </form>
      </Sheet>

      {addingRecipe && recipes && active && <AddRecipeSheet recipes={recipes} onAdd={addRecipe} onClose={() => setAddingRecipe(false)} />}

      {addSlot && active && (
        <FoodPicker
          title={`${active.name} · ${tl(`mealSlot.${addSlot}`)}`}
          library={options}
          staples={options.filter((f) => f.source === "import")}
          onSubmit={(opt, g, portion) => addFood(opt, g, portion, addSlot)}
          onFoodCreated={(opt) => setOptions((prev) => [...prev, opt])}
          onClose={() => setAddSlot(null)}
        />
      )}
    </div>
  );
}

/** Položka dňa — úprava aj odstránenie len lokálne. */
function EntryRow({ entry, onUpdate, onRemove }: { entry: MealEntry; onUpdate: (patch: Partial<MealEntry>) => void; onRemove: () => void }) {
  const t = useTranslations("mealPlans.builder");
  const tl = useTranslations("labels");
  const tf = useTranslations("food");
  const trb = useTranslations("recipes.builder");
  const portionLabel = usePortionLabel();
  const perUnit =
    (entry.portion_unit === "piece" || entry.portion_unit === "serving" || entry.portion_unit === "package") && entry.portion_qty && entry.portion_qty > 0 ? entry.grams / entry.portion_qty : null;
  const editUnit: PortionUnit | null = perUnit ? (entry.portion_unit as PortionUnit) : entry.portion_unit === "ml" ? "ml" : null;
  const initialValue = perUnit ? (entry.portion_qty as number) : entry.grams;
  const isRecipe = Boolean(entry.recipe_id && entry.recipe_servings);
  const perServingGrams = isRecipe ? entry.grams / (entry.recipe_servings as number) : 0;
  const [editing, setEditing] = useState(false);
  const [slot, setSlot] = useState<MealSlot>(entry.meal_slot);
  const [value, setValue] = useState(String(isRecipe ? entry.recipe_servings : initialValue));
  const [error, setError] = useState<string | null>(null);
  const macros = scaleFoodMacros(entry, entry.grams);

  const apply = () => {
    const v = Number(value.replace(",", "."));
    if (isRecipe) {
      const g = Math.round(perServingGrams * v * 10) / 10;
      if (!isValidPlanServings(v) || g <= 0 || g > MAX_PORTION_GRAMS || v > RECIPE_MAX_PLAN_SERVINGS) return setError(trb("servingsRange"));
      onUpdate({ meal_slot: slot, recipe_servings: v, grams: g });
    } else {
      const g = perUnit ? v * perUnit : v;
      if (!Number.isFinite(v) || v <= 0 || !Number.isFinite(g) || g <= 0 || g > 5000) return setError(t(perUnit ? "qtyRange" : "gramsRange"));
      const rounded = Math.round(g * 10) / 10;
      onUpdate({
        meal_slot: slot,
        grams: rounded,
        ...(perUnit ? { portion_unit: editUnit as PortionUnit, portion_qty: Math.round(v * 100) / 100 } : { portion_unit: editUnit === "ml" ? ("ml" as const) : ("g" as const), portion_qty: rounded }),
      });
    }
    setEditing(false);
  };

  return (
    <>
      <div className={b.entry}>
        <div className={b.entryMain}>
          <div className={b.entryName}>
            {isRecipe && <Badge tone="accent">{trb("recipeMarker")}</Badge>}
            {entry.food_name}
          </div>
          <div className={b.entryPortion}>{isRecipe ? `${trb("servingsLabel", { count: entry.recipe_servings as number })} (${entry.grams} g)` : portionLabel({ grams: entry.grams, unit: entry.portion_unit, qty: entry.portion_qty, base: entry.portion_base })}</div>
        </div>
        <div className={b.entryMacros} aria-label={`B ${macros.proteinG} g, S ${macros.carbsG} g, T ${macros.fatG} g`}>
          <span>B {macros.proteinG}</span>
          <span>S {macros.carbsG}</span>
          <span>T {macros.fatG}</span>
        </div>
        <span className={b.entryKcal}>{macros.kcal} kcal</span>
        <span className={b.entryActions}>
          <button type="button" className={o.iconBtn} aria-label={t("editItem")} onClick={() => (setSlot(entry.meal_slot), setValue(String(isRecipe ? entry.recipe_servings : initialValue)), setError(null), setEditing((v) => !v))}>
            <PencilIcon />
          </button>
          <button type="button" className={`${o.iconBtn} ${o.iconBtnDanger}`} aria-label={t("removeItem")} onClick={onRemove}>
            <TrashIcon />
          </button>
        </span>
      </div>
      {editing && (
        <form
          className={b.editForm}
          onSubmit={(e) => {
            e.preventDefault();
            apply();
          }}
        >
          <div className={b.editGrid}>
            <Select label={t("slot")} value={slot} onChange={(e) => setSlot(e.target.value as MealSlot)}>
              {MEAL_SLOT_ORDER.map((s) => (
                <option key={s} value={s}>
                  {tl(`mealSlot.${s}`)}
                </option>
              ))}
            </Select>
            <NumberField label={isRecipe ? trb("servingsEdit") : editUnit ? t("quantity", { unit: tf(`unit.${editUnit}`) }) : t("grams")} decimal value={value} onChange={(e) => setValue(e.target.value)} error={error} autoFocus />
          </div>
          <div className={o.actions}>
            <Button type="submit" size="sm">
              {t("done")}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
              {t("cancel")}
            </Button>
          </div>
        </form>
      )}
    </>
  );
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** „Pridať recept“ do dňa: výber receptu, jedlo dňa, počet porcií po 0,5. */
function AddRecipeSheet({ recipes, onAdd, onClose }: { recipes: RecipeCardData[]; onAdd: (r: RecipeCardData, slot: MealSlot, servings: number) => void; onClose: () => void }) {
  const t = useTranslations("recipes.builder");
  const tl = useTranslations("labels");
  const href = useHref();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<RecipeCardData | null>(null);
  const [slot, setSlot] = useState<MealSlot>("obed");
  const [servings, setServings] = useState(1);
  const shown = useMemo(() => {
    const q = norm(query.trim());
    return q ? recipes.filter((r) => norm(r.name).includes(q)) : recipes;
  }, [recipes, query]);
  const grams = picked ? Math.round(picked.perServing.grams * servings * 10) / 10 : 0;
  const tooHeavy = grams > MAX_PORTION_GRAMS;
  const kcal = picked ? Math.round(picked.perServing.kcal * servings) : 0;

  return (
    <Sheet open onClose={onClose} title={t("title")} closeLabel={t("close")}>
      {!picked ? (
        <div style={{ display: "grid", gap: 12 }}>
          {recipes.length === 0 ? (
            <p className={o.sub}>
              {t("empty")}{" "}
              <Link href={href("/novy/trener/jedalnicky/recepty/new")} className={o.link}>
                {t("emptyLink")}
              </Link>
            </p>
          ) : (
            <>
              <TextField label={t("searchPlaceholder")} type="search" placeholder={t("searchPlaceholder")} value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
              {shown.length === 0 ? (
                <p className={o.sub}>{t("noResults")}</p>
              ) : (
                <ul className={o.list} style={{ maxHeight: "50dvh", overflowY: "auto" }}>
                  {shown.map((rc) => (
                    <li key={rc.id}>
                      <button
                        type="button"
                        className={o.listRow}
                        style={{ width: "100%", border: 0, borderTop: "1px solid var(--line)", background: "none", textAlign: "left", padding: "10px 4px" }}
                        onClick={() => {
                          setPicked(rc);
                          setServings(1);
                          const first = MEAL_SLOT_ORDER.find((s) => rc.mealSlots.includes(s));
                          if (first) setSlot(first);
                        }}
                      >
                        {rc.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element -- podpísaná URL / statický súbor
                          <img src={rc.imageUrl} alt="" width={48} height={48} style={{ borderRadius: 8, objectFit: "cover", flex: "none" }} loading="lazy" />
                        ) : (
                          <span style={{ width: 48, height: 48, borderRadius: 8, background: "var(--raised)", flex: "none" }} aria-hidden="true" />
                        )}
                        <span className={o.rowMain}>
                          <span className={o.rowTitle}>{rc.name}</span>
                          <span className={o.rowMeta}>
                            {t("perServing", { kcal: rc.perServing.kcal })} · B {rc.perServing.proteinG} · S {rc.perServing.carbsG} · T {rc.perServing.fatG}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      ) : (
        <form
          style={{ display: "grid", gap: 16 }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!tooHeavy) {
              onAdd(picked, slot, servings);
              onClose();
            }
          }}
        >
          <div>
            <p className={o.h3}>{picked.name}</p>
            <p className={o.muted}>
              {t("perServing", { kcal: picked.perServing.kcal })} · {t("total", { kcal, grams })}
            </p>
          </div>
          <Select label={t("slot")} value={slot} onChange={(e) => setSlot(e.target.value as MealSlot)}>
            {MEAL_SLOT_ORDER.map((s) => (
              <option key={s} value={s}>
                {tl(`mealSlot.${s}`)}
              </option>
            ))}
          </Select>
          <div style={{ display: "grid", gap: 8 }}>
            <span style={{ fontSize: 14, fontWeight: 500 }}>{t("servings")}</span>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <Button variant="secondary" iconOnly aria-label={t("servingsMinus")} disabled={servings <= 0.5} onClick={() => setServings((s) => Math.max(0.5, s - 0.5))}>
                −
              </Button>
              <span style={{ minWidth: 40, textAlign: "center", fontSize: 20, fontWeight: 500, fontVariantNumeric: "tabular-nums" }} data-testid="recipe-servings">
                {servings}
              </span>
              <Button variant="secondary" iconOnly aria-label={t("servingsPlus")} disabled={servings >= RECIPE_MAX_PLAN_SERVINGS} onClick={() => setServings((s) => Math.min(RECIPE_MAX_PLAN_SERVINGS, s + 0.5))}>
                +
              </Button>
            </div>
          </div>
          {tooHeavy && (
            <p className={o.err} role="alert">
              {t("tooMany")}
            </p>
          )}
          <div className={o.actions}>
            <Button type="submit" disabled={tooHeavy}>
              {t("add")}
            </Button>
            <Button variant="ghost" onClick={() => setPicked(null)}>
              {t("back")}
            </Button>
          </div>
        </form>
      )}
    </Sheet>
  );
}
