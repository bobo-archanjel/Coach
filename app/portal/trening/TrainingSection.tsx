"use client";

import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import type { ExerciseOption, PlanSource, PortalPlan, PortalTemplate, PortalTrainingData } from "@/lib/portal/types";
import {
  chooseActivePlanAction,
  deleteClientPlanAction,
  deleteOwnTemplateAction,
  getExerciseLibraryAction,
  getPlanReviewAction,
  saveOwnTemplateAction,
  setActivePlanAction,
} from "./actions";
import { ExercisePreviewList } from "../ExercisePreviewList";
import { BuilderDialog } from "@/app/components/BuilderDialog";
import { PlanBand } from "@/app/components/PlanBand";
import { PlanProgress } from "@/app/components/PlanProgress";
import { CompletedWithComments } from "../PortalComments";
import { PlansTabsGroup } from "../PlansTabs";
import { clearBuilderDraft, loadBuilderDraft, type PlanBuilderDraft } from "./builderDraft";
import { clearWorkoutStarted, markWorkoutStarted } from "../workoutSession";
import { LoggedWorkoutEditor } from "../LoggedWorkoutEditor";
import { formatCompletedDate, formatEditDeadline, isStillEditable } from "@/lib/workouts/completed";
import { ProgressionDialog } from "./PlanReviewView";
import { progressedTemplate } from "./ClientPlanBuilder";
import { ActionRepeatProgressIcon, ActionActivateIcon, ActionEditIcon, ActionPreviewIcon, ActionTemplateIcon, ActionTrashIcon, ActionUseIcon } from "@/app/components/ActionIcons";
import pa from "@/app/components/planActions.module.css";
import styles from "../portal.module.css";

/** ?tvorba=1 = otvorený builder vlastného tréningu (záznam v histórii — späť ho zavrie). */
const BUILDER_PARAM = "tvorba";

function urlWithBuilder(open: boolean): string {
  const url = new URL(window.location.href);
  if (open) url.searchParams.set(BUILDER_PARAM, "1");
  else url.searchParams.delete(BUILDER_PARAM);
  return `${url.pathname}${url.search}${url.hash}`;
}

// Builder (432 riadkov aj s pickrom cvikov) potrebuje len klient, ktorý si
// naozaj stavia vlastný tréning — väčšina návštev /portal/trening len prezerá
// existujúce plány. Vlastný chunk, stiahne sa až pri "Vlastný tréning"/"Upraviť".
const ClientPlanBuilder = dynamic(() => import("./ClientPlanBuilder").then((m) => m.ClientPlanBuilder), {
  loading: () => <BuilderLoading />,
});

function BuilderLoading() {
  const tr = useTranslations("training");
  return <p className={styles.trEmptyDay}>{tr("loading")}</p>;
}

/* Zoznam tréningových plánov klienta + vstup do buildera vlastného tréningu.
   Ťuk na plán rozbalí zoznam jeho dní; ťuk na deň ukáže jeho cviky a akčné
   tlačidlo — nastaví plán (a tento deň) ako aktívny, ktorý potom karta Dnes
   berie ako "dnešný tréning" presne ako plán od trénera. Ak je deň už DNES
   odcvičený (badge "Hotovo"), plán je jednorazový — namiesto "Začať tréning"
   je nefarebné "Upraviť hodnoty" (24 h po ukončení, 0049) priamo tu v paneli,
   po uplynutí okna už len informácia, že záznam je uzavretý. */

type TrainingTab = PlanSource | "templates";

const PlusIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
  </svg>
);

const DayCheckIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="m5 12.5 4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const ChevronIcon = ({ className }: { className?: string }) => (
  <svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const PencilIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M4 20l1-4.2L15.6 5.2a1.5 1.5 0 0 1 2.1 0l1.1 1.1a1.5 1.5 0 0 1 0 2.1L8.2 19l-4.2 1Z"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export function TrainingSection({ data }: { data: PortalTrainingData }) {
  const tr = useTranslations("training");
  const tb = useTranslations("clientBuilder");
  const locale = useLocale();
  const { plans, templates } = data;

  const [mode, setMode] = useState<"list" | "build">("list");
  const [editing, setEditing] = useState<PortalPlan | null>(null);
  // "Použiť" pri šablóne — builder nového tréningu predvyplnený jej obsahom.
  const [fromTemplate, setFromTemplate] = useState<PortalTemplate | null>(null);
  // Rozpracovaný vlastný tréning v prehliadači (builderDraft.ts) — karta „Pokračovať“ v zozname;
  // `resumeDraft` = koncept, s ktorým sa builder práve otvoril.
  const [savedDraft, setSavedDraft] = useState<PlanBuilderDraft | null>(null);
  const [resumeDraft, setResumeDraft] = useState<PlanBuilderDraft | null>(null);
  useEffect(() => {
    setSavedDraft(loadBuilderDraft(data.draftOwner));
  }, [data.draftOwner]);
  // Výsledok "Uložiť ako šablónu" pri konkrétnom tréningu (potvrdenie alebo chyba).
  const [templateNote, setTemplateNote] = useState<{ planId: string; text: string; error: boolean } | null>(null);
  const [confirmTplDelete, setConfirmTplDelete] = useState<string | null>(null);
  // „Náhľad“ šablóny — okno s jej dňami a cvikmi (bez úprav)
  const [previewTpl, setPreviewTpl] = useState<PortalTemplate | null>(null);
  // ?plan=<id> (odkaz z upozornenia „Nový tréningový plán“) rozbalí presne ten plán,
  // inak aktívny plán (karta Dnes)
  const searchParams = useSearchParams();
  const linkedPlanId = searchParams.get("plan");
  const linkedPlan = linkedPlanId && plans.some((p) => p.id === linkedPlanId) ? linkedPlanId : null;
  // Od trénera · Vlastné · Šablóny — jeden prepínač v hlavičke sekcie. „Od trénera“ sa skryje
  // klientovi bez trénera (ak mu tréner plán už nejaký dal, ostáva).
  const counts = {
    trainer: plans.filter((p) => p.source === "trainer").length,
    client: plans.filter((p) => p.source === "client").length,
  };
  const showTrainerTab = data.hasTrainer !== false || counts.trainer > 0;
  // Predvolená voľba: skupina odkazovaného plánu, inak aktívneho plánu, inak tá, kde plány sú
  const [tab, setTab] = useState<TrainingTab>(() => {
    const linked = linkedPlan ? plans.find((p) => p.id === linkedPlan) : null;
    const active = plans.find((p) => p.isActive);
    const src = linked?.source ?? active?.source ?? (counts.trainer > 0 || counts.client === 0 ? "trainer" : "client");
    return src === "trainer" && !showTrainerTab ? "client" : src;
  });
  // ?day=<id> (odkaz z upozornenia „Tréner okomentoval tréning“) otvorí rovno odcvičený deň
  const linkedDayId = searchParams.get("day");
  // Všetky plány sú rozbalené (dni + akcie hneď viditeľné). Vybraný deň — samostatný krok
  // pred zobrazením cvikov a tlačidla „Začať tréning“ — sa otvorí v karte svojho plánu.
  const [selected, setSelected] = useState<{ planId: string; dayId: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  // Odcvičený deň otvorený v editore "Upraviť hodnoty" (id záznamu workout_logs).
  const [editingLogId, setEditingLogId] = useState<string | null>(null);
  // builder otvorený ako náhľad (vyhodnotenie) — bez úprav
  const [previewing, setPreviewing] = useState(false);
  // Odcvičený deň: posledný tréning (plán vs. skutočnosť) alebo plán dňa — prepínač.
  const [dayView, setDayView] = useState<"done" | "plan">("done");
  const [error, setError] = useState<string | null>(null);
  // Potvrdenie po „Nastaviť ako aktívny“ (pri pláne, ktorý sa práve stal aktívnym).
  const [activeNote, setActiveNote] = useState<{ planId: string; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  // Knižnica cvikov (~900 riadkov, cca 300 kB) sa predtým ťahala pri KAŽDOM
  // načítaní /portal/trening, aj keď väčšina návštev builder vôbec neotvorí —
  // teraz až tu, na požiadanie, keď klient reálne klikne "Vlastný tréning"/"Upraviť".
  const [library, setLibrary] = useState<ExerciseOption[]>([]);
  const libraryRequest = useRef(false);

  const openBuilder = (
    plan: PortalPlan | null,
    template: PortalTemplate | null = null,
    resume: PlanBuilderDraft | null = null,
    preview = false,
  ) => {
    setEditing(plan);
    setPreviewing(preview);
    setFromTemplate(template);
    setResumeDraft(resume);
    setError(null);
    setMode("build");
    // Záznam v histórii (bez načítania stránky): späť v prehliadači, potiahnutie na mobile
    // (SwipeBack), šípka aj „Tréning“ v menu builder zavrú.
    if (!new URLSearchParams(window.location.search).has(BUILDER_PARAM)) {
      window.history.pushState(null, "", urlWithBuilder(true));
    }
    // Znova sa nepýta, ak už raz v tejto relácii prišla (zatvorenie a opätovné
    // otvorenie buildera v rámci tej istej návštevy /portal/trening).
    // Najviac jedna požiadavka naraz a mimo transition: druhá akcia počas prvej (rýchle
    // otvoriť – späť – otvoriť) zablokovala router a ďalší klik v menu sa nikdy nedokončil.
    if (library.length === 0 && !preview && !libraryRequest.current) {
      libraryRequest.current = true;
      getExerciseLibraryAction()
        .then(setLibrary, () => {})
        .finally(() => {
          libraryRequest.current = false;
        });
    }
  };
  const closeBuilder = useCallback(() => {
    setMode("list");
    setEditing(null);
    setPreviewing(false);
    setFromTemplate(null);
    setResumeDraft(null);
    // odchod bez uloženia → koncept ostal v prehliadači, karta „Pokračovať“ ho ponúkne
    setSavedDraft(loadBuilderDraft(data.draftOwner));
  }, [data.draftOwner]);
  const continueDraft = () => {
    if (!savedDraft) return;
    const plan = savedDraft.planId ? (plans.find((p) => p.id === savedDraft.planId) ?? null) : null;
    // upravovaný tréning medzitým zmizol (zmazaný) — koncept nemá k čomu patriť
    if (savedDraft.planId && !plan) {
      clearBuilderDraft(data.draftOwner);
      setSavedDraft(null);
      return;
    }
    openBuilder(plan, null, savedDraft);
  };
  const discardDraft = () => {
    clearBuilderDraft(data.draftOwner);
    setSavedDraft(null);
  };
  /** Odchod z buildera (potiahnutie späť, uloženie): krok späť v histórii — ?tvorba zmizne
      a efekt nižšie builder zavrie; bez záznamu (napr. po obnovení stránky) rovno zavrie. */
  const leaveBuilder = () => {
    if (new URLSearchParams(window.location.search).has(BUILDER_PARAM)) window.history.back();
    else closeBuilder();
  };
  // ?tvorba zmizlo (späť v prehliadači / potiahnutie / „Tréning“ v menu) → zatvoriť builder.
  const hasBuilderParam = searchParams.has(BUILDER_PARAM);
  const hadBuilderParam = useRef(hasBuilderParam);
  useEffect(() => {
    if (hadBuilderParam.current && !hasBuilderParam) closeBuilder();
    hadBuilderParam.current = hasBuilderParam;
  }, [hasBuilderParam, closeBuilder]);
  // ?tvorba po obnovení stránky (builder je zatvorený) — z adresy preč, nech späť nevedie nikam.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has(BUILDER_PARAM)) {
      window.history.replaceState(null, "", urlWithBuilder(false));
    }
  }, []);
  // Uloženie aj zmazanie revalidujú /portal — čerstvý zoznam prichádza v odpovedi
  // akcie; router.refresh() navyše by celú stránku vykreslil zo servera druhýkrát.
  const onSaved = () => {
    // nový vlastný plán — rovno ho ukázať v skupine Vlastné
    if (!editing) setTab("client");
    leaveBuilder();
  };

  useEffect(() => {
    if (!linkedPlan) return;
    const linkedSource = plans.find((p) => p.id === linkedPlan)?.source;
    if (linkedSource) setTab(linkedSource);
    const linkedDay = linkedDayId ? plans.find((p) => p.id === linkedPlan)?.days.find((d) => d.id === linkedDayId) : null;
    setSelected(linkedDay && linkedDayId ? { planId: linkedPlan, dayId: linkedDayId } : null);
    setMode("list");
    if (linkedDay) return;
    // po vykreslení zoznamu — posun na plán (pod hlavičkou)
    const t = window.setTimeout(() => {
      document.getElementById(`plan-${linkedPlan}`)?.scrollIntoView({ block: "start", behavior: "smooth" });
    }, 60);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- len pri zmene odkazu, nie pri každom obnovení dát plánov
  }, [linkedPlan, linkedDayId]);

  const selectDay = (planId: string, dayId: string) => {
    setError(null);
    setActiveNote(null);
    setEditingLogId(null);
    setDayView("done");
    setSelected({ planId, dayId });
  };

  const backToDays = () => {
    setError(null);
    setEditingLogId(null);
    setSelected(null);
  };

  // „Nastaviť ako aktívny“ — len prepne plán na karte Dnes, tréning nespustí (0056).
  const makeActive = (plan: PortalPlan) => {
    setError(null);
    setActiveNote(null);
    startTransition(async () => {
      const res = await chooseActivePlanAction(plan.id);
      if (res.error) setError(res.error);
      else setActiveNote({ planId: plan.id, text: `Na karte Dnes je teraz „${plan.name}“.` });
    });
  };

  const removePlan = (planId: string) => {
    setError(null);
    startTransition(async () => {
      const res = await deleteClientPlanAction(planId);
      if (res.error) setError(res.error);
      else {
        setConfirmDelete(null);
      }
    });
  };

  // „Zopakovať s progresiou“ na karte hotového plánu — review sa načíta až po kliknutí
  // (DEV náhľad: z data.previewReview), potom okno s voľbou % a builder nového plánu
  const [repeatFor, setRepeatFor] = useState<{ plan: PortalPlan; ready: Record<string, number> } | null>(null);
  const [repeatLoading, setRepeatLoading] = useState<string | null>(null);
  const [repeatError, setRepeatError] = useState<{ planId: string; text: string } | null>(null);
  const startRepeat = async (plan: PortalPlan) => {
    setRepeatError(null);
    const preview = data.previewReview?.[plan.id];
    if (preview) return setRepeatFor({ plan, ready: preview.ready });
    if (data.previewReview) return setRepeatFor({ plan, ready: {} });
    setRepeatLoading(plan.id);
    const res = await getPlanReviewAction(plan.id).catch(() => ({ error: tb("reviewError") }));
    setRepeatLoading(null);
    if ("error" in res) setRepeatError({ planId: plan.id, text: res.error });
    else setRepeatFor({ plan, ready: res.review.ready });
  };

  // poistka proti dvojkliku: `pending` sa prepne až po vykreslení, dva rýchle kliky by uložili 2 šablóny
  const tplSaving = useRef(false);
  const saveTemplate = (planId: string) => {
    if (tplSaving.current) return;
    tplSaving.current = true;
    setError(null);
    setTemplateNote(null);
    startTransition(async () => {
      const res = await saveOwnTemplateAction(planId).finally(() => {
        tplSaving.current = false;
      });
      setTemplateNote({
        planId,
        text: res.error ?? tr("templateSaved"),
        error: Boolean(res.error),
      });
    });
  };

  const removeTemplate = (templateId: string) => {
    setError(null);
    startTransition(async () => {
      const res = await deleteOwnTemplateAction(templateId);
      if (res.error) setError(res.error);
      else setConfirmTplDelete(null);
    });
  };

  // "Začať tréning" — nastaví plán aj presne tento deň ako aktívny (0022: bez
  // dayId by karta Dnes aj tak dopočítala "ďalší deň v rotácii" sama, čo sa
  // nemusí zhodovať s dňom, ktorý si tu klient vybral a odcvičil) a prejde na
  // kartu Dnes, kde beží ten istý flow ako pri pláne od trénera (formulár sérií
  // + plávajúce stopky, logovanie cez finishWorkoutAction).
  // Tréning sa tu aj rovno ZAČNE (príznak "tréning začatý", workoutSession.ts) —
  // predtým karta Dnes ukázala znova "Začať tréning" a klient musel ťukať 2×.
  // Príznak sa nastaví PRED requestom, nech ho karta Dnes pozná hneď pri prvom
  // vykreslení (žiadny záblesk "Začať tréning"); akcia potom sama presmeruje
  // (redirect → jeden round-trip). Pri chybe sa príznak vráti späť.
  const startPlan = (plan: PortalPlan, dayId: string) => {
    setError(null);
    markWorkoutStarted(dayId);
    startTransition(async () => {
      const res = await setActivePlanAction(plan.id, dayId);
      // Úspech → redirect vnútri akcie, sem sa vrátime len pri chybe.
      if (res?.error) {
        clearWorkoutStarted();
        setError(res.error);
      }
    });
  };

  // hlavička stránky (predtým v page.tsx) — len pri zozname plánov; v builderi (tvorba, úprava)
  // ani v náhľade hotového plánu nie je, klient vie, že je v Tréningu
  const pageHeader = (
    <header>
      <h1 className={styles.pageTitle}>{tr("pageTitle")}</h1>
      <p className={styles.pageSub}>{tr("pageSub")}</p>
    </header>
  );

  const shownPlans = plans.filter((p) => p.source === tab);

  if (mode === "build") {
    // náhľad = vyhodnotenie (aj rozpracovaného plánu — rátajú sa odcvičené tréningy), nič sa nemení
    const viewOnly = previewing && editing !== null;
    const editingDone = Boolean(editing && editing.days.length > 0 && editing.days.every((d) => d.done));
    return (
      <ClientPlanBuilder
        // „Zopakovať s progresiou“ prepne z náhľadu na nový plán — builder začne odznova
        key={editing?.id ?? fromTemplate?.id ?? "new"}
        library={library}
        initial={editing}
        template={fromTemplate}
        onCancel={leaveBuilder}
        onSaved={onSaved}
        draftOwner={data.draftOwner}
        resume={resumeDraft}
        readOnly={viewOnly}
        reviewPreview={viewOnly && editing ? (data.previewReview?.[editing.id] ?? null) : null}
        // plán od trénera sa neopakuje — nový plán klientovi zostaví tréner (u neho „Zopakovať s progresiou“);
        // rozpracovaný plán sa tiež neopakuje (ešte nie je čo stupňovať)
        onRepeat={editing?.source === "client" && editingDone ? (template) => openBuilder(null, template) : undefined}
      />
    );
  }

  return (
    <>
    {pageHeader}
    {repeatFor && (
      <ProgressionDialog
        days={repeatFor.plan.days}
        ready={repeatFor.ready}
        voice="client"
        onCreate={(pct) => {
          const { plan, ready } = repeatFor;
          setRepeatFor(null);
          openBuilder(null, progressedTemplate(plan, ready, pct, tb("repeatName", { name: plan.name })));
        }}
        onClose={() => setRepeatFor(null)}
      />
    )}
    <section aria-label={tr("plans")} className={styles.trWrap}>
      <div className={`${styles.trHead} ${styles.trHeadTabs}`}>
        <PlansTabsGroup
          value={tab}
          onChange={(next) => {
            setTab(next);
            setConfirmTplDelete(null);
          }}
          tabs={[
            ...(showTrainerTab ? [{ id: "trainer" as const, label: tr("tabTrainer"), count: counts.trainer }] : []),
            { id: "client" as const, label: tr("tabOwn"), count: counts.client },
            { id: "templates" as const, label: tr("tabTemplates"), count: templates.length, tour: "training-templates" },
          ]}
          ariaLabel={tr("tabsAria")}
        />
        <button
          type="button"
          className={plans.length > 0 ? styles.trBuildBtnGhost : styles.trBuildBtn}
          onClick={() => openBuilder(null)}
          data-tour="training-own"
        >
          <PlusIcon /> {tr("ownWorkout")}
        </button>
      </div>

      {error && (
        <p className={styles.trError} role="alert">
          {error}
        </p>
      )}

      {/* rozpracovaný vlastný tréning (odchod z buildera bez uloženia — iný tab, refresh) */}
      {savedDraft && (
        <div className={styles.trDraft} role="status" data-testid="builder-draft">
          <p className={styles.trDraftText}>
            <span className={styles.trDraftLabel}>{savedDraft.planId ? tr("draftEditTitle") : tr("draftTitle")}</span>
            <span className={styles.trDraftName}>{savedDraft.name.trim() || tr("draftUnnamed")}</span>
          </p>
          <div className={pa.gridRow}>
            <button type="button" className={`${pa.action} ${pa.small} ${pa.primary}`} onClick={continueDraft}>
              <ActionEditIcon />
              {tr("draftContinue")}
            </button>
            <button type="button" className={`${pa.action} ${pa.small} ${pa.danger}`} onClick={discardDraft}>
              <ActionTrashIcon />
              {tr("draftDiscard")}
            </button>
          </div>
        </div>
      )}

      {tab === "templates" ? (
        templates.length === 0 ? (
          <div className={styles.panel}>
            <p className={styles.trEmptyBody}>{tr("templatesEmpty")}</p>
          </div>
        ) : (
          <div>
            {/* karty šablón — rovnaký vzhľad ako karty plánov (hlavička, dni v krúžkoch, rad akcií) */}
            <ul id="moje-sablony" className={styles.trPlanList}>
              {templates.map((t) => {
                const exCount = t.days.reduce((n, d) => n + d.exercises.length, 0);
                return (
                  <li key={t.id} className={styles.trPlan} data-testid="template-card">
                    <PlanBand
                      name={t.name}
                      countLabel={tr("planTrainings", { count: t.days.length })}
                      activeLabel={null}
                      chips={[]}
                    />
                    <div className={styles.trPlanBody}>
                      <p className={styles.tplSummary}>{tr("tplExercisesTotal", { count: exCount })}</p>
                      {t.days.length > 0 && (
                        <ul className={styles.trDayList} data-scroll={t.days.length > 3 || undefined}>
                          {t.days.map((d, i) => (
                            <li key={i} className={styles.tplDayRow}>
                              <span className={styles.trDayMark} aria-hidden="true">
                                {i + 1}
                              </span>
                              <span className={styles.trDayBtnName}>{d.name}</span>
                              <span className={styles.trDayCount}>{tr("exercises", { count: d.exercises.length })}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      {/* Nový tréning predvyplnený šablónou — uloží sa ako nový, šablóna ostane. */}
                      <div className={styles.trPlanFoot}>
                        {confirmTplDelete === t.id ? (
                          <div className={pa.confirm}>
                            <span className={pa.confirmText}>{tr("deleteTemplate")}</span>
                            <span className={pa.confirmBtns}>
                              <button type="button" className={pa.confirmNo} onClick={() => setConfirmTplDelete(null)} disabled={pending}>
                                {tr("no")}
                              </button>
                              <button type="button" className={pa.confirmYes} onClick={() => removeTemplate(t.id)} disabled={pending}>
                                {tr("delete")}
                              </button>
                            </span>
                          </div>
                        ) : (
                          <div className={pa.row}>
                            <button type="button" className={pa.action} onClick={() => setPreviewTpl(t)}>
                              <ActionPreviewIcon />
                              {tr("tplPreview")}
                            </button>
                            <button type="button" className={`${pa.action} ${pa.primary}`} onClick={() => openBuilder(null, t)}>
                              <ActionUseIcon />
                              {tr("use")}
                            </button>
                            <button type="button" className={`${pa.action} ${pa.danger}`} onClick={() => setConfirmTplDelete(t.id)}>
                              <ActionTrashIcon />
                              {tr("delete")}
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
              <BuilderDialog title={previewTpl.name} closeLabel={tr("close")} onClose={() => setPreviewTpl(null)} wide>
                <div className={styles.tplPreview} data-testid="template-preview">
                  {previewTpl.days.map((d, i) => (
                    <section key={i} className={styles.tplPreviewDay}>
                      <p className={styles.tplPreviewDayName}>
                        {d.name}
                        <span className={styles.chip}>{tr("exercises", { count: d.exercises.length })}</span>
                      </p>
                      {d.exercises.length > 0 ? (
                        <ExercisePreviewList exercises={d.exercises} />
                      ) : (
                        <p className={styles.trEmptyDay}>{tr("tplDayEmpty")}</p>
                      )}
                    </section>
                  ))}
                  <button
                    type="button"
                    className={`btn btn-primary ${styles.startBtn}`}
                    onClick={() => {
                      const tpl = previewTpl;
                      setPreviewTpl(null);
                      openBuilder(null, tpl);
                    }}
                  >
                    {tr("useTemplate")}
                  </button>
                </div>
              </BuilderDialog>
            )}
          </div>
        )
      ) : shownPlans.length === 0 ? (
        <div className={styles.panel} data-tour="training-plans" data-testid="plans-empty">
          {tab === "trainer" ? (
            <>
              <p className={styles.trEmptyLead}>{tr("emptyTrainerLead")}</p>
              <p className={styles.trEmptyBody}>{tr("emptyTrainerText")}</p>
            </>
          ) : (
            <>
              <p className={styles.trEmptyLead}>{tr("emptyOwnLead")}</p>
              <p className={styles.trEmptyBody}>{tr("emptyText")}</p>
              <button type="button" className={styles.trBuildBtn} onClick={() => openBuilder(null)}>
                <PlusIcon /> {tr("ownWorkout")}
              </button>
            </>
          )}
        </div>
      ) : (
        <ul className={styles.trPlanList} data-tour="training-plans">
          {shownPlans.map((plan) => {
            const selectedDay =
              selected?.planId === plan.id ? (plan.days.find((d) => d.id === selected.dayId) ?? null) : null;
            // celý plán odcvičený — „Hotovo“, aktívnym sa už nastaviť nedá (callSetActivePlan to odmietne)
            const planDone = plan.days.length > 0 && plan.days.every((d) => d.done);
            const doneCount = plan.days.filter((d) => d.done).length;
            const nextDayId = plan.isActive ? (plan.days.find((d) => !d.done)?.id ?? null) : null;
            return (
              <li
                key={plan.id}
                id={`plan-${plan.id}`}
                className={`${styles.trPlan} ${plan.isActive ? styles.trPlanActive : ""}`}
              >
                {/* oranžový pás s názvom — plán je vždy rozbalený, pás je nadpis (nie tlačidlo) */}
                <PlanBand
                  name={plan.name}
                  countLabel={tr("planTrainings", { count: plan.days.length })}
                  activeLabel={plan.isActive ? tr("active") : null}
                  chips={[
                    ...(planDone ? [{ kind: "done" as const, label: tr("done") }] : []),
                    plan.source === "trainer"
                      ? { kind: "trainer" as const, label: tr("fromTrainer") }
                      : { kind: "client" as const, label: tr("own") },
                  ]}
                />

                <div className={styles.trPlanBody}>
                  {/* postup plánu — koľko tréningov je odcvičených (celý = zelený) */}
                  {!selectedDay && plan.days.length > 0 && (
                    <div className={styles.trProgress}>
                      <PlanProgress
                        done={doneCount}
                        total={plan.days.length}
                        label={tr("progressDone", { done: doneCount, total: plan.days.length })}
                      />
                    </div>
                  )}
                  {!selectedDay && plan.isActive && activeNote?.planId === plan.id && (
                    <p className={styles.trActiveNote} role="status">
                      {activeNote.text}
                    </p>
                  )}
                  {plan.days.length === 0 ? (
                    <p className={styles.trEmptyDay}>{tr("noDays")}</p>
                  ) : selectedDay ? (
                    <>
                      <button type="button" className={styles.trDayBack} onClick={backToDays}>
                        <ChevronIcon className={styles.trDayBackIcon} /> {tr("allDays")}
                      </button>
                      <div className={styles.trDay}>
                        <p className={styles.panelLabel}>
                          {selectedDay.name}
                          {selectedDay.done && <span className={styles.trDoneBadge}>{tr("done")}</span>}
                        </p>
                        {selectedDay.lastLog &&
                        editingLogId === selectedDay.lastLog.id &&
                        isStillEditable(selectedDay.lastLog.editableUntil) ? (
                          <LoggedWorkoutEditor
                            logId={selectedDay.lastLog.id}
                            exercises={selectedDay.exercises}
                            logged={selectedDay.lastLog.entries}
                            rpe={selectedDay.lastLog.rpe}
                            note={selectedDay.lastLog.note}
                            editableUntil={selectedDay.lastLog.editableUntil!}
                            onClose={() => setEditingLogId(null)}
                          />
                        ) : selectedDay.lastLog ? (
                          <>
                              <div
                                className={`${styles.modeToggle} ${styles.mpTabs}`}
                                role="radiogroup"
                                aria-label={tr("dayViewAria")}
                              >
                                {(["done", "plan"] as const).map((v) => (
                                  <button
                                    key={v}
                                    type="button"
                                    role="radio"
                                    aria-checked={dayView === v}
                                    className={dayView === v ? styles.modeOn : undefined}
                                    onClick={() => setDayView(v)}
                                  >
                                    {v === "done" ? tr("dayViewDone") : tr("dayViewPlan")}
                                  </button>
                                ))}
                              </div>
                              {dayView === "plan" ? (
                                selectedDay.exercises.length > 0 ? (
                                  <ExercisePreviewList exercises={selectedDay.exercises} />
                                ) : (
                                  <p className={styles.trEmptyDay}>{tr("noExercises")}</p>
                                )
                              ) : selectedDay.lastLog.compare.exercises.length > 0 ? (
                                <CompletedWithComments
                                  logId={selectedDay.lastLog.id}
                                  compare={selectedDay.lastLog.compare}
                                  flat
                                />
                              ) : (
                                <p className={styles.trEmptyDay}>{tr("doneNoValues")}</p>
                              )}
                          </>
                        ) : selectedDay.exercises.length > 0 ? (
                          <ExercisePreviewList exercises={selectedDay.exercises} />
                        ) : (
                          <p className={styles.trEmptyDay}>{tr("noExercises")}</p>
                        )}
                      </div>

                      {!selectedDay.done ? (
                        <div className={styles.trPlanActions}>
                          <button
                            type="button"
                            className={styles.trStartBtn}
                            onClick={() => startPlan(plan, selectedDay.id)}
                            disabled={pending}
                          >
                            {tr("start")}
                          </button>
                        </div>
                      ) : editingLogId === null &&
                        selectedDay.lastLog &&
                        isStillEditable(selectedDay.lastLog.editableUntil) ? (
                        <div className={styles.trPlanActions}>
                          <button
                            type="button"
                            className={styles.editValuesBtn}
                            onClick={() => setEditingLogId(selectedDay.lastLog!.id)}
                          >
                            <PencilIcon /> {tr("editValues")}
                          </button>
                          <p className={styles.lockNote}>
                            {tr("editUntil", { deadline: formatEditDeadline(selectedDay.lastLog.editableUntil!, undefined, locale) })}
                          </p>
                        </div>
                      ) : editingLogId === null ? (
                        <p className={styles.lockNote}>
                          {tr("doneLocked", {
                            date: selectedDay.lastLog?.completedAt
                              ? ` ${formatCompletedDate(selectedDay.lastLog.completedAt, locale)}`
                              : "",
                          })}
                        </p>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <ul className={styles.trDayList} data-scroll={plan.days.length > 3 || undefined}>
                        {plan.days.map((day, i) => {
                          // aktívny plán: najbližší neodcvičený tréning „Na rade“
                          const next = day.id === nextDayId;
                          return (
                            <li key={day.id}>
                              <button
                                type="button"
                                className={styles.trDayBtn}
                                data-state={day.done ? "done" : next ? "next" : "todo"}
                                onClick={() => selectDay(plan.id, day.id)}
                              >
                                {/* poradie dňa v krúžku, odcvičený = zelená fajka */}
                                <span className={styles.trDayMark} aria-hidden="true">
                                  {day.done ? <DayCheckIcon /> : i + 1}
                                </span>
                                <span className={styles.trDayBtnName}>
                                  {day.name}
                                  {next && <span className={styles.trNextTag}>{tr("nextUp")}</span>}
                                </span>
                                <span className={styles.trDayBtnMeta}>
                                  {day.done && <span className={styles.srOnly}>{tr("done")}</span>}
                                  <span className={styles.trDayCount}>{tr("exercises", { count: day.exercises.length })}</span>
                                  <ChevronIcon className={styles.trDayBtnChevron} />
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>

                      {/* akcie pod plánom — rovnaký panel ako pod jedálničkom (mriežka tlačidiel
                          s ikonami): vlastný tréning Upraviť / Uložiť ako šablónu / Zmazať, od
                          trénera len Uložiť ako šablónu (klient si zaň platí — kópia mu ostane aj
                          po zmene / zmazaní trénerom) */}
                      <div className={styles.trPlanFoot}>
                        {plan.source === "client" && confirmDelete === plan.id ? (
                          <div className={pa.confirm}>
                            <span className={pa.confirmText}>{tr("deleteWorkout")}</span>
                            <span className={pa.confirmBtns}>
                              <button
                                type="button"
                                className={pa.confirmNo}
                                onClick={() => setConfirmDelete(null)}
                                disabled={pending}
                              >
                                {tr("no")}
                              </button>
                              <button
                                type="button"
                                className={pa.confirmYes}
                                onClick={() => removePlan(plan.id)}
                                disabled={pending}
                              >
                                {tr("delete")}
                              </button>
                            </span>
                          </div>
                        ) : (
                          <>
                          {/* hore tenký rad: vľavo „Nastaviť ako aktívny“ (len neaktívny, nedokončený plán s dňami),
                              vpravo „Uložiť ako šablónu“; dole dlaždice Report · Upraviť plán · Zmazať */}
                          {planDone && plan.source === "client" && (
                            <button
                              type="button"
                              className={`${pa.action} ${pa.wide} ${pa.primary} ${pa.fullRow}`}
                              onClick={() => startRepeat(plan)}
                              disabled={repeatLoading === plan.id}
                              aria-busy={repeatLoading === plan.id || undefined}
                              data-testid="plan-repeat"
                            >
                              <ActionRepeatProgressIcon />
                              {tb("repeat")}
                            </button>
                          )}
                          {repeatError?.planId === plan.id && (
                            <p className={`${styles.trTplNote} ${styles.trTplNoteError}`} role="alert">
                              {repeatError.text}
                            </p>
                          )}
                          <div className={pa.rowThin}>
                            {!plan.isActive && !planDone && plan.days.length > 0 && (
                              <button
                                type="button"
                                className={`${pa.action} ${pa.wide}`}
                                onClick={() => makeActive(plan)}
                                disabled={pending}
                                title={tr("showsOnToday")}
                              >
                                <ActionActivateIcon />
                                {tr("setActive")}
                              </button>
                            )}
                            <button
                              type="button"
                              className={`${pa.action} ${pa.wide}`}
                              onClick={() => saveTemplate(plan.id)}
                              disabled={pending}
                            >
                              <ActionTemplateIcon />
                              {tr("saveTemplate")}
                            </button>
                          </div>
                          {(plan.days.some((d) => d.done) || plan.source === "client") && (
                            <div className={pa.row}>
                              {/* Report = vyhodnotenie — hotový plán aj rozpracovaný s aspoň jedným
                                  odcvičeným tréningom (rátajú sa len odcvičené) */}
                              {plan.days.some((d) => d.done) && (
                                <button type="button" className={pa.action} onClick={() => openBuilder(plan, null, null, true)}>
                                  <ActionPreviewIcon />
                                  {tr("viewPlan")}
                                </button>
                              )}
                              {/* celý odcvičený plán sa už nemení — len Report */}
                              {!planDone && plan.source === "client" && (
                                <button type="button" className={pa.action} onClick={() => openBuilder(plan)}>
                                  <ActionEditIcon />
                                  {tr("edit")}
                                </button>
                              )}
                              {plan.source === "client" && (
                                <button
                                  type="button"
                                  className={`${pa.action} ${pa.danger}`}
                                  onClick={() => setConfirmDelete(plan.id)}
                                >
                                  <ActionTrashIcon />
                                  {tr("delete")}
                                </button>
                              )}
                            </div>
                          )}
                          </>
                        )}
                        {templateNote?.planId === plan.id && (
                          <p
                            className={`${styles.trTplNote} ${templateNote.error ? styles.trTplNoteError : ""}`}
                            role="status"
                          >
                            {templateNote.text}
                          </p>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {tab !== "templates" && shownPlans.length > 1 && <p className={styles.trHint}>{tr("hint")}</p>}
    </section>
    </>
  );
}
