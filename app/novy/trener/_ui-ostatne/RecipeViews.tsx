"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState, useTransition } from "react";
import { Badge, Button, ButtonLink, Card, EmptyState, GlassBadge, PageHeader, Sheet, TextField, Textarea, Tabs } from "../../ui";
import { importRecipeAction } from "@/app/dashboard/jedalnicky/recepty/importActions";
import { copyLibraryRecipeAction } from "@/app/dashboard/jedalnicky/recepty/actions";
import { IMPORT_DRAFT_KEY, IMPORT_DRAFT_PARAM } from "@/app/dashboard/jedalnicky/recepty/importDraft";
import { IMPORT_TEXT_RAW_MAX } from "@/lib/recipeImportCore";
import { MEAL_SLOT_ORDER, type MealSlot } from "@/lib/meals";
import { recipePerServing, recipeTotals, type RecipeIngredient } from "@/lib/recipes";
import type { ImageCredit } from "@/lib/recipeImages";
import type { LibraryCardData, RecipeCardData } from "@/lib/recipesData";
import { usePortionLabel } from "@/app/components/food/usePortionLabel";
import { useBilling } from "@/app/dashboard/BillingContext";
import { useHref, useO } from "../_i18n-ostatne";
import { Locked, PLink, SubNav } from "./Common";
import { MealSubNav } from "./HomeViews";
import { ImageIcon } from "./icons";
import { FloatBack } from "./FloatBack";
import r from "./recipes.module.css";
import o from "./o.module.css";

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Obal sekcie Recepty: tarifa s receptami (Pro, Business) vykreslí obsah, inak zamknutá karta. */
function Gate({ children }: { children: React.ReactNode }) {
  const billing = useBilling();
  const t = useTranslations("recipes.locked");
  const tb = useTranslations("billing");
  const to = useO();
  if (billing.features.recipes) return <>{children}</>;
  const tier = tb("tiers.pro");
  return <Locked title={billing.readOnly ? t("readOnly") : t("title", { tier })} text={billing.readOnly ? undefined : t("text", { tier })} cta={to("meal.seePlans")} />;
}

function Segment({ active }: { active: "mine" | "library" }) {
  const t = useTranslations("recipes");
  return (
    <SubNav
      label={t("segmentAria")}
      active={active}
      items={[
        { key: "mine", href: "/novy/trener/jedalnicky/recepty", label: t("tabMine") },
        { key: "library", href: "/novy/trener/jedalnicky/recepty/kniznica", label: t("tabLibrary") },
      ]}
    />
  );
}

/** Zoznam receptov — hľadanie, filter podľa jedla dňa, karty s veľkou fotkou. */
function RecipeGrid({ recipes, variant }: { recipes: (RecipeCardData | LibraryCardData)[]; variant: "own" | "library" }) {
  const t = useTranslations("recipes.list");
  const tLib = useTranslations("recipes.library");
  const tl = useTranslations("labels");
  const [query, setQuery] = useState("");
  const [slot, setSlot] = useState<MealSlot | null>(null);
  const shown = useMemo(() => {
    const q = norm(query.trim());
    return recipes.filter((rc) => (!slot || rc.mealSlots.includes(slot)) && (!q || norm(rc.name).includes(q) || rc.tags.some((tag) => norm(tag).includes(q))));
  }, [recipes, query, slot]);

  if (recipes.length === 0)
    return (
      <Card pad={0}>
        <EmptyState
          icon="utensils"
          title={t("emptyTitle")}
          text={t("emptyText")}
          action={
            variant === "own" && (
              <div className={o.actions} style={{ justifyContent: "center" }}>
                <ButtonLink href="/novy/trener/jedalnicky/recepty/kniznica" size="sm">
                  {t("emptyLibrary")}
                </ButtonLink>
                <ButtonLink href="/novy/trener/jedalnicky/recepty/new" size="sm" variant="secondary">
                  {t("emptyNew")}
                </ButtonLink>
              </div>
            )
          }
        />
      </Card>
    );

  return (
    <div className={o.stack24}>
      <div className={r.toolbar}>
        <TextField label={variant === "library" ? tLib("searchLabel") : t("searchLabel")} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={variant === "library" ? tLib("searchPlaceholder") : t("searchPlaceholder")} />
        <div className={r.chips} role="group" aria-label={t("filterAria")}>
          <Button size="sm" variant={slot === null ? "primary" : "secondary"} aria-pressed={slot === null} onClick={() => setSlot(null)}>
            {t("allSlots")}
          </Button>
          {MEAL_SLOT_ORDER.map((s) => (
            <Button key={s} size="sm" variant={slot === s ? "primary" : "secondary"} aria-pressed={slot === s} onClick={() => setSlot(slot === s ? null : s)}>
              {tl(`mealSlot.${s}`)}
            </Button>
          ))}
        </div>
        <p className={o.muted}>{t("count", { count: shown.length })}</p>
      </div>
      {shown.length === 0 ? (
        <p className={o.sub}>{t("noResults")}</p>
      ) : (
        <ul className={r.grid}>
          {shown.map((rc) => (
            <li key={rc.id}>
              <PLink to={variant === "library" ? `/novy/trener/jedalnicky/recepty/kniznica/${rc.id}` : `/novy/trener/jedalnicky/recepty/${rc.id}`} className={r.card}>
                {rc.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- podpísaná URL z Supabase Storage / statický súbor
                  <img src={rc.imageUrl} alt="" className={r.thumb} loading="lazy" />
                ) : (
                  <span className={`${r.thumb} ${r.thumbEmpty}`} role="img" aria-label={t("noPhoto")}>
                    <ImageIcon size={28} />
                  </span>
                )}
                <span className={r.cardBody}>
                  <span className={r.cardName}>{rc.name}</span>
                  <span className={r.cardMeta}>
                    {t("perServing", { kcal: rc.perServing.kcal })} · {t("servings", { count: rc.servings })}
                    {rc.prepMinutes ? ` · ${t("minutes", { n: rc.prepMinutes })}` : ""}
                  </span>
                  <span className={r.cardMacros}>
                    <span>B {rc.perServing.proteinG}</span>
                    <span>S {rc.perServing.carbsG}</span>
                    <span>T {rc.perServing.fatG}</span>
                  </span>
                  {variant === "own" && rc.visibleToClients && (
                    <span className={r.cardTags}>
                      <Badge tone="accent">{t("shared")}</Badge>
                    </span>
                  )}
                  {variant === "library" && "copiedRecipeId" in rc && rc.copiedRecipeId && (
                    <span className={r.cardTags}>
                      <Badge tone="moss">{tLib("alreadyHave")}</Badge>
                    </span>
                  )}
                </span>
              </PLink>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const PROGRESS_KEYS = ["progress1", "progress2", "progress3"] as const;

/** „Importovať recept“ (text alebo odkaz): koncept ide len do sessionStorage a otvorí sa v editore neuložený. */
function ImportRecipe() {
  const t = useTranslations("recipes.import");
  const router = useRouter();
  const href = useHref();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"text" | "url">("text");
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!pending) return setStep(0);
    const id = window.setInterval(() => setStep((s) => Math.min(s + 1, PROGRESS_KEYS.length - 1)), 5000);
    return () => window.clearInterval(id);
  }, [pending]);

  const canSubmit = mode === "text" ? text.trim().length >= 20 : url.trim().length >= 8;
  const submit = () => {
    setError(null);
    const fd = new FormData();
    fd.set("mode", mode);
    if (mode === "text") fd.set("text", text);
    else fd.set("url", url.trim());
    start(async () => {
      const res = await importRecipeAction({ error: null }, fd);
      if (res.error || !res.draft) return setError(res.error ?? t("errors.aiFailed"));
      try {
        sessionStorage.setItem(IMPORT_DRAFT_KEY, JSON.stringify({ at: Date.now(), draft: res.draft }));
      } catch {
        return setError(t("errors.aiFailed"));
      }
      router.push(href(`/novy/trener/jedalnicky/recepty/new?${IMPORT_DRAFT_PARAM}=1`));
    });
  };

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        {t("button")}
      </Button>
      <Sheet open={open} onClose={() => !pending && setOpen(false)} title={t("title")} closeLabel={t("close")}>
        <form
          style={{ display: "grid", gap: 16 }}
          onSubmit={(e) => {
            e.preventDefault();
            if (canSubmit && !pending) submit();
          }}
        >
          <p className={o.sub}>{t("intro")}</p>
          <Tabs variant="segmented" label={t("tabsAria")} value={mode} onChange={setMode} items={[{ value: "text", label: t("tabText") }, { value: "url", label: t("tabUrl") }]} />
          {mode === "text" ? (
            <Textarea label={t("textLabel")} value={text} onChange={(e) => setText(e.target.value)} placeholder={t("textPlaceholder")} maxLength={IMPORT_TEXT_RAW_MAX} disabled={pending} style={{ minHeight: 160 }} />
          ) : (
            <TextField label={t("urlLabel")} type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={t("urlPlaceholder")} maxLength={2000} disabled={pending} />
          )}
          <p className={o.muted}>{t("rights")}</p>
          {pending && (
            <p className={o.sub} role="status" aria-live="polite">
              {t(PROGRESS_KEYS[step])} <span className={o.muted}>{t("progressNote")}</span>
            </p>
          )}
          {error && (
            <p className={o.err} role="alert">
              {error}
            </p>
          )}
          <div className={o.actions}>
            <Button type="submit" disabled={!canSubmit} busy={pending}>
              {t("submit")}
            </Button>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              {t("cancel")}
            </Button>
          </div>
        </form>
      </Sheet>
    </>
  );
}

/** /novy/trener/jedalnicky/recepty a /kniznica */
export function RecipesHomeView({ variant, recipes, status }: { variant: "own" | "library"; recipes: (RecipeCardData | LibraryCardData)[]; status: "ok" | "notReady" | "error" }) {
  const t = useTranslations("recipes");
  return (
    <div className={o.page}>
      <PageHeader
        title={t("title")}
        meta={variant === "library" ? t("library.subtitle") : t("subtitle")}
        actions={
          variant === "own" && status === "ok" ? (
            <>
              <ImportRecipe />
              <ButtonLink href="/novy/trener/jedalnicky/recepty/new" size="sm">
                {t("list.newRecipe")}
              </ButtonLink>
            </>
          ) : undefined
        }
      />
      <MealSubNav active="recipes" />
      <Gate>
        <Segment active={variant === "own" ? "mine" : "library"} />
        {status === "notReady" ? (
          <p className={o.notice} role="status">
            {variant === "library" ? t("library.notReady") : t("notReady")}
          </p>
        ) : status === "error" ? (
          <p className={`${o.notice} ${o.noticeError}`} role="alert">
            {t("loadError")}
          </p>
        ) : (
          <RecipeGrid recipes={recipes} variant={variant} />
        )}
      </Gate>
    </div>
  );
}

export interface LibraryRecipeViewData {
  id: string;
  name: string;
  description: string | null;
  steps: string[];
  tags: string[];
  servings: number;
  prepMinutes: number | null;
  mealSlots: string[];
  ingredients: RecipeIngredient[];
  imageUrl?: string | null;
  imageCredit?: ImageCredit | null;
}

/** /kniznica/[libraryId] — náhľad hotového receptu FitPilot s „Pridať k mojim“. Fotka je hlavný prvok. */
export function LibraryRecipeDetail({ recipe, copiedRecipeId, status }: { recipe: LibraryRecipeViewData | null; copiedRecipeId: string | null; status: "ok" | "notReady" | "error" }) {
  const t = useTranslations("recipes.library");
  const tr = useTranslations("recipes");
  const tl = useTranslations("labels");
  const router = useRouter();
  const href = useHref();
  const portionLabel = usePortionLabel();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (!recipe)
    return (
      <div className={o.page}>
        <PageHeader title={tr("title")} />
        <Gate>
          <p className={o.notice} role={status === "error" ? "alert" : "status"}>
            {status === "notReady" ? t("notReady") : tr("loadError")}
          </p>
        </Gate>
      </div>
    );

  const perServing = recipePerServing(recipe.ingredients, recipe.servings);
  const total = recipeTotals(recipe.ingredients);
  const slots = MEAL_SLOT_ORDER.filter((s) => recipe.mealSlots.includes(s));
  const add = () => {
    setError(null);
    start(async () => {
      const res = await copyLibraryRecipeAction(recipe.id);
      if (res.error || !res.recipeId) return setError(res.error);
      router.push(href(`/novy/trener/jedalnicky/recepty/${res.recipeId}`));
    });
  };

  return (
    <div className={o.page}>
      <Gate>
        <div>
          <div className={r.hero}>
            {recipe.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- statický súbor z public/recipes/library
              <img src={recipe.imageUrl} alt="" className={r.heroImg} />
            ) : (
              <div className={`${r.heroImg} ${r.thumbEmpty}`} style={{ display: "grid" }}>
                <ImageIcon size={40} />
              </div>
            )}
            <div className={r.heroBack}>
              <FloatBack href="/novy/trener/jedalnicky/recepty/kniznica" label={t("back")} />
            </div>
            <div className={r.heroBadges}>
              <GlassBadge>{t("servingsLine", { count: recipe.servings })}</GlassBadge>
              {recipe.prepMinutes ? <GlassBadge>{t("prep", { n: recipe.prepMinutes })}</GlassBadge> : null}
            </div>
          </div>
          {recipe.imageCredit && (
            <p className={r.credit}>
              {tr("credit.prefix")}{" "}
              <a href={recipe.imageCredit.authorUrl} target="_blank" rel="noopener noreferrer">
                {recipe.imageCredit.authorName}
              </a>{" "}
              /{" "}
              <a href={recipe.imageCredit.photoUrl} target="_blank" rel="noopener noreferrer">
                Unsplash
              </a>
            </p>
          )}
        </div>

        <PageHeader
          meta={<Badge tone="accent">{t("badge")}</Badge>}
          title={recipe.name}
          actions={
            copiedRecipeId ? (
              <ButtonLink href={href(`/novy/trener/jedalnicky/recepty/${copiedRecipeId}`)} variant="secondary" size="sm">
                {t("openMine")}
              </ButtonLink>
            ) : (
              <Button size="sm" onClick={add} busy={pending} data-testid="library-add">
                {pending ? t("adding") : t("add")}
              </Button>
            )
          }
        />

        {error && (
          <p className={`${o.notice} ${o.noticeError}`} role="alert">
            {error}
          </p>
        )}
        {recipe.description && <p style={{ fontSize: 16, lineHeight: "26px", maxWidth: 720 }}>{recipe.description}</p>}
        <p className={o.sub}>
          {t("servingsLine", { count: recipe.servings })}
          {recipe.prepMinutes ? ` · ${t("prep", { n: recipe.prepMinutes })}` : ""}
          {slots.length > 0 ? ` · ${slots.map((s) => tl(`mealSlot.${s}`)).join(", ")}` : ""}
          {recipe.tags.length > 0 ? ` · ${recipe.tags.join(" · ")}` : ""}
        </p>

        <div className={`${o.cols} ${r.detailCols}`}>
          <Card>
            <h2 className={o.h3} style={{ marginBottom: 12 }}>
              {t("perServing")}
            </h2>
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
            <p className={o.muted} style={{ marginTop: 12 }}>
              {total.kcal} kcal · {total.grams} g
            </p>
            <h2 className={o.h3} style={{ margin: "24px 0 8px" }}>
              {t("ingredients")}
            </h2>
            <ul className={r.ingList}>
              {recipe.ingredients.map((i) => (
                <li key={i.entry_id} className={r.ingRow}>
                  <span>{i.food_name}</span>
                  <span className={r.ingQty}>{portionLabel({ grams: i.grams, unit: i.portion_unit, qty: i.portion_qty, base: i.portion_base })}</span>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            {recipe.steps.length > 0 && (
              <>
                <h2 className={o.h3} style={{ marginBottom: 16 }}>
                  {t("steps")}
                </h2>
                <ol className={r.stepList}>
                  {recipe.steps.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ol>
              </>
            )}
            <p className={o.muted} style={{ marginTop: recipe.steps.length ? 24 : 0 }}>
              {copiedRecipeId ? t("alreadyHave") : t("addHint")}
            </p>
          </Card>
        </div>
      </Gate>
    </div>
  );
}

export { Gate as RecipesGate };
