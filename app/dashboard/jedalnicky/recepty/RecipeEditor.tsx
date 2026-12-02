"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { FoodPickerSheet } from "@/app/components/food/FoodPickerSheet";
import { usePortionLabel } from "@/app/components/food/usePortionLabel";
import { ActionEditIcon, ActionTrashIcon } from "@/app/components/ActionIcons";
import { RecipeImageCredit } from "@/app/components/RecipeImageCredit";
import type { ImageCredit } from "@/lib/recipeImages";
import { MacroChips } from "../jedalnicek/[planId]/MacroChips";
import { MEAL_SLOT_ORDER, type MealSlot } from "@/lib/meals";
import { MAX_PORTION_GRAMS, type PortionUnit } from "@/lib/portions";
import type { PortalFoodOption } from "@/lib/portal/types";
import {
  RECIPE_DESCRIPTION_MAX,
  RECIPE_MAX_INGREDIENTS,
  RECIPE_MAX_PREP_MINUTES,
  RECIPE_MAX_SERVINGS,
  RECIPE_MAX_STEPS,
  RECIPE_NAME_MAX,
  RECIPE_STEP_MAX,
  isMealSlot,
  recipePerServing,
  recipeTotals,
  type RecipeIngredient,
} from "@/lib/recipes";
import { sourceDomain, type UnmatchedIngredient } from "@/lib/recipeImportCore";
import { deleteRecipeAction, saveRecipeAction } from "./actions";
import { IMPORT_DRAFT_KEY, IMPORT_DRAFT_PARAM, readImportDraft } from "./importDraft";
import r from "./recepty.module.css";

export interface RecipeEditorInitial {
  id: string | null;
  name: string;
  description: string;
  steps: string[];
  servings: number;
  prepMinutes: number | null;
  mealSlots: string[];
  tags: string[];
  visibleToClients: boolean;
  ingredients: RecipeIngredient[];
  imageUrl: string | null;
  /** zdroj fotky z knižnice FitPilot (0096); po výmene / odstránení fotky sa nezobrazuje */
  imageCredit?: ImageCredit | null;
  /** odkaz na pôvodnú stránku (importovaný recept, migrácia 0095) */
  sourceUrl: string | null;
}

// crypto.randomUUID existuje len v secure contexte (iPhone cez LAN) — server ID aj tak overí
function localId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Fotka z mobilu má aj niekoľko MB — pred odoslaním ju zmenšíme (server action má strop 3 MB, server ju aj tak znovu zakóduje). */
async function downscaleImage(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    canvas.getContext("2d")?.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close?.();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (blob && blob.size < file.size) return new File([blob], "recipe.jpg", { type: "image/jpeg" });
  } catch {
    /* nepodporovaný prehliadač / formát — pošle sa originál, server rozhodne */
  }
  return file;
}

const CLIENT_MAX_UPLOAD = 2_500_000;

/** Riadok suroviny — množstvo sa upravuje v tej istej jednotke, v akej bolo zadané (ako MealEntryRow). */
function IngredientRow({
  ing,
  onChange,
  onRemove,
}: {
  ing: RecipeIngredient;
  onChange: (next: RecipeIngredient) => void;
  onRemove: () => void;
}) {
  const t = useTranslations("recipes.editor");
  const tf = useTranslations("food");
  const portionLabel = usePortionLabel();
  const perUnit =
    (ing.portion_unit === "piece" || ing.portion_unit === "serving" || ing.portion_unit === "package") && ing.portion_qty && ing.portion_qty > 0
      ? ing.grams / ing.portion_qty
      : null;
  const editUnit: PortionUnit | null = perUnit ? (ing.portion_unit as PortionUnit) : ing.portion_unit === "ml" ? "ml" : null;
  const initialValue = perUnit ? (ing.portion_qty as number) : ing.grams;
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(initialValue));
  const [error, setError] = useState<string | null>(null);
  const kcal = Math.round((ing.kcal_100g * ing.grams) / 100);

  const apply = () => {
    const v = Number(value.replace(",", "."));
    const g = perUnit ? v * perUnit : v;
    if (!Number.isFinite(v) || v <= 0 || !Number.isFinite(g) || g <= 0 || g > MAX_PORTION_GRAMS) {
      setError(t("qtyRange"));
      return;
    }
    const rounded = Math.round(g * 10) / 10;
    onChange({
      ...ing,
      grams: rounded,
      ...(perUnit
        ? { portion_unit: editUnit as PortionUnit, portion_qty: Math.round(v * 100) / 100 }
        : { portion_unit: editUnit === "ml" ? ("ml" as const) : ("g" as const), portion_qty: rounded }),
    });
    setEditing(false);
    setError(null);
  };

  return (
    <li className={r.ing}>
      <span className={r.ingName}>{ing.food_name}</span>
      <span className={r.ingMeta}>
        {portionLabel({ grams: ing.grams, unit: ing.portion_unit, qty: ing.portion_qty, base: ing.portion_base })} · {kcal} kcal
      </span>
      <span className={r.ingActions}>
        <button
          type="button"
          className={r.iconBtn}
          aria-label={t("editIngredient")}
          onClick={() => {
            setValue(String(initialValue));
            setError(null);
            setEditing((v) => !v);
          }}
        >
          <ActionEditIcon />
        </button>
        <button type="button" className={r.iconBtn} aria-label={t("removeIngredient")} onClick={onRemove}>
          <ActionTrashIcon />
        </button>
      </span>
      {editing && (
        <form
          className={r.ingEdit}
          onSubmit={(e) => {
            e.preventDefault();
            apply();
          }}
        >
          <label className={r.field}>
            <span className={r.label}>{editUnit ? t("quantity", { unit: tf(`unit.${editUnit}`) }) : t("grams")}</span>
            <input className={r.input} type="text" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
          </label>
          <button type="submit" className="btn btn-primary btn-sm">
            {t("done")}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>
            {t("cancel")}
          </button>
          {error && <p className={r.formError}>{error}</p>}
        </form>
      )}
    </li>
  );
}

/**
 * Editor receptu (nový aj úprava). Úpravy sú lokálne, do DB idú tlačidlom „Uložiť recept“ — server pri uložení
 * dotiahne názvy a makrá surovín z knižnice potravín (nedôveruje prehliadaču), spracuje fotku a overí tarifu.
 */
export function RecipeEditor({ initial, foods }: { initial: RecipeEditorInitial; foods: PortalFoodOption[] }) {
  const t = useTranslations("recipes.editor");
  const tl = useTranslations("labels");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description);
  const [steps, setSteps] = useState<string[]>(initial.steps);
  const [servings, setServings] = useState(String(initial.servings));
  const [prep, setPrep] = useState(initial.prepMinutes ? String(initial.prepMinutes) : "");
  const [slots, setSlots] = useState<MealSlot[]>(initial.mealSlots.filter(isMealSlot));
  const [tagsText, setTagsText] = useState(initial.tags.join(", "));
  const [visible, setVisible] = useState(initial.visibleToClients);
  const [ingredients, setIngredients] = useState<RecipeIngredient[]>(initial.ingredients);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [removeImage, setRemoveImage] = useState(false);
  const [picking, setPicking] = useState(false);
  // import receptu (0095): neuložený koncept z dialógu, nespárované suroviny a odkaz na zdroj
  const [unmatched, setUnmatched] = useState<UnmatchedIngredient[]>([]);
  const [sourceUrl, setSourceUrl] = useState<string | null>(initial.sourceUrl);
  const [importInfo, setImportInfo] = useState<{ matched: number; total: number } | null>(null);
  const [pickingFor, setPickingFor] = useState<UnmatchedIngredient | null>(null);
  const [library, setLibrary] = useState(foods);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, startDelete] = useTransition();

  const signature = () =>
    JSON.stringify([name, description, steps, servings, prep, slots, tagsText, visible, ingredients, !!imageFile, removeImage, unmatched, sourceUrl]);
  const [baseline, setBaseline] = useState(signature);
  const dirty = signature() !== baseline;

  // koncept z importu (sessionStorage): len pre nový recept a len s ?import=1; prečíta sa a zmaže hneď
  useEffect(() => {
    if (initial.id) return;
    if (new URLSearchParams(window.location.search).get(IMPORT_DRAFT_PARAM) !== "1") return;
    let raw: string | null = null;
    try {
      raw = sessionStorage.getItem(IMPORT_DRAFT_KEY);
      sessionStorage.removeItem(IMPORT_DRAFT_KEY);
    } catch {
      return;
    }
    const draft = readImportDraft(raw);
    if (!draft) return;
    setName(draft.name);
    setDescription(draft.description);
    setSteps(draft.steps);
    setServings(String(draft.servings));
    setPrep(draft.prepMinutes ? String(draft.prepMinutes) : "");
    setSlots(draft.mealSlots.filter(isMealSlot));
    setTagsText(draft.tags.join(", "));
    setIngredients(draft.ingredients);
    setUnmatched(draft.unmatched);
    setSourceUrl(draft.sourceUrl);
    setImportInfo({ matched: draft.ingredients.length, total: draft.totalLines });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // náhľad vybranej (ešte neuloženej) fotky — data URL, nie blob: (CSP img-src v next.config.ts blob: nepovoľuje)
  useEffect(() => {
    if (!imageFile) {
      setImagePreview(null);
      return;
    }
    // iný výber / odstránenie medzitým → neskoro dobehnuté čítanie sa zahodí
    let cancelled = false;
    const reader = new FileReader();
    reader.onload = () => {
      if (!cancelled && typeof reader.result === "string") setImagePreview(reader.result);
    };
    reader.readAsDataURL(imageFile);
    return () => {
      cancelled = true;
    };
  }, [imageFile]);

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

  const servingsNum = Math.max(1, Math.min(RECIPE_MAX_SERVINGS, Math.round(Number(servings)) || 1));
  const perServing = useMemo(() => recipePerServing(ingredients, servingsNum), [ingredients, servingsNum]);
  const total = useMemo(() => recipeTotals(ingredients), [ingredients]);

  const shownImage = imagePreview ?? (removeImage ? null : initial.imageUrl);

  const toggleSlot = (s: MealSlot) => setSlots((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));

  const addIngredient = (option: PortalFoodOption, grams: number, portion: { unit: PortionUnit; qty: number }) => {
    if (!option.foodId) return;
    const ing: RecipeIngredient = {
      entry_id: localId(),
      food_id: option.foodId,
      food_name: option.name,
      grams,
      portion_unit: portion.unit,
      portion_qty: portion.qty,
      portion_base: option.unitBase === "ml" ? "ml" : "g",
      kcal_100g: option.kcal100g,
      protein_100g: option.protein100g,
      carbs_100g: option.carbs100g,
      fat_100g: option.fat100g,
    };
    setIngredients((prev) => (prev.length >= RECIPE_MAX_INGREDIENTS ? prev : [...prev, ing]));
  };

  const onPickFile = async (file: File | null) => {
    if (!file) return;
    const small = await downscaleImage(file);
    if (small.size > CLIENT_MAX_UPLOAD) {
      setError(t("photoTooLarge"));
      return;
    }
    setError(null);
    setImageFile(small);
    setRemoveImage(false);
  };

  const save = () => {
    setError(null);
    setSavedMsg(false);
    if (unmatched.length > 0) {
      setError(t("unmatchedBlock", { count: unmatched.length }));
      return;
    }
    const fd = new FormData();
    if (initial.id) fd.set("recipe_id", initial.id);
    fd.set(
      "payload",
      JSON.stringify({
        name,
        description,
        steps,
        servings: Number(servings),
        prepMinutes: prep.trim() === "" ? null : Number(prep),
        tags: tagsText.split(","),
        mealSlots: slots,
        visibleToClients: visible,
        ingredients: ingredients.map(({ entry_id, food_id, grams, portion_unit, portion_qty }) => ({ entry_id, food_id, grams, portion_unit, portion_qty })),
        // odkaz na zdroj sa ukladá len pri vytvorení importovaného receptu
        ...(!initial.id && sourceUrl ? { sourceUrl } : {}),
      }),
    );
    if (imageFile) fd.set("image", imageFile);
    if (removeImage && !imageFile) fd.set("remove_image", "1");
    startTransition(async () => {
      const res = await saveRecipeAction({ error: null }, fd);
      if (res.error || !res.recipeId) {
        setError(res.error);
        return;
      }
      if (!initial.id) {
        setBaseline(signature());
        // nový recept → jeho adresa (po presmerovaní sa editor vytvorí znova z uložených dát)
        router.replace(`/dashboard/jedalnicky/recepty/${res.recipeId}`);
        return;
      }
      setImageFile(null);
      setRemoveImage(false);
      setSavedMsg(true);
      router.refresh();
    });
  };

  // po uložení (imageFile/removeImage sa vynulovali) sa baseline prepočíta z aktuálneho stavu
  useEffect(() => {
    if (savedMsg) setBaseline(signature());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedMsg]);

  const remove = () => {
    if (!initial.id) return;
    startDelete(async () => {
      const res = await deleteRecipeAction(initial.id as string);
      if (res.error) {
        setError(res.error);
        setConfirmDelete(false);
        return;
      }
      setBaseline(signature());
      router.replace("/dashboard/jedalnicky/recepty");
    });
  };

  const busy = pending || deleting;

  return (
    <form
      className={r.editor}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      {importInfo && (
        <p className={r.draftBanner} role="status" data-testid="import-banner">
          <span>{t("draftBanner")}</span>
          <span data-testid="import-summary">{t("importSummary", { matched: importInfo.matched, total: importInfo.total })}</span>
        </p>
      )}
      {sourceUrl && sourceDomain(sourceUrl) && (
        <p className={r.sourceLine} data-testid="recipe-source">
          {t("source", { domain: sourceDomain(sourceUrl) as string })}
        </p>
      )}

      <section className={r.section}>
        <h3>{t("photo")}</h3>
        <div className={r.photoRow}>
          {shownImage ? (
            // eslint-disable-next-line @next/next/no-img-element -- náhľad data/podpísanej URL
            <img src={shownImage} alt={t("photoPreviewAlt")} className={r.photoPreview} />
          ) : (
            <span className={r.photoPreview} aria-hidden="true">
              <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="16" rx="3" />
                <circle cx="9" cy="10" r="1.6" />
                <path d="m4 17 5-5 4 4 3-3 4 4" />
              </svg>
            </span>
          )}
          <div className={r.photoActions}>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className={r.fileInput}
              onChange={(e) => {
                void onPickFile(e.target.files?.[0] ?? null);
                e.target.value = "";
              }}
            />
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => fileRef.current?.click()} disabled={busy}>
              {shownImage ? t("photoChange") : t("photoAdd")}
            </button>
            {shownImage && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setImageFile(null);
                  setRemoveImage(true);
                }}
                disabled={busy}
              >
                {t("photoRemove")}
              </button>
            )}
            {!imagePreview && !removeImage && <RecipeImageCredit credit={initial.imageCredit} />}
            <p className={r.hint}>{t("photoHint")}</p>
          </div>
        </div>
      </section>

      <section className={r.section}>
        <label className={r.field}>
          <span className={r.label}>{t("name")}</span>
          <input
            className={r.input}
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("namePlaceholder")}
            maxLength={RECIPE_NAME_MAX}
            required
            autoFocus={!initial.id}
          />
        </label>
        <div className={r.fieldGrid}>
          <label className={r.field}>
            <span className={r.label}>{t("servings")}</span>
            <input className={r.input} type="number" inputMode="numeric" min={1} max={RECIPE_MAX_SERVINGS} step={1} value={servings} onChange={(e) => setServings(e.target.value)} />
          </label>
          <label className={r.field}>
            <span className={r.label}>{t("prepMinutes")}</span>
            <input className={r.input} type="number" inputMode="numeric" min={1} max={RECIPE_MAX_PREP_MINUTES} step={1} value={prep} onChange={(e) => setPrep(e.target.value)} />
          </label>
        </div>
        <div className={r.field}>
          <span className={r.label}>{t("mealSlots")}</span>
          <div className={r.slotChips} role="group" aria-label={t("mealSlots")}>
            {MEAL_SLOT_ORDER.map((s) => (
              <button key={s} type="button" className={`${r.chip} ${slots.includes(s) ? r.chipActive : ""}`} aria-pressed={slots.includes(s)} onClick={() => toggleSlot(s)}>
                {tl(`mealSlot.${s}`)}
              </button>
            ))}
          </div>
        </div>
        <label className={r.field}>
          <span className={r.label}>{t("tags")}</span>
          <input className={r.input} type="text" value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder={t("tagsPlaceholder")} />
        </label>
        <label className={r.field}>
          <span className={r.label}>{t("description")}</span>
          <textarea className={r.textarea} value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t("descriptionPlaceholder")} maxLength={RECIPE_DESCRIPTION_MAX} />
        </label>
      </section>

      {unmatched.length > 0 && (
        <section className={r.section} data-testid="unmatched-section">
          <h3>{t("unmatchedTitle")}</h3>
          <p className={r.hint}>{t("unmatchedHint")}</p>
          <ul className={r.ingList}>
            {unmatched.map((u) => (
              <li key={u.entry_id} className={r.unmatchedItem} data-testid="unmatched-item">
                <span className={r.unmatchedText}>{u.original}</span>
                <span className={r.unmatchedActions}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      setPickingFor(u);
                      setPicking(true);
                    }}
                    disabled={busy || ingredients.length >= RECIPE_MAX_INGREDIENTS}
                  >
                    {t("pickFood")}
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setUnmatched((prev) => prev.filter((x) => x.entry_id !== u.entry_id))} disabled={busy}>
                    {t("removeUnmatched")}
                  </button>
                </span>
                {u.grams ? <span className={r.unmatchedMeta}>{t("unmatchedGuess", { grams: u.grams })}</span> : null}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={r.section} data-tour="recipe-ingredients">
        <h3>{t("ingredients")}</h3>
        <p className={r.hint}>{t("ingredientsHint")}</p>
        {ingredients.length === 0 ? (
          <p className={r.hint}>{t("ingredientsEmpty")}</p>
        ) : (
          <ul className={r.ingList}>
            {ingredients.map((ing) => (
              <IngredientRow
                key={ing.entry_id}
                ing={ing}
                onChange={(next) => setIngredients((prev) => prev.map((x) => (x.entry_id === ing.entry_id ? next : x)))}
                onRemove={() => setIngredients((prev) => prev.filter((x) => x.entry_id !== ing.entry_id))}
              />
            ))}
          </ul>
        )}
        <div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPicking(true)} disabled={busy || ingredients.length >= RECIPE_MAX_INGREDIENTS}>
            + {t("addIngredient")}
          </button>
        </div>
        {ingredients.length > 0 && (
          <div className={r.live} aria-live="polite">
            <strong>{t("perServingTitle")}</strong>
            <span className={r.liveKcal}>{perServing.kcal} kcal</span>
            <MacroChips proteinG={perServing.proteinG} carbsG={perServing.carbsG} fatG={perServing.fatG} size="lg" />
            <span className={r.liveTotal}>{t("totalLine", { kcal: total.kcal, grams: total.grams })}</span>
          </div>
        )}
      </section>

      <section className={r.section}>
        <h3>{t("steps")}</h3>
        <ol className={r.steps}>
          {steps.map((step, i) => (
            <li key={i} className={r.step}>
              <span className={r.stepNum} aria-hidden="true">
                {i + 1}
              </span>
              <textarea
                className={r.textarea}
                value={step}
                maxLength={RECIPE_STEP_MAX}
                placeholder={t("stepPlaceholder", { n: i + 1 })}
                aria-label={t("stepPlaceholder", { n: i + 1 })}
                onChange={(e) => setSteps((prev) => prev.map((s, idx) => (idx === i ? e.target.value : s)))}
              />
              <span className={r.stepActions}>
                {i > 0 && (
                  <button
                    type="button"
                    className={r.iconBtn}
                    aria-label={t("moveStepUp", { n: i + 1 })}
                    onClick={() =>
                      setSteps((prev) => {
                        const next = [...prev];
                        [next[i - 1], next[i]] = [next[i], next[i - 1]];
                        return next;
                      })
                    }
                  >
                    ↑
                  </button>
                )}
                <button type="button" className={r.iconBtn} aria-label={t("removeStep", { n: i + 1 })} onClick={() => setSteps((prev) => prev.filter((_, idx) => idx !== i))}>
                  <ActionTrashIcon />
                </button>
              </span>
            </li>
          ))}
        </ol>
        <div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSteps((prev) => [...prev, ""])} disabled={steps.length >= RECIPE_MAX_STEPS}>
            + {t("addStep")}
          </button>
        </div>
      </section>

      <section className={r.section}>
        <label className={r.toggle}>
          <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
          <span>
            <strong>{t("visible")}</strong>
            <span>{t("visibleHint")}</span>
          </span>
        </label>
      </section>

      <div className={r.footer}>
        {error && (
          <p className={`${r.footerMsg} ${r.formError}`} role="alert">
            {error}
          </p>
        )}
        {savedMsg && !dirty && !error && (
          <p className={r.footerMsg} role="status">
            {t("saved")}
          </p>
        )}
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {pending ? t("saving") : t("save")}
        </button>
        {initial.id &&
          (confirmDelete ? (
            <span className={r.dangerRow}>
              <span>{t("deleteConfirm")}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmDelete(false)} disabled={busy}>
                {t("deleteNo")}
              </button>
              <button type="button" className="btn btn-primary btn-sm btn-danger" onClick={remove} disabled={busy}>
                {deleting ? t("deleting") : t("deleteYes")}
              </button>
            </span>
          ) : (
            <button type="button" className="btn btn-ghost btn-danger" onClick={() => setConfirmDelete(true)} disabled={busy}>
              {t("delete")}
            </button>
          ))}
      </div>

      {picking && (
        <FoodPickerSheet
          title={t("pickerTitle")}
          note={pickingFor ? pickingFor.original : null}
          library={library}
          staples={library.filter((f) => f.source === "import")}
          onSubmit={(option, grams, portion) => {
            addIngredient(option, grams, portion);
            // spárovaná surovina nahradí nespárovanú položku, pre ktorú sa potravina vyberala
            if (pickingFor && option.foodId) setUnmatched((prev) => prev.filter((x) => x.entry_id !== pickingFor.entry_id));
          }}
          onFoodCreated={(option) => setLibrary((prev) => [...prev, option])}
          onClose={() => {
            setPicking(false);
            setPickingFor(null);
          }}
        />
      )}
    </form>
  );
}
