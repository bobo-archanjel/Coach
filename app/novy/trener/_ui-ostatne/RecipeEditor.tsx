"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Badge, Button, Card, Checkbox, NumberField, PageHeader, SheetFallback, Textarea, TextField } from "../../ui";
import { deleteRecipeAction, saveRecipeAction } from "@/app/dashboard/jedalnicky/recepty/actions";
import { IMPORT_DRAFT_KEY, IMPORT_DRAFT_PARAM, readImportDraft } from "@/app/dashboard/jedalnicky/recepty/importDraft";
import { usePortionLabel } from "@/app/components/food/usePortionLabel";
import { MEAL_SLOT_ORDER, type MealSlot } from "@/lib/meals";
import { MAX_PORTION_GRAMS, type PortionUnit } from "@/lib/portions";
import type { PortalFoodOption } from "@/lib/portal/types";
import type { ImageCredit } from "@/lib/recipeImages";
import { RECIPE_DESCRIPTION_MAX, RECIPE_MAX_INGREDIENTS, RECIPE_MAX_PREP_MINUTES, RECIPE_MAX_SERVINGS, RECIPE_MAX_STEPS, RECIPE_NAME_MAX, RECIPE_STEP_MAX, isMealSlot, recipePerServing, recipeTotals, type RecipeIngredient } from "@/lib/recipes";
import { sourceDomain, type UnmatchedIngredient } from "@/lib/recipeImportCore";
import { useHref, useO } from "../_i18n-ostatne";
import { PLink } from "./Common";
import { FloatBar } from "./FloatBar";
import dynamic from "next/dynamic";

import { ImageIcon, PencilIcon, TrashIcon, ArrowUpIcon } from "./icons";
import { RecipesGate } from "./RecipeViews";
import r from "./recipes.module.css";
import o from "./o.module.css";

// vyhľadávač potravín sa načíta až pri otvorení (skener čiar. kódov a pod. nemusia byť v prvom načítaní)
const FoodPicker = dynamic(() => import("./FoodPicker").then((m) => m.FoodPicker), { ssr: false, loading: () => <SheetFallback /> });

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
  imageCredit?: ImageCredit | null;
  sourceUrl: string | null;
}

function localId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Fotka z mobilu má aj niekoľko MB — pred odoslaním ju zmenšíme (server action má strop 3 MB). */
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
    /* pošle sa originál, server rozhodne */
  }
  return file;
}

const CLIENT_MAX_UPLOAD = 2_500_000;

function IngredientRow({ ing, onChange, onRemove }: { ing: RecipeIngredient; onChange: (n: RecipeIngredient) => void; onRemove: () => void }) {
  const t = useTranslations("recipes.editor");
  const tf = useTranslations("food");
  const portionLabel = usePortionLabel();
  const perUnit = (ing.portion_unit === "piece" || ing.portion_unit === "serving" || ing.portion_unit === "package") && ing.portion_qty && ing.portion_qty > 0 ? ing.grams / ing.portion_qty : null;
  const editUnit: PortionUnit | null = perUnit ? (ing.portion_unit as PortionUnit) : ing.portion_unit === "ml" ? "ml" : null;
  const initialValue = perUnit ? (ing.portion_qty as number) : ing.grams;
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(initialValue));
  const [error, setError] = useState<string | null>(null);
  const kcal = Math.round((ing.kcal_100g * ing.grams) / 100);

  const apply = () => {
    const v = Number(value.replace(",", "."));
    const g = perUnit ? v * perUnit : v;
    if (!Number.isFinite(v) || v <= 0 || !Number.isFinite(g) || g <= 0 || g > MAX_PORTION_GRAMS) return setError(t("qtyRange"));
    const rounded = Math.round(g * 10) / 10;
    onChange({
      ...ing,
      grams: rounded,
      ...(perUnit ? { portion_unit: editUnit as PortionUnit, portion_qty: Math.round(v * 100) / 100 } : { portion_unit: editUnit === "ml" ? ("ml" as const) : ("g" as const), portion_qty: rounded }),
    });
    setEditing(false);
    setError(null);
  };

  return (
    <li style={{ borderTop: "1px solid var(--line)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0" }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 500 }}>{ing.food_name}</div>
          <div className={o.muted}>
            {portionLabel({ grams: ing.grams, unit: ing.portion_unit, qty: ing.portion_qty, base: ing.portion_base })} · {kcal} kcal
          </div>
        </div>
        <button type="button" className={o.iconBtn} aria-label={t("editIngredient")} onClick={() => (setValue(String(initialValue)), setError(null), setEditing((v) => !v))}>
          <PencilIcon />
        </button>
        <button type="button" className={`${o.iconBtn} ${o.iconBtnDanger}`} aria-label={t("removeIngredient")} onClick={onRemove}>
          <TrashIcon />
        </button>
      </div>
      {editing && (
        <form
          className={r.ingEdit}
          onSubmit={(e) => {
            e.preventDefault();
            apply();
          }}
        >
          <div style={{ width: 160 }}>
            <NumberField label={editUnit ? t("quantity", { unit: tf(`unit.${editUnit}`) }) : t("grams")} decimal value={value} onChange={(e) => setValue(e.target.value)} error={error} autoFocus />
          </div>
          <Button type="submit" size="sm">
            {t("done")}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
            {t("cancel")}
          </Button>
        </form>
      )}
    </li>
  );
}

/** Editor receptu (nový aj úprava). Úpravy sú lokálne, do DB idú „Uložiť recept“ — server všetko znova overí. */
export function RecipeEditor({ initial, foods, title }: { initial: RecipeEditorInitial; foods: PortalFoodOption[]; title: string }) {
  const t = useTranslations("recipes.editor");
  const tl = useTranslations("labels");
  const to = useO();
  const href = useHref();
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
  const [unmatched, setUnmatched] = useState<UnmatchedIngredient[]>([]);
  const [sourceUrl, setSourceUrl] = useState<string | null>(initial.sourceUrl);
  const [importInfo, setImportInfo] = useState<{ matched: number; total: number } | null>(null);
  const [pickingFor, setPickingFor] = useState<UnmatchedIngredient | null>(null);
  const [library, setLibrary] = useState(foods);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, startDelete] = useTransition();

  const signature = () => JSON.stringify([name, description, steps, servings, prep, slots, tagsText, visible, ingredients, !!imageFile, removeImage, unmatched, sourceUrl]);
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

  // náhľad vybranej fotky — data URL (CSP img-src blob: nepovoľuje)
  useEffect(() => {
    if (!imageFile) return setImagePreview(null);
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
    if (small.size > CLIENT_MAX_UPLOAD) return setError(t("photoTooLarge"));
    setError(null);
    setImageFile(small);
    setRemoveImage(false);
  };

  const save = () => {
    setError(null);
    setSavedMsg(false);
    if (unmatched.length > 0) return setError(t("unmatchedBlock", { count: unmatched.length }));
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
        ...(!initial.id && sourceUrl ? { sourceUrl } : {}),
      }),
    );
    if (imageFile) fd.set("image", imageFile);
    if (removeImage && !imageFile) fd.set("remove_image", "1");
    startTransition(async () => {
      const res = await saveRecipeAction({ error: null }, fd);
      if (res.error || !res.recipeId) return setError(res.error);
      if (!initial.id) {
        setBaseline(signature());
        router.replace(href(`/novy/trener/jedalnicky/recepty/${res.recipeId}`));
        return;
      }
      setImageFile(null);
      setRemoveImage(false);
      setSavedMsg(true);
      router.refresh();
    });
  };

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
      router.replace(href("/novy/trener/jedalnicky/recepty"));
    });
  };

  const busy = pending || deleting;

  return (
    <div className={o.page}>
      <PageHeader meta={<PLink to="/novy/trener/jedalnicky/recepty" className={o.link}>{t("back")}</PLink>} title={title} />
      <RecipesGate>
        <form
          className={o.stack24}
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          {importInfo && (
            <p className={`${o.notice} ${o.noticeWarn}`} role="status">
              {t("draftBanner")} {t("importSummary", { matched: importInfo.matched, total: importInfo.total })}
            </p>
          )}
          {sourceUrl && sourceDomain(sourceUrl) && <p className={o.muted}>{t("source", { domain: sourceDomain(sourceUrl) as string })}</p>}

          <Card pad={20}>
            <h2 className={o.h2} style={{ marginBottom: 12 }}>
              {t("photo")}
            </h2>
            <div className={r.photoRow}>
              {shownImage ? (
                // eslint-disable-next-line @next/next/no-img-element -- náhľad data/podpísanej URL
                <img src={shownImage} alt={t("photoPreviewAlt")} className={r.photoPreview} />
              ) : (
                <span className={r.photoPreview} aria-hidden="true">
                  <ImageIcon size={32} />
                </span>
              )}
              <div className={o.actions}>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className={r.fileInput}
                  tabIndex={-1}
                  onChange={(e) => {
                    void onPickFile(e.target.files?.[0] ?? null);
                    e.target.value = "";
                  }}
                />
                <Button variant="secondary" size="sm" onClick={() => fileRef.current?.click()} disabled={busy}>
                  {shownImage ? t("photoChange") : t("photoAdd")}
                </Button>
                {shownImage && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setImageFile(null);
                      setRemoveImage(true);
                    }}
                    disabled={busy}
                  >
                    {t("photoRemove")}
                  </Button>
                )}
              </div>
              {!imagePreview && !removeImage && initial.imageCredit && (
                <p className={r.credit} style={{ marginTop: 0 }}>
                  <a href={initial.imageCredit.authorUrl} target="_blank" rel="noopener noreferrer">
                    {initial.imageCredit.authorName}
                  </a>{" "}
                  / Unsplash
                </p>
              )}
              <p className={o.muted}>{t("photoHint")}</p>
            </div>
          </Card>

          <Card pad={20}>
            <div className={o.fieldGrid}>
              <TextField label={t("name")} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("namePlaceholder")} maxLength={RECIPE_NAME_MAX} required autoFocus={!initial.id} />
              <div className={`${o.fieldGrid} ${o.fieldGrid2}`}>
                <NumberField label={t("servings")} value={servings} onChange={(e) => setServings(e.target.value)} />
                <NumberField label={t("prepMinutes")} value={prep} onChange={(e) => setPrep(e.target.value)} hint={`max ${RECIPE_MAX_PREP_MINUTES}`} />
              </div>
              <div style={{ display: "grid", gap: 8 }}>
                <span style={{ fontSize: 14, fontWeight: 500 }}>{t("mealSlots")}</span>
                <div className={r.chips} role="group" aria-label={t("mealSlots")} style={{ flexWrap: "wrap" }}>
                  {MEAL_SLOT_ORDER.map((s) => (
                    <Button key={s} size="sm" variant={slots.includes(s) ? "primary" : "secondary"} aria-pressed={slots.includes(s)} onClick={() => toggleSlot(s)}>
                      {tl(`mealSlot.${s}`)}
                    </Button>
                  ))}
                </div>
              </div>
              <TextField label={t("tags")} value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder={t("tagsPlaceholder")} />
              <Textarea label={t("description")} value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t("descriptionPlaceholder")} maxLength={RECIPE_DESCRIPTION_MAX} />
            </div>
          </Card>

          {unmatched.length > 0 && (
            <Card pad={20}>
              <h2 className={o.h2}>{t("unmatchedTitle")}</h2>
              <p className={o.sub} style={{ margin: "4px 0 12px" }}>
                {t("unmatchedHint")}
              </p>
              {unmatched.map((u) => (
                <div key={u.entry_id} className={r.unmatched}>
                  <span style={{ flex: 1, minWidth: 160 }}>
                    {u.original} {u.grams ? <span className={o.muted}>· {t("unmatchedGuess", { grams: u.grams })}</span> : null}
                  </span>
                  <Button size="sm" onClick={() => (setPickingFor(u), setPicking(true))} disabled={busy || ingredients.length >= RECIPE_MAX_INGREDIENTS}>
                    {t("pickFood")}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setUnmatched((prev) => prev.filter((x) => x.entry_id !== u.entry_id))} disabled={busy}>
                    {t("removeUnmatched")}
                  </Button>
                </div>
              ))}
            </Card>
          )}

          <Card pad={20}>
            <div className={o.cardHead}>
              <h2 className={o.h2}>{t("ingredients")}</h2>
              <Button variant="secondary" size="sm" onClick={() => setPicking(true)} disabled={busy || ingredients.length >= RECIPE_MAX_INGREDIENTS}>
                {t("addIngredient")}
              </Button>
            </div>
            <p className={o.muted}>{t("ingredientsHint")}</p>
            {ingredients.length === 0 ? (
              <p className={o.sub} style={{ marginTop: 12 }}>
                {t("ingredientsEmpty")}
              </p>
            ) : (
              <ul className={r.ingList} style={{ marginTop: 8 }}>
                {ingredients.map((ing) => (
                  <IngredientRow key={ing.entry_id} ing={ing} onChange={(next) => setIngredients((prev) => prev.map((x) => (x.entry_id === ing.entry_id ? next : x)))} onRemove={() => setIngredients((prev) => prev.filter((x) => x.entry_id !== ing.entry_id))} />
                ))}
              </ul>
            )}
            {ingredients.length > 0 && (
              <div style={{ marginTop: 16, paddingTop: 16, borderTop: "1px solid var(--line)" }} aria-live="polite">
                <p className={o.h3} style={{ marginBottom: 8 }}>
                  {t("perServingTitle")}
                </p>
                <div className={r.perServing}>
                  <span>
                    kcal<b>{perServing.kcal}</b>
                  </span>
                  <span>
                    B<b>{perServing.proteinG}</b>
                  </span>
                  <span>
                    S<b>{perServing.carbsG}</b>
                  </span>
                  <span>
                    T<b>{perServing.fatG}</b>
                  </span>
                </div>
                <p className={o.muted} style={{ marginTop: 8 }}>
                  {t("totalLine", { kcal: total.kcal, grams: total.grams })}
                </p>
              </div>
            )}
          </Card>

          <Card pad={20}>
            <div className={o.cardHead}>
              <h2 className={o.h2}>{t("steps")}</h2>
              <Button variant="secondary" size="sm" onClick={() => setSteps((prev) => [...prev, ""])} disabled={steps.length >= RECIPE_MAX_STEPS}>
                {t("addStep")}
              </Button>
            </div>
            <div className={o.stack}>
              {steps.map((step, i) => (
                <div key={i} className={r.stepRow}>
                  <span className={r.stepNum} aria-hidden="true">
                    {i + 1}
                  </span>
                  <Textarea
                    label={t("stepPlaceholder", { n: i + 1 })}
                    value={step}
                    maxLength={RECIPE_STEP_MAX}
                    onChange={(e) => setSteps((prev) => prev.map((s, idx) => (idx === i ? e.target.value : s)))}
                    style={{ minHeight: 72 }}
                  />
                  <span style={{ display: "flex", marginTop: 28 }}>
                    {i > 0 && (
                      <button
                        type="button"
                        className={o.iconBtn}
                        aria-label={t("moveStepUp", { n: i + 1 })}
                        onClick={() =>
                          setSteps((prev) => {
                            const next = [...prev];
                            [next[i - 1], next[i]] = [next[i], next[i - 1]];
                            return next;
                          })
                        }
                      >
                        <ArrowUpIcon />
                      </button>
                    )}
                    <button type="button" className={`${o.iconBtn} ${o.iconBtnDanger}`} aria-label={t("removeStep", { n: i + 1 })} onClick={() => setSteps((prev) => prev.filter((_, idx) => idx !== i))}>
                      <TrashIcon />
                    </button>
                  </span>
                </div>
              ))}
            </div>
          </Card>

          <Card pad={20}>
            <Checkbox checked={visible} onChange={(e) => setVisible(e.target.checked)}>
              <b style={{ fontWeight: 600 }}>{t("visible")}</b>
              <span style={{ display: "block", color: "var(--text-3)", fontSize: 13 }}>{t("visibleHint")}</span>
            </Checkbox>
          </Card>

          {initial.id && (
            <div className={o.actions}>
              {confirmDelete ? (
                <div className={o.confirmRow}>
                  <span className={o.confirmText}>{t("deleteConfirm")}</span>
                  <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)} disabled={busy}>
                    {t("deleteNo")}
                  </Button>
                  <Button size="sm" onClick={remove} busy={deleting}>
                    {deleting ? t("deleting") : t("deleteYes")}
                  </Button>
                </div>
              ) : (
                <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(true)} disabled={busy}>
                  <TrashIcon size={16} />
                  {t("delete")}
                </Button>
              )}
            </div>
          )}

          <FloatBar
            label={t("save")}
            actions={
              <Button type="submit" size="sm" busy={pending}>
                {pending ? t("saving") : t("save")}
              </Button>
            }
          >
            <span role="status" className={error ? o.err : o.sub}>
              {error ?? (savedMsg && !dirty ? t("saved") : dirty ? to("recipe.unsavedShort") : <Badge>{to("recipe.upToDate")}</Badge>)}
            </span>
          </FloatBar>
        </form>

        {picking && (
          <FoodPicker
            title={t("pickerTitle")}
            note={pickingFor ? pickingFor.original : null}
            library={library}
            staples={library.filter((f) => f.source === "import")}
            onSubmit={(option, grams, portion) => {
              addIngredient(option, grams, portion);
              if (pickingFor && option.foodId) setUnmatched((prev) => prev.filter((x) => x.entry_id !== pickingFor.entry_id));
            }}
            onFoodCreated={(option) => setLibrary((prev) => [...prev, option])}
            onClose={() => {
              setPicking(false);
              setPickingFor(null);
            }}
          />
        )}
      </RecipesGate>
    </div>
  );
}
