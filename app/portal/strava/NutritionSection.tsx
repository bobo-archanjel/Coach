"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { createPortal } from "react-dom";
import type { PlanSource, PortalFoodOption, PortalMealEntry, PortalMealPlanOption, PortalMealTemplate, PortalNutritionData } from "@/lib/portal/types";
import { usePortionLabel } from "@/app/components/food/usePortionLabel";
import { ActionDownloadIcon, ActionEditIcon, ActionPreviewIcon, ActionTemplateIcon, ActionTrashIcon, ActionUseIcon } from "@/app/components/ActionIcons";
import { BuilderDialog } from "@/app/components/BuilderDialog";
import { MEAL_SLOT_ORDER, scaleFoodMacros, sumMacros } from "@/lib/meals";
import pa from "@/app/components/planActions.module.css";
import { PlanBand } from "@/app/components/PlanBand";
import { PlansTabs, type PlansTab } from "../PlansTabs";
import {
  chooseActiveMealPlanAction,
  deleteClientMealPlanAction,
  deleteOwnMealTemplateAction,
  getMealStaplesAction,
  saveOwnMealTemplateAction,
} from "./actions";
import styles from "../portal.module.css";
import { MacroGoalDialog } from "./MacroGoalDialog";
import { RecipeCardDialog } from "./RecipeCardDialog";
import rc from "./recipeCard.module.css";
import { clearMealDraft, loadMealDraft, type MealBuilderDraft } from "./mealDraft";

/* /portal/strava — makro cieľ, aktívny jedálniček (od trénera alebo vlastný, prepínač
   „Zmeniť“), vlastné šablóny a builder vlastného jedálnička (0067). Vzor: TrainingSection —
   builder je v histórii ako ?tvorba=1 (späť / potiahnutie / „Strava“ v menu ho zavrie). */

const BUILDER_PARAM = "tvorba";

function urlWithBuilder(open: boolean): string {
  const url = new URL(window.location.href);
  if (open) url.searchParams.set(BUILDER_PARAM, "1");
  else url.searchParams.delete(BUILDER_PARAM);
  return `${url.pathname}${url.search}${url.hash}`;
}

// Builder s panelom potravín potrebuje len klient, ktorý si jedálniček naozaj zostavuje.
const ClientMealBuilder = dynamic(() => import("./ClientMealBuilder").then((m) => m.ClientMealBuilder), {
  loading: () => <BuilderLoading />,
});

function BuilderLoading() {
  const t = useTranslations("portal.nutrition");
  return <p className={styles.trEmptyDay}>{t("loading")}</p>;
}

const MACRO_TILES = [
  { key: "proteinG", label: "protein", color: "var(--accent)" },
  { key: "carbsG", label: "carbs", color: "var(--plate-yellow)" },
  { key: "fatG", label: "fat", color: "var(--moss)" },
] as const;

const PlusIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
  </svg>
);
const ChevronIcon = ({ className }: { className?: string }) => (
  <svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const ListIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M9 6h11M9 12h11M9 18h11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <circle cx="4.5" cy="6" r="1.4" fill="currentColor" />
    <circle cx="4.5" cy="12" r="1.4" fill="currentColor" />
    <circle cx="4.5" cy="18" r="1.4" fill="currentColor" />
  </svg>
);
const CloseIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
    <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);
const CheckIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
    <path d="M5 12.5l4.5 4.5L19 7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export function NutritionSection({
  data,
  initialStaples = [],
}: {
  data: PortalNutritionData;
  /** DEV náhľad bez session — potraviny pre panel (inak sa načítajú pri otvorení buildera) */
  initialStaples?: PortalFoodOption[];
}) {
  const t = useTranslations("portal.nutrition");
  const portionLabel = usePortionLabel();
  const { macroGoal, mealPlanId, mealPlanName, mealDays, plans, activeSource, editableDays, templates } = data;

  const [mode, setMode] = useState<"list" | "build">("list");
  const [editing, setEditing] = useState(false);
  const [macroOpen, setMacroOpen] = useState(false);
  const [fromTemplate, setFromTemplate] = useState<PortalMealTemplate | null>(null);
  // Rozpracovaný jedálniček v prehliadači (mealDraft.ts) — karta „Pokračovať“ v zozname;
  // `resumeDraft` = koncept, s ktorým sa builder práve otvoril.
  const [savedDraft, setSavedDraft] = useState<MealBuilderDraft | null>(null);
  const [resumeDraft, setResumeDraft] = useState<MealBuilderDraft | null>(null);
  useEffect(() => {
    setSavedDraft(loadMealDraft(data.draftOwner));
  }, [data.draftOwner]);
  // Jedálničky / Moje šablóny — prepínač v hlavičke sekcie
  const [tab, setTab] = useState<PlansTab>("plans");
  const [plansOpen, setPlansOpen] = useState(false);
  const plansBtnRef = useRef<HTMLButtonElement>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmTplDelete, setConfirmTplDelete] = useState<string | null>(null);
  // „Náhľad“ šablóny — okno s jej dňami a jedlami (bez úprav)
  const [previewTpl, setPreviewTpl] = useState<PortalMealTemplate | null>(null);
  const tl = useTranslations("labels");
  // položka z receptu (0094), ktorej karta je práve otvorená
  const tr = useTranslations("recipes.builder");
  const tc = useTranslations("recipes.card");
  const [openRecipe, setOpenRecipe] = useState<PortalMealEntry | null>(null);
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Generické potraviny (~2000) až pri otvorení buildera, raz za návštevu.
  const [staples, setStaples] = useState<PortalFoodOption[]>(initialStaples);
  const staplesRequest = useRef(false);

  const openBuilder = (edit: boolean, template: PortalMealTemplate | null = null, resume: MealBuilderDraft | null = null) => {
    setEditing(edit);
    setFromTemplate(template);
    setResumeDraft(resume);
    setError(null);
    setNote(null);
    setMode("build");
    if (!new URLSearchParams(window.location.search).has(BUILDER_PARAM)) {
      window.history.pushState(null, "", urlWithBuilder(true));
    }
    // jedna požiadavka naraz, mimo transition — dôvod v TrainingSection (openBuilder)
    if (staples.length === 0 && !staplesRequest.current) {
      staplesRequest.current = true;
      getMealStaplesAction()
        .then(setStaples, () => {})
        .finally(() => {
          staplesRequest.current = false;
        });
    }
  };
  const closeBuilder = useCallback(() => {
    setMode("list");
    setEditing(false);
    setFromTemplate(null);
    setResumeDraft(null);
    // odchod bez uloženia → koncept ostal v prehliadači, karta „Pokračovať“ ho ponúkne
    setSavedDraft(loadMealDraft(data.draftOwner));
  }, [data.draftOwner]);
  const continueDraft = () => {
    if (!savedDraft) return;
    // úprava patrí aktívnemu vlastnému jedálničku — keď už nie je (zmazaný / prepnutý), koncept nemá k čomu patriť
    if (savedDraft.planId && (savedDraft.planId !== mealPlanId || !editableDays)) {
      clearMealDraft(data.draftOwner);
      setSavedDraft(null);
      return;
    }
    openBuilder(Boolean(savedDraft.planId), null, savedDraft);
  };
  const discardDraft = () => {
    clearMealDraft(data.draftOwner);
    setSavedDraft(null);
  };
  const leaveBuilder = () => {
    if (new URLSearchParams(window.location.search).has(BUILDER_PARAM)) window.history.back();
    else closeBuilder();
  };
  // ?tvorba zmizlo (späť v prehliadači / potiahnutie / „Strava“ v menu) → zatvoriť builder.
  const searchParams = useSearchParams();
  const hasBuilderParam = searchParams.has(BUILDER_PARAM);
  // ?plan=<id> z odkazu zvončeka: server už vykreslil ten jedálniček (aktívny sa nemení); z adresy ho zložíme,
  // aby neprežil prepnutie jedálnička v okne „Jedálničky“ ani obnovenie stránky.
  const hasPlanParam = searchParams.has("plan");
  useEffect(() => {
    if (!hasPlanParam) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("plan");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }, [hasPlanParam]);
  const hadBuilderParam = useRef(hasBuilderParam);
  useEffect(() => {
    if (hadBuilderParam.current && !hasBuilderParam) closeBuilder();
    hadBuilderParam.current = hasBuilderParam;
  }, [hasBuilderParam, closeBuilder]);
  // ?tvorba po obnovení stránky (builder je zatvorený) — z adresy preč.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has(BUILDER_PARAM)) {
      window.history.replaceState(null, "", urlWithBuilder(false));
    }
  }, []);

  const removePlan = () => {
    if (!mealPlanId) return;
    setError(null);
    startTransition(async () => {
      const res = await deleteClientMealPlanAction(mealPlanId);
      if (res.error) setError(res.error);
      else setConfirmDelete(false);
    });
  };

  const saveTemplate = () => {
    if (!mealPlanId) return;
    setError(null);
    setNote(null);
    startTransition(async () => {
      const res = await saveOwnMealTemplateAction(mealPlanId);
      setNote({ text: res.error ?? t("templateSaved"), error: Boolean(res.error) });
    });
  };

  const removeTemplate = (templateId: string) => {
    setError(null);
    startTransition(async () => {
      const res = await deleteOwnMealTemplateAction(templateId);
      if (res.error) setError(res.error);
      else setConfirmTplDelete(null);
    });
  };

  if (mode === "build") {
    return (
      <ClientMealBuilder
        initial={editing && mealPlanId && editableDays ? { id: mealPlanId, name: mealPlanName ?? "", days: editableDays } : null}
        template={fromTemplate}
        staples={staples}
        macroGoal={macroGoal}
        onCancel={leaveBuilder}
        onSaved={leaveBuilder}
        draftOwner={data.draftOwner}
        resume={resumeDraft}
      />
    );
  }

  const isOwn = activeSource === "client" && Boolean(editableDays);

  return (
    <>
      {/* hlavička len pri zozname — v builderi jedálnička nie je (klient vie, že je v Strave) */}
      <header>
        <h1 className={styles.pageTitle}>{t("title")}</h1>
        <p className={styles.pageSub}>{t("sub")}</p>
      </header>
      <div className={styles.panel} data-tour="nutrition-goal">
        <div className={styles.panelHead}>
          <div className={styles.macroHeadMain}>
            <p className={styles.panelLabel}>{t("macroGoal")}</p>
            {macroGoal && (
              <span className={styles.macroSource} data-testid="macro-source">
                {macroGoal.source === "client" ? t("sourceOwn") : macroGoal.formerTrainer ? t("sourceFormerTrainer") : t("sourceTrainer")}
              </span>
            )}
          </div>
          <button type="button" className={styles.macroSetBtn} onClick={() => setMacroOpen(true)} data-testid="macro-set-btn">
            {t("setMacros")}
          </button>
        </div>
        {macroGoal ? (
          <>
            <div className={styles.kcalBig}>
              {macroGoal.caloriesTarget}
              <span className={styles.kcalUnit}>{t("kcalPerDay")}</span>
            </div>
            <p className={styles.kcalSub}>
              BMR {macroGoal.bmr} kcal · TDEE {macroGoal.tdee} kcal
            </p>
            <div className={styles.macroGrid}>
              {MACRO_TILES.map(({ key, label, color }) => (
                <div key={key} className={styles.macroTile}>
                  <div className={styles.macroTileVal}>
                    {macroGoal[key]}
                    <small>g</small>
                  </div>
                  <div className={styles.macroTileLabel}>{t(label)}</div>
                  <span className={styles.macroTileBar} style={{ background: color }} aria-hidden="true" />
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className={styles.sessionQuiet}>
            <p>{t("noGoal")}</p>
          </div>
        )}
      </div>

      {openRecipe?.recipeId && (
        <RecipeCardDialog entry={openRecipe} recipe={openRecipe.recipeCard ?? data.recipes?.[openRecipe.recipeId] ?? null} onClose={() => setOpenRecipe(null)} />
      )}
      {macroOpen && <MacroGoalDialog setup={data.macroSetup} currentSource={macroGoal?.source ?? null} onClose={() => setMacroOpen(false)} />}

      <section aria-label={t("mealPlan")} className={styles.trWrap} data-tour="nutrition-plan">
        <div className={`${styles.trHead} ${styles.trHeadTabs}`}>
          <h2 className={styles.srOnly}>{t("mealPlan")}</h2>
          <PlansTabs
            value={tab}
            onChange={(next) => {
              setTab(next);
              setConfirmTplDelete(null);
            }}
            plansLabel={t("tabPlans")}
            templatesLabel={t("myTemplates")}
            plansCount={plans.length}
            templatesCount={templates.length}
            ariaLabel={t("tabsSectionAria")}
            templatesTour="nutrition-templates"
          />
          <button
            type="button"
            className={plans.length > 0 ? styles.trBuildBtnGhost : styles.trBuildBtn}
            onClick={() => openBuilder(false)}
            data-tour="nutrition-own"
          >
            <PlusIcon /> {t("ownMealPlan")}
          </button>
        </div>

        {error && (
          <p className={styles.trError} role="alert">
            {error}
          </p>
        )}

        {savedDraft && (
          <div className={styles.trDraft} role="status" data-testid="meal-builder-draft">
            <p className={styles.trDraftText}>
              <span className={styles.trDraftLabel}>{savedDraft.planId ? t("draftEditTitle") : t("draftTitle")}</span>
              <span className={styles.trDraftName}>{savedDraft.name.trim() || t("draftUnnamed")}</span>
            </p>
            <div className={pa.gridRow}>
              <button type="button" className={`${pa.action} ${pa.small} ${pa.primary}`} onClick={continueDraft}>
                <ActionEditIcon />
                {t("draftContinue")}
              </button>
              <button type="button" className={`${pa.action} ${pa.small} ${pa.danger}`} onClick={discardDraft}>
                <ActionTrashIcon />
                {t("draftDiscard")}
              </button>
            </div>
          </div>
        )}

        {tab === "templates" ? (
          templates.length === 0 ? (
            <div className={styles.panel}>
              <p className={styles.trEmptyBody}>{t("templatesEmpty")}</p>
            </div>
          ) : (
            <div>
              {/* karty šablón — rovnaký vzhľad ako karty tréningových plánov */}
              <ul id="moje-sablony-jedalnicka" className={styles.trPlanList}>
                {templates.map((tpl) => {
                  const dayKcal = tpl.days.map((d) => sumMacros(d.meals.map((m) => scaleFoodMacros(m, m.grams))).kcal);
                  const withFood = dayKcal.filter((k) => k > 0);
                  const avgKcal = withFood.length ? Math.round(withFood.reduce((a, b) => a + b, 0) / withFood.length) : null;
                  return (
                    <li key={tpl.id} className={styles.trPlan} data-testid="template-card">
                      <PlanBand name={tpl.name} countLabel={t("days", { count: tpl.days.length })} activeLabel={null} chips={[]} />
                      <div className={styles.trPlanBody}>
                        <p className={styles.tplSummary}>
                          {avgKcal != null ? t("tplAvgKcal", { kcal: avgKcal }) : t("tplNoFood")}
                        </p>
                        {tpl.days.length > 0 && (
                          <ul className={styles.trDayList} data-scroll={tpl.days.length > 3 || undefined}>
                            {tpl.days.map((d, i) => (
                              <li key={i} className={styles.tplDayRow}>
                                <span className={styles.trDayMark} aria-hidden="true">
                                  {i + 1}
                                </span>
                                <span className={styles.trDayBtnName}>{d.name}</span>
                                <span className={styles.trDayCount}>{dayKcal[i]} kcal</span>
                              </li>
                            ))}
                          </ul>
                        )}
                        <div className={styles.trPlanFoot}>
                          {confirmTplDelete === tpl.id ? (
                            <div className={pa.confirm}>
                              <span className={pa.confirmText}>{t("deleteTemplate")}</span>
                              <span className={pa.confirmBtns}>
                                <button type="button" className={pa.confirmNo} onClick={() => setConfirmTplDelete(null)} disabled={pending}>
                                  {t("no")}
                                </button>
                                <button type="button" className={pa.confirmYes} onClick={() => removeTemplate(tpl.id)} disabled={pending}>
                                  {t("delete")}
                                </button>
                              </span>
                            </div>
                          ) : (
                            <div className={pa.row}>
                              <button type="button" className={pa.action} onClick={() => setPreviewTpl(tpl)}>
                                <ActionPreviewIcon />
                                {t("preview")}
                              </button>
                              <button type="button" className={`${pa.action} ${pa.primary}`} onClick={() => openBuilder(false, tpl)}>
                                <ActionUseIcon />
                                {t("use")}
                              </button>
                              <button type="button" className={`${pa.action} ${pa.danger}`} onClick={() => setConfirmTplDelete(tpl.id)}>
                                <ActionTrashIcon />
                                {t("delete")}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
              {previewTpl && (
                <BuilderDialog title={previewTpl.name} closeLabel={t("close")} onClose={() => setPreviewTpl(null)} wide>
                  <div className={styles.tplPreview} data-testid="template-preview">
                    {previewTpl.days.map((day, di) => {
                      const total = sumMacros(day.meals.map((m) => scaleFoodMacros(m, m.grams)));
                      return (
                        <section key={di} className={`${styles.panel} ${styles.tplPreviewDay}`}>
                          <div className={styles.mealDayHead}>
                            <span className={styles.mealDayName}>{day.name}</span>
                            <span className={styles.chip}>{total.kcal} kcal</span>
                          </div>
                          {day.meals.length === 0 ? (
                            <p className={styles.trEmptyDay}>{t("noMeals")}</p>
                          ) : (
                            MEAL_SLOT_ORDER.map((slot) => {
                              const entries = day.meals.filter((m) => m.meal_slot === slot);
                              if (entries.length === 0) return null;
                              return (
                                <div key={slot}>
                                  <p className={styles.mealSlot}>{tl(`mealSlot.${slot}`)}</p>
                                  <ol className={styles.mealList}>
                                    {entries.map((m) => {
                                      const mac = scaleFoodMacros(m, m.grams);
                                      return (
                                        <li key={m.entry_id} className={styles.mealRow}>
                                          <span>
                                            <span className={styles.mealName}>{m.food_name}</span>
                                            <span className={styles.mealMeta}>
                                              {portionLabel({ grams: m.grams, unit: m.portion_unit, qty: m.portion_qty, base: m.portion_base })} ·{" "}
                                              {mac.proteinG}g B · {mac.carbsG}g S · {mac.fatG}g T
                                            </span>
                                          </span>
                                          <span className={styles.mealKcal}>{mac.kcal} kcal</span>
                                        </li>
                                      );
                                    })}
                                  </ol>
                                </div>
                              );
                            })
                          )}
                        </section>
                      );
                    })}
                    <button
                      type="button"
                      className={`btn btn-primary ${styles.startBtn}`}
                      onClick={() => {
                        const tpl = previewTpl;
                        setPreviewTpl(null);
                        openBuilder(false, tpl);
                      }}
                    >
                      {t("useTemplate")}
                    </button>
                  </div>
                </BuilderDialog>
              )}
            </div>
          )
        ) : (
          <>
            {/* aktívny jedálniček (nadpis dní nižšie). Pri viacerých je celý riadok karta-výber
                (ikona, „JEDÁLNIČKY · počet“, názov so štítkom, šípka) — ťuk kamkoľvek otvorí okno
                s výberom Vlastné / Od trénera. Tlačidlo je šípka, jeho ::after pokryje celú kartu,
                aby nadpis ostal nadpisom (h3 v <button> nie je platné). */}
            {mealPlanId && plans.length > 1 ? (
              <div className={styles.mpSelect} data-tour="nutrition-active">
                <span className={styles.mpSelectIcon}>
                  <ListIcon />
                </span>
                <span className={styles.mpSelectText}>
                  <span className={styles.mpSelectLabel}>{t("plansLabel", { count: plans.length })}</span>
                  <span className={styles.mpSelectTitle}>
                    <h3 className={styles.mpSelectName}>{mealPlanName}</h3>
                    <span className={styles.trSrcChip} data-src={activeSource ?? "trainer"}>
                      {activeSource === "client" ? t("own") : t("fromTrainer")}
                    </span>
                  </span>
                </span>
                <button
                  ref={plansBtnRef}
                  type="button"
                  className={styles.mpSelectBtn}
                  onClick={() => setPlansOpen(true)}
                  aria-haspopup="dialog"
                  aria-label={t("plansButtonAria", { count: plans.length })}
                  data-tour="nutrition-switch"
                >
                  <ChevronIcon />
                </button>
              </div>
            ) : (
              mealPlanId && (
                <div className={styles.psRow} data-tour="nutrition-active">
                  <span className={styles.trSrcChip} data-src={activeSource ?? "trainer"}>
                    {activeSource === "client" ? t("own") : t("fromTrainer")}
                  </span>
                  <h3 className={`${styles.psName} ${styles.mpName}`}>{mealPlanName}</h3>
                </div>
              )
            )}

            {mealDays.length === 0 ? (
              <div className={styles.panel}>
                <div className={styles.sessionQuiet}>
                  <p>{mealPlanId ? t("noMeals") : t("noMealPlan")}</p>
                </div>
              </div>
            ) : (
              <div className={styles.stack}>
                {mealDays.map((day) => (
                  <div key={day.id} className={styles.panel}>
                    <div className={styles.mealDayHead}>
                      <span className={styles.mealDayName}>{day.name}</span>
                      <span className={styles.chip}>{day.totalKcal} kcal</span>
                    </div>
                    {day.groups.length === 0 ? (
                      <div className={styles.sessionQuiet}>
                        <p>{t("noMeals")}</p>
                      </div>
                    ) : (
                      day.groups.map((group) => (
                        <div key={group.slotLabel}>
                          <p className={styles.mealSlot}>{group.slotLabel}</p>
                          <ol className={styles.mealList}>
                            {group.entries.map((entry, i) => {
                              const body = (
                                <>
                                  <span>
                                    <span className={styles.mealName}>
                                      {entry.recipeId && <span className={rc.marker}>{tr("recipeMarker")}</span>}
                                      {entry.name}
                                    </span>
                                    <span className={styles.mealMeta}>
                                      {entry.recipeId && entry.recipeServings
                                        ? `${tr("servingsLabel", { count: entry.recipeServings })} (${entry.grams} g)`
                                        : portionLabel({ grams: entry.grams, unit: entry.portionUnit, qty: entry.portionQty, base: entry.portionBase })}{" "}
                                      · {entry.proteinG}g B · {entry.carbsG}g S · {entry.fatG}g T
                                    </span>
                                  </span>
                                  <span className={styles.mealKcal}>{entry.kcal} kcal</span>
                                </>
                              );
                              return (
                                <li key={i} className={styles.mealRow}>
                                  {entry.recipeId ? (
                                    <button type="button" className={rc.rowBtn} onClick={() => setOpenRecipe(entry)} aria-haspopup="dialog" aria-label={`${tc("open")}: ${entry.name}`}>
                                      {body}
                                    </button>
                                  ) : (
                                    body
                                  )}
                                </li>
                              );
                            })}
                          </ol>
                        </div>
                      ))
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* akcie pod jedálničkom — jeden panel rovnako veľkých tlačidiel s ikonami (mriežka:
                mobil 2 stĺpce, počítač v riadku). Od trénera: PDF + Uložiť ako šablónu (klient si
                zaň platí — kópia mu ostane aj po zmene / zmazaní trénerom); vlastný navyše Upraviť
                a Zmazať (s potvrdením na mieste mriežky). */}
            {mealPlanId && (isOwn || mealDays.length > 0) && (
              <div className={styles.mpActions} data-tour={isOwn ? "nutrition-own-actions" : "nutrition-plan-actions"}>
                {confirmDelete ? (
                  <div className={pa.confirm}>
                    <span className={pa.confirmText}>{t("deleteConfirm")}</span>
                    <span className={pa.confirmBtns}>
                      <button type="button" className={pa.confirmNo} onClick={() => setConfirmDelete(false)} disabled={pending}>
                        {t("no")}
                      </button>
                      <button type="button" className={pa.confirmYes} onClick={removePlan} disabled={pending}>
                        {t("delete")}
                      </button>
                    </span>
                  </div>
                ) : (
                  <div className={pa.grid}>
                    {isOwn && (
                      <button type="button" className={pa.action} onClick={() => openBuilder(true)}>
                        <ActionEditIcon />
                        {t("edit")}
                      </button>
                    )}
                    <button type="button" className={pa.action} onClick={saveTemplate} disabled={pending}>
                      <ActionTemplateIcon />
                      {t("saveTemplate")}
                    </button>
                    {mealDays.length > 0 && (
                      <a href={`/api/export/meal-plan/${mealPlanId}/pdf`} className={pa.action} data-tour="nutrition-pdf">
                        <ActionDownloadIcon />
                        {t("downloadPdf")}
                      </a>
                    )}
                    {isOwn && (
                      <button type="button" className={`${pa.action} ${pa.danger}`} onClick={() => setConfirmDelete(true)}>
                        <ActionTrashIcon />
                        {t("delete")}
                      </button>
                    )}
                  </div>
                )}
                {note && (
                  <p className={`${styles.trTplNote} ${note.error ? styles.trTplNoteError : ""}`} role="status">
                    {note.text}
                  </p>
                )}
              </div>
            )}
          </>
        )}
      </section>

      {plansOpen && mealPlanId && (
        <MealPlansSheet
          plans={plans}
          activeId={mealPlanId}
          activeSource={activeSource ?? "trainer"}
          onClose={() => {
            setPlansOpen(false);
            plansBtnRef.current?.focus();
          }}
        />
      )}
    </>
  );
}

/**
 * Okno „Jedálničky“ — všetky zverejnené jedálničky klienta, prepínačom Vlastné / Od trénera
 * (ako „Opakovania / Čas“ v tréningu, štýl .modeToggle). Otvorí sa na skupine aktívneho;
 * ťuk na jedálniček ho nastaví ako aktívny (RPC 0067) a okno sa zavrie. Vzhľad okna ako
 * výber plánu na karte Dnes (PlanSwitchSheet, ps*).
 */
function MealPlansSheet({
  plans,
  activeId,
  activeSource,
  onClose,
}: {
  plans: PortalMealPlanOption[];
  activeId: string;
  activeSource: PlanSource;
  onClose: () => void;
}) {
  const t = useTranslations("portal.nutrition");
  const [tab, setTab] = useState<PlanSource>(activeSource);
  const [pending, startTransition] = useTransition();
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const activeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  // Escape zavrie, stránka pod oknom sa neposúva, fokus na aktívny jedálniček.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    activeRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  const counts = { client: plans.filter((p) => p.source === "client").length, trainer: plans.filter((p) => p.source === "trainer").length };
  const shown = plans.filter((p) => p.source === tab);

  const pick = (planId: string) => {
    if (planId === activeId) {
      onClose();
      return;
    }
    setError(null);
    setPickedId(planId);
    startTransition(async () => {
      const res = await chooseActiveMealPlanAction(planId);
      if (res.error) {
        setError(res.error);
        setPickedId(null);
        return;
      }
      onClose();
    });
  };

  const sheet = (
    <div className={styles.psLayer}>
      <button type="button" className={styles.psScrim} aria-label={t("close")} tabIndex={-1} onClick={onClose} />
      <div className={styles.psSheet} role="dialog" aria-modal="true" aria-labelledby="meal-plans-title">
        <div className={styles.psHead}>
          <h2 id="meal-plans-title" className={styles.psTitle}>
            {t("sheetTitle")}
          </h2>
          <button type="button" className={styles.psClose} onClick={onClose} aria-label={t("close")}>
            <CloseIcon />
          </button>
        </div>
        <p className={styles.psHint}>{t("sheetHint")}</p>

        <div className={`${styles.modeToggle} ${styles.mpTabs}`} role="radiogroup" aria-label={t("tabsAria")}>
          {(["client", "trainer"] as const).map((src) => (
            <button
              key={src}
              type="button"
              role="radio"
              aria-checked={tab === src}
              className={tab === src ? styles.modeOn : undefined}
              onClick={() => setTab(src)}
            >
              {src === "client" ? t("tabOwn") : t("tabTrainer")}{" "}
              <span className={styles.mpTabCount}>{counts[src]}</span>
            </button>
          ))}
        </div>

        {shown.length === 0 ? (
          <p className={styles.mpEmpty}>{tab === "client" ? t("emptyOwn") : t("emptyTrainer")}</p>
        ) : (
          <ul className={styles.psList}>
            {shown.map((plan) => {
              const active = plan.id === activeId;
              return (
                <li key={plan.id}>
                  <button
                    ref={active ? activeRef : undefined}
                    type="button"
                    className={`${styles.psItem} ${active ? styles.psItemOn : ""}`}
                    onClick={() => pick(plan.id)}
                    disabled={pending}
                    aria-current={active ? "true" : undefined}
                  >
                    <span className={styles.psItemText}>
                      <span className={styles.psItemName}>{plan.name}</span>
                      <span className={styles.psItemMeta}>
                        <span className={styles.chip}>{t("days", { count: plan.dayCount })}</span>
                      </span>
                    </span>
                    <span className={active ? styles.mpActive : styles.mpSwitch}>
                      {active ? (
                        <>
                          <CheckIcon /> {t("activeBadge")}
                        </>
                      ) : pending && pickedId === plan.id ? (
                        t("switching")
                      ) : (
                        t("switchTo")
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {error && (
          <p className={styles.psError} role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );

  return createPortal(sheet, document.querySelector("[data-v6-root]") ?? document.body);
}
