import { isWeightedEquipment } from "@/lib/workouts/incompleteSets";
import { cache } from "react";
import { getTranslations } from "next-intl/server";
import { getUserLocale } from "@/lib/i18n/server";
import { MONTH_SHORT, WEEKDAY_SHORT } from "@/lib/i18n/dates";
import { localizeSystemMessage } from "@/lib/i18n/systemMessages";
import { tErr } from "@/lib/i18n/serverErrors";
import { createClient, getMyClientEnsured, getProfile, getUser } from "@/lib/supabase/server";
import { getGlobalExerciseRows } from "@/lib/exerciseLibrary";
import { stripMarkdown } from "@/lib/ai/plainText";
import { splitExerciseRefs } from "@/lib/ai/exerciseSwap";
import { validDiaryDate } from "@/lib/portal/diaryDate";
import { getBodyMetrics } from "@/lib/dashboard/bodyMetrics";
import { resolveActivePlanId } from "@/lib/portal/activePlan";
import { MACRO_COLS, isMissingMacroTable, loadMacroTarget, pickMacroTarget, type MacroRow, type OwnMacroRow } from "@/lib/macroTarget";
import { bratislavaToUtcIso, dateKeyInTz, timeInTz } from "@/lib/calendar/month";
import { MEAL_SLOT_ORDER, scaleFoodMacros, sumMacros, type MealSlot } from "@/lib/meals";
import { parseIngredients, parseRecipeSnapshot, splitSteps, type RecipeRow, type RecipeSnapshot } from "@/lib/recipes";
import { signRecipeImages } from "@/lib/recipesServer";
import { parseImageCredit } from "@/lib/recipeImages";
import {
  computeFoodStreak,
  computeTrainingStreak,
  FOOD_WINDOW_DAYS,
  TRAINING_WINDOW_WEEKS,
} from "./streak";
import type {
  PortalMacroGoal,
  PortalMacroInputs,
  PortalMacroSetup,
  PortalMacroValues,
  CoachNote,
  DayCellState,
  ExerciseOption,
  LoggedExercise,
  PortalDayLog,
  LoggedSessionView,
  PlanSource,
  PortalAiChatData,
  PortalAiChatMessage,
  PortalAiChatResult,
  PortalWeekResult,
  PortalChatData,
  PortalChatMessage,
  PortalChatResult,
  PortalData,
  PortalDiaryData,
  PortalDiaryEntry,
  PortalDiaryGroup,
  PortalDiaryResult,
  PortalExercise,
  PortalPlanChoice,
  PortalMealDay,
  PortalMealEntry,
  PortalRecipe,
  PortalMealGroup,
  PortalNutritionData,
  PortalMealPlanOption,
  PortalMealTemplate,
  EditableMealDay,
  MealPlanEntryData,
  PortalNutritionResult,
  PortalPlan,
  PortalResult,
  PortalTemplate,
  PortalTrainingDay,
  PortalTrainingResult,
  TodaySession,
  TodayOtherWorkout,
  WeekDay,
  WeekView,
  CalendarEvent,
} from "./types";
import { dbErr, isMissingColumn } from "@/lib/dbError";
import { isPortionUnit } from "@/lib/portions";
import { buildGamificationHome, loadGamificationRaw } from "@/lib/gamification/server";
import { loadTodayRingsCached } from "@/lib/gamification/ringsServer";
import { resolveFreezes } from "@/lib/gamification/freezesServer";
import { loadWorkoutHints } from "@/lib/gamification/hintsServer";
import { trainerAllowsCoach } from "@/lib/billing/server";
import { cleanSupersetId } from "@/lib/workouts/superset";
import { compareLog, editableUntil, isStillEditable, parseLoggedEntries, parsePlanSnapshot } from "@/lib/workouts/completed";

const TZ = "Europe/Bratislava";
/** Jazyk a texty požiadavky (dni týždňa, mesiace, záložné názvy) — raz na request. */
const portalLabels = cache(async () => {
  const [locale, t, tl] = await Promise.all([getUserLocale(), getTranslations("portalData"), getTranslations("labels")]);
  return { locale, t, tl };
});
type PortalLabels = Awaited<ReturnType<typeof portalLabels>>;
/** Ako ďaleko dozadu sa dá listovať v páse „Tento týždeň" (≈ 1 rok). */
const WEEK_HISTORY_FLOOR_DAYS = 371;

type DayRow = {
  id: string;
  day_number: number;
  name: string;
  exercises: unknown;
};

/** Log tréningu ako embed pod dňom plánu (getPortalData). */
type DayLogRow = {
  id: string;
  workout_day_id: string;
  performed_on: string;
  entries: unknown;
  /** plán dňa v čase ukončenia (0048) — porovnanie plán vs. skutočnosť */
  plan_snapshot?: unknown;
  completed_at: string | null;
  rpe: number | null;
  note: string | null;
};
type PlanWithLogsRow = {
  id: string;
  name: string;
  workout_days: (DayRow & { workout_logs: DayLogRow[] | null })[] | null;
};

/** Tvar cviku v workout_days.exercises (JSONB), viď app/dashboard/treningy/actions.ts. */
type ExerciseEntry = {
  entry_id?: string;
  exercise_id?: string | null;
  exercise_name?: string;
  sets?: number | null;
  reps?: string | null;
  load_kg?: number | null;
  tempo?: string | null;
  rest_seconds?: number | null;
  superset?: string | null;
};

/** Aktuálny deň v zóne Europe/Bratislava, nezávislý od zóny servera. */
function todayInTz() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const isoDate = `${get("year")}-${get("month")}-${get("day")}`;
  const hour = parseInt(get("hour"), 10) || 0;
  // Poludnie v UTC drží dátum stabilný pri posunoch o ±1 deň.
  const base = new Date(`${isoDate}T12:00:00Z`);
  return { isoDate, hour, base };
}

/** 1 = pondelok … 7 = nedeľa. */
function isoWeekday(d: Date): number {
  const js = d.getUTCDay(); // 0 = nedeľa
  return js === 0 ? 7 : js;
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getTime() + n * 86_400_000);
}

function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Pondelok týždňa, do ktorého spadá `d` (UTC-poludnie základ z todayInTz/parse). */
function mondayOf(d: Date): Date {
  return addDays(d, -(isoWeekday(d) - 1));
}

/** „18. – 24. aug" (jeden mesiac) alebo „30. aug – 5. sep" (na prelome); `days` = dĺžka obdobia. */
function weekRangeLabel(monday: Date, L: PortalLabels, days = 7): string {
  const sunday = addDays(monday, days - 1);
  const m1 = MONTH_SHORT[L.locale][monday.getUTCMonth()];
  const m2 = MONTH_SHORT[L.locale][sunday.getUTCMonth()];
  const d1 = monday.getUTCDate();
  const d2 = sunday.getUTCDate();
  return m1 === m2 ? `${d1}. – ${d2}. ${m2}` : `${d1}. ${m1} – ${d2}. ${m2}`;
}

function firstNameOf(full: string | null | undefined): string | null {
  const n = (full ?? "").trim();
  if (!n) return null;
  return n.split(/\s+/)[0];
}

function restLabel(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return "";
  if (seconds >= 120 && seconds % 60 === 0) return `${seconds / 60} min`;
  return `${seconds} s`;
}

function scheme(sets: number | null | undefined, reps: string | null | undefined, L: PortalLabels): string {
  if (sets && reps) return `${sets} × ${reps}`;
  if (reps) return reps;
  if (sets) return L.t("sets", { count: sets });
  return "";
}

function toPortalExercise(entry: ExerciseEntry, position: number, L: PortalLabels): PortalExercise {
  return {
    idx: String(position + 1),
    name: (entry.exercise_name ?? L.t("exercise")).trim(),
    scheme: scheme(entry.sets, entry.reps, L),
    load: entry.load_kg != null ? `${entry.load_kg} kg` : L.t("bodyweight"),
    rest: restLabel(entry.rest_seconds),
    tempo: entry.tempo ?? undefined,
    entryId: entry.entry_id ?? null,
    plannedSets: entry.sets && entry.sets > 0 ? entry.sets : 1,
    plannedReps: entry.reps ?? null,
    exerciseId: entry.exercise_id ?? null,
    loadKg: entry.load_kg ?? null,
    restSeconds: entry.rest_seconds ?? null,
    superset: cleanSupersetId(entry.superset),
  };
}

/**
 * Doplní `weighted` (cvik z knižnice s vybavením, pri ktorom sa očakáva váha) jedným dopytom
 * na `exercises` podľa exerciseId. Pri chybe dopytu ostáva `weighted` nenastavené (váha nepovinná).
 */
async function markWeightedExercises(
  supabase: Awaited<ReturnType<typeof createClient>>,
  lists: PortalExercise[][],
): Promise<void> {
  const ids = Array.from(new Set(lists.flat().map((e) => e.exerciseId).filter((id): id is string => !!id)));
  if (ids.length === 0) return;
  const { data, error } = await supabase.from("exercises").select("id, equipment").in("id", ids);
  if (error || !data) return;
  const weighted = new Set(data.filter((r) => isWeightedEquipment(r.equipment as string | null)).map((r) => r.id as string));
  for (const e of lists.flat()) if (e.exerciseId && weighted.has(e.exerciseId)) e.weighted = true;
}

function parseEntries(raw: unknown): ExerciseEntry[] {
  return Array.isArray(raw) ? (raw as ExerciseEntry[]) : [];
}

/**
 * Deň bez cvikov je pre klienta neúplný — tréner ho práve rozostavuje (napr. pridal
 * deň do zverejneného plánu a ešte doň nedal cviky). V portáli sa neukazuje ani
 * nedá spustiť; inak si ho klient mohol vybrať cez "Začať tréning" a karta Dnes
 * potom ukazovala tréning bez jediného cviku.
 */
function hasExercises(day: { exercises: unknown }): boolean {
  return parseEntries(day.exercises).length > 0;
}

/**
 * Celý plán odcvičený — každý deň s cvikmi má aspoň jeden zápis (rovnako ako badge
 * „Hotovo“ pri dňoch v Tréningu). Taký plán sa nedá nastaviť ako aktívny — u klienta
 * (Tréning, prepínač na Dnes, chooseActivePlanAction) ani u trénera (isPlanLocked).
 */
export function isPlanFinished(days: { exercises: unknown; workout_logs?: { count: number }[] | null }[] | null | undefined): boolean {
  const withExercises = (days ?? []).filter(hasExercises);
  return withExercises.length > 0 && withExercises.every((d) => (d.workout_logs?.[0]?.count ?? 0) > 0);
}

/** dĺžka kalendára na karte Dnes — 2 týždne (feature/kalendar-klient) */
export const CALENDAR_DAYS = 14;

/**
 * Kalendár na karte Dnes — 14 dní od pondelka: odcvičené tréningy (na klik plán vs.
 * skutočnosť, app/portal/WeekHistory.tsx), termíny od trénera (appointments, len čítanie) a
 * vlastné udalosti klienta (client_events, 0072 — súkromné). Deň udalosti = dátum začiatku v
 * Europe/Bratislava. Počíta so všetkými plánmi klienta (od trénera aj vlastnými).
 */
async function buildWeekView(
  supabase: Awaited<ReturnType<typeof createClient>>,
  clientId: string,
  monday: Date,
  todayIso: string,
): Promise<WeekView> {
  const L = await portalLabels();
  const startIso = iso(monday);
  const endIso = iso(addDays(monday, CALENDAR_DAYS - 1));
  const fromUtc = bratislavaToUtcIso(startIso, "00:00");
  const toUtc = bratislavaToUtcIso(iso(addDays(monday, CALENDAR_DAYS)), "00:00");

  // Názvy dňa + plánu embedom v tom istom dopyte. Zmazaný deň (workout_day_id = null) → "Tréning".
  const [{ data: logRows }, { data: apptRows }, { data: ownRows }] = await Promise.all([
    supabase
      .from("workout_logs")
      .select("id, performed_on, entries, plan_snapshot, workout_days(name, workout_plans(name))")
      .eq("client_id", clientId)
      .gte("performed_on", startIso)
      .lte("performed_on", endIso)
      .order("performed_on", { ascending: true }),
    supabase
      .from("appointments")
      .select("id, title, starts_at, ends_at, note")
      .eq("client_id", clientId)
      .gte("starts_at", fromUtc)
      .lt("starts_at", toUtc)
      .order("starts_at", { ascending: true }),
    // pred migráciou 0072 tabuľka chýba — kalendár ide ďalej bez vlastných udalostí
    supabase
      .from("client_events")
      .select("id, title, starts_at, ends_at, note")
      .eq("client_id", clientId)
      .gte("starts_at", fromUtc)
      .lt("starts_at", toUtc)
      .order("starts_at", { ascending: true }),
  ]);

  const byDate = new Map<string, LoggedSessionView[]>();
  for (const l of logRows ?? []) {
    const day = l.workout_days as unknown as { name: string | null; workout_plans: { name: string } | null } | null;
    const list = byDate.get(l.performed_on as string) ?? [];
    list.push({
      logId: l.id as string,
      dayName: day?.name?.trim() || L.t("workout"),
      planName: day?.workout_plans?.name ?? null,
      compare: compareLog(l.plan_snapshot, l.entries),
    });
    byDate.set(l.performed_on as string, list);
  }

  type EventRow = { id: string; title: string; starts_at: string; ends_at: string | null; note: string | null };
  const eventsByDate = new Map<string, CalendarEvent[]>();
  const addEvents = (rows: EventRow[] | null, kind: CalendarEvent["kind"]) => {
    for (const r of rows ?? []) {
      const key = dateKeyInTz(new Date(r.starts_at));
      const list = eventsByDate.get(key) ?? [];
      list.push({
        id: r.id,
        kind,
        title: r.title,
        startsAt: r.starts_at,
        endsAt: r.ends_at,
        time: timeInTz(r.starts_at),
        endTime: r.ends_at ? timeInTz(r.ends_at) : null,
        note: r.note,
      });
      eventsByDate.set(key, list);
    }
  };
  addEvents(apptRows as EventRow[] | null, "trainer");
  addEvents(ownRows as EventRow[] | null, "own");

  const days: WeekDay[] = Array.from({ length: CALENDAR_DAYS }, (_, i) => {
    const date = addDays(monday, i);
    const dISO = iso(date);
    const sessions = byDate.get(dISO) ?? [];
    const state: DayCellState =
      dISO === todayIso ? "today" : sessions.length > 0 ? "done" : dISO > todayIso ? "future" : "none";
    const events = (eventsByDate.get(dISO) ?? []).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    return { label: WEEKDAY_SHORT[L.locale][i % 7], dayNum: date.getUTCDate(), iso: dISO, state, sessions, events };
  });

  return {
    mondayIso: startIso,
    rangeLabel: weekRangeLabel(monday, L, CALENDAR_DAYS),
    isCurrentWeek: startIso <= todayIso && todayIso <= endIso,
    days,
  };
}

/**
 * Načíta domovskú obrazovku portálu ("Dnes") pre prihláseného klienta.
 * Auth guard (session + rola) rieši app/portal/layout.tsx — sem prídeme s klientom.
 *
 * Schéma: workout_plans / workout_days z 0002_workout_builder (cviky ako JSONB
 * v workout_days.exercises), workout_logs / coach_notes / workout_days.weekday z 0003.
 * "Aktívny" plán = najnovší plán klienta.
 */
export async function getPortalData(): Promise<PortalResult> {
  try {
    const supabase = await createClient();

    const {
      data: { user },
    } = await getUser();
    if (!user) return { state: "error", message: await tErr("portal.sessionExpired") };

    // Nezávislé dopyty — paralelne (rovnaký dôvod ako getLinkedClient nižšie).
    // `getProfile` je request-cache-ovaný — layout /portal už tento riadok
    // doťahoval kvôli role guardu, tu je to teda de facto zadarmo.
    const [{ data: profile }, { data: client, error: clientErr }] = await Promise.all([
      getProfile(user.id),
      getMyClientEnsured(user.id),
    ]);

    if (clientErr) return { state: "error", message: await dbErr(clientErr, "data") };

    const firstName = firstNameOf(client?.full_name) ?? firstNameOf(profile?.full_name);
    if (!client) return { state: "unlinked", firstName };

    const { isoDate, hour, base } = todayInTz();

    // Série (lib/portal/streak.ts): tréningy naprieč VŠETKÝMI plánmi klienta (séria
    // nesmie zaniknúť pri zmene plánu, preto nie `logs` nižšie — tie sú len z dní
    // aktuálneho plánu) + zápisy jedla. Len dátumové stĺpce, obmedzené oknom.
    const trainingSince = iso(addDays(mondayOf(base), -7 * (TRAINING_WINDOW_WEEKS - 1)));
    const foodSince = iso(addDays(base, -(FOOD_WINDOW_DAYS - 1)));

    // Týždenný pás, odkaz trénera, história meraní, termín a série nepotrebujú plán —
    // štartujú hneď po klientovi, súbežne s dopytom na plán (predtým čakali na plán
    // aj na jeho logy, karta Dnes tak mala ~7 round-tripov za sebou, teraz ~2).
    // Meno trénera k odkazu ide embedom (predtým ďalší dopyt až po poznámke).
    const sideData = Promise.all([
      buildWeekView(supabase, client.id, mondayOf(base), isoDate),
      supabase
        .from("coach_notes")
        .select("body, trainer:profiles!coach_notes_trainer_id_fkey(full_name)")
        .eq("client_id", client.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      getBodyMetrics(client.id),
      supabase
        .from("appointments")
        .select("id, title, starts_at")
        .eq("client_id", client.id)
        .gte("starts_at", new Date().toISOString())
        .order("starts_at", { ascending: true })
        .limit(1)
        .maybeSingle(),
      supabase.from("workout_logs").select("performed_on").eq("client_id", client.id).gte("performed_on", trainingSince),
      supabase.from("food_logs").select("eaten_on").eq("client_id", client.id).gte("eaten_on", foodSince),
      // prstence a úroveň (gamifikácia) — surové súčty, jeden súbeh dopytov; chyba = null
      loadGamificationRaw(supabase, { clientId: client.id, activePlanId: client.active_plan_id ?? null }, isoDate),
      // denné prstence (Strava, Bielkoviny, Pohyb) — stav dnešného dňa; chyba = null (prstence sa neukážu)
      loadTodayRingsCached(client.id, isoDate),
      // dnes dokončené tréningy z akéhokoľvek plánu (aj iného, aj zmazaného dňa) — z nich sa na
      // Dnes ukážu tie, čo nepatria do aktívneho plánu. Embed workout_days → workout_plans je
      // jednoznačný (jediná FK); nič, čo by išlo cez clients.
      supabase
        .from("workout_logs")
        .select(
          "id, workout_day_id, performed_on, completed_at, rpe, note, entries, plan_snapshot, workout_days(name, exercises, plan_id, workout_plans(name))",
        )
        .eq("client_id", client.id)
        .eq("performed_on", isoDate)
        .eq("status", "completed")
        .order("completed_at", { ascending: false }),
    ]);

    // "Aktívny" plán = clients.active_plan_id (volí ho klient v Tréningu / na Dnes, alebo
    // tréner v detaile klienta), inak najnovší zverejnený — resolveActivePlanId (0056).
    // published: false = tréner ešte plán len rozostavuje (0021) — dovtedy sa
    // klientovi nesmie ukázať, ani ako "aktívny", ani ako "najnovší".
    // Súbežne: ľahký zoznam zverejnených plánov (prepínač „Zmeniť“ + platnosť aktívneho)
    // a plný plán s dňami a logmi — zvolený aktívny, bez voľby rovno najnovší. Druhý
    // plný dopyt len keď zvolený aktívny medzičasom zmizol/nie je zverejnený.
    const planSelect =
      "id, name, workout_days(id, day_number, name, exercises, workout_logs(id, workout_day_id, performed_on, entries, plan_snapshot, completed_at, rpe, note))";
    const fullPlanQuery = (planId: string | null) => {
      const q = supabase.from("workout_plans").select(planSelect).eq("client_id", client.id).eq("published", true);
      return (planId ? q.eq("id", planId) : q.order("created_at", { ascending: false }).limit(1))
        .order("day_number", { referencedTable: "workout_days", ascending: true })
        .maybeSingle();
    };
    const [{ data: planListRows, error: listErr }, { data: firstRow, error: firstErr }] = await Promise.all([
      supabase
        .from("workout_plans")
        .select("id, name, trainer_id, workout_days(exercises, workout_logs(count))")
        .eq("client_id", client.id)
        .eq("published", true)
        .order("created_at", { ascending: false }),
      fullPlanQuery(client.active_plan_id ?? null),
    ]);
    const planList = planListRows ?? [];
    const activeId = resolveActivePlanId(client.active_plan_id, planList);
    let planRow = (firstRow as unknown as PlanWithLogsRow | null) ?? null;
    let planErr: { message: string } | null = firstErr ?? listErr;
    if (planRow?.id !== activeId) {
      planRow = null;
      if (activeId) {
        const { data, error } = await fullPlanQuery(activeId);
        planRow = (data as unknown as PlanWithLogsRow | null) ?? null;
        planErr = error;
      }
    }
    if (!planRow && planErr) return { state: "error", message: await dbErr(planErr, "data") };
    // Bez plánu (nový klient) alebo s prázdnym aktívnym plánom Dnes nekončí len oznamom:
    // session = null → prázdna karta plánu, ale pozdrav, prehľad, týždeň, séria a meranie
    // ostávajú (rovnaké dáta zo sideData ako pri pláne).
    const plan = planRow ? { id: planRow.id, name: planRow.name } : null;
    const planChoice: PortalPlanChoice | null = plan
      ? {
          activePlanId: plan.id,
          activePlanName: plan.name,
          plans: planList.map((p) => ({
            id: p.id,
            name: p.name,
            source: (p.trainer_id ? "trainer" : "client") as PlanSource,
            // len dni s cvikmi — rovnako ako počet v sekcii Tréning (getPortalTraining)
            dayCount: ((p.workout_days as unknown as { exercises: unknown }[] | null) ?? []).filter(hasExercises).length,
            done: isPlanFinished(p.workout_days as unknown as { exercises: unknown; workout_logs: { count: number }[] }[] | null),
          })),
        }
      : null;

    const days = ((planRow?.workout_days ?? []) as DayRow[]).filter(hasExercises);
    let session: TodaySession | null = null;
    if (plan && planRow && days.length > 0) {

      // Logy len z dní aktuálneho plánu (RLS ich aj tak obmedzí na tohto klienta),
      // najnovšie prvé — rovnako ako predošlý samostatný dopyt.
      const logs = (planRow.workout_days ?? [])
        .flatMap((d) => d.workout_logs ?? [])
        .sort(
          (a, b) =>
            b.performed_on.localeCompare(a.performed_on) || (b.completed_at ?? "").localeCompare(a.completed_at ?? ""),
        );
      // Viac dní sa dá odcvičiť aj v ten istý kalendárny deň (unique index je na
      // (client_id, workout_day_id, performed_on), nie len performed_on) — preto
      // mapa podľa dňa, nie jeden "dnešný log" pre celý plán.
      const logsTodayByDay = new Map(logs.filter((l) => l.performed_on === isoDate).map((l) => [l.workout_day_id, l]));

      // ---------- ktorý deň zobraziť ----------
      // Plán je jednorazový: odcvičený deň sa znova nezačína (len jeho hodnoty sa
      // dajú 24 h opraviť, 0049) — rotácia preto preskakuje už odcvičené dni.
      const doneDayIds = new Set(logs.map((l) => l.workout_day_id as string));
      const overrideDay = client.active_day_id ? (days.find((d) => d.id === client.active_day_id) ?? null) : null;
      const activeDayOverride =
        overrideDay && (!doneDayIds.has(overrideDay.id) || logsTodayByDay.has(overrideDay.id)) ? overrideDay : null;
      let targetDay: DayRow | null;
      if (activeDayOverride) {
        // Klient si v sekcii Tréning explicitne vybral konkrétny deň a stlačil
        // "Začať tréning" (clients.active_day_id, RPC set_active_plan, 0022) — má
        // prednosť pred čímkoľvek nižšie (aj pred "dnes už niečo hotové", inak by
        // sa druhý tréning v ten istý deň nedal vôbec spustiť). Spotrebuje sa
        // (vynuluje) po zalogovaní v finishWorkoutAction, odvtedy rieši rotácia.
        targetDay = activeDayOverride;
      } else if (logsTodayByDay.size > 0) {
        // Dokončené dni, nie celý plán naraz: klient odklikáva jednotlivé dni
        // tréningu (workout_logs má riadok na deň, nie na plán). Kým je dnešný
        // deň hotový, karta zostáva na NOM — nesmie ticho preskočiť na ďalší v
        // poradí len preto, že sa deň zmenil vo výpočte (predtým sa "ďalší"
        // počítal z posledného logu vôbec, takže hneď po dokončení ukazoval iný
        // deň než ten, čo sa práve odcvičil). Rotácia na ďalší nedokončený deň
        // nastane až zajtra, keď dnešok ešte nemá záznam.
        const todaysDayId = logs.find((l) => l.performed_on === isoDate)!.workout_day_id;
        targetDay = days.find((d) => d.id === todaysDayId) ?? days[0];
      } else {
        // Klient si sám vyberá kedy cvičí — deň nie je pripnutý na konkrétny deň
        // v týždni. "Ďalší tréning" = deň nasledujúci po naposledy odcvičenom podľa
        // poradia v pláne (day_number), cyklicky. Bez histórie = prvý deň plánu.
        // Z nich prvý ešte NEODCVIČENÝ; ak sú odcvičené všetky, plán je hotový.
        const mostRecent = logs[0] ?? null;
        const lastIdx = mostRecent ? days.findIndex((d) => d.id === mostRecent.workout_day_id) : -1;
        const start = lastIdx === -1 ? 0 : lastIdx + 1;
        targetDay = null;
        for (let k = 0; k < days.length; k++) {
          const d = days[(start + k) % days.length];
          if (!doneDayIds.has(d.id)) {
            targetDay = d;
            break;
          }
        }
      }

      if (!targetDay) {
        // Všetky dni plánu odcvičené — nič ďalšie neponúkať (plán je jednorazový).
        session = {
          kind: "complete",
          title: plan.name ?? (await portalLabels()).t("plan"),
          focus: "",
          durationLabel: "",
          exercises: [],
          loggedExercises: null,
          completedCount: days.length,
          dayId: null,
        };
      } else {
        // "Hotovo" platí pre KONKRÉTNY zobrazený deň, nie pre "niečo dnes hotové" —
        // inak by override na ešte neodcvičený deň (vyššie) omylom zdedil "done" z
        // iného dňa dokončeného skôr v ten istý deň.
        const todaysLogForTarget = logsTodayByDay.get(targetDay.id) ?? null;
        const doneToday = todaysLogForTarget !== null;

        const L = await portalLabels();
        const exList = parseEntries(targetDay.exercises).map((e, i) => toPortalExercise(e, i, L));
        // Po dokončení sa namiesto plánovaných cvikov ukazuje to, čo klient skutočne
        // zadal (Fáza B) — "vrátiť sa do tréningu" má zmysel len ak vidí svoje dáta,
        // nie znovu ten istý plán, ktorý mu ešte len je pripravený. Bez zadaných
        // hodnôt (len odklikol, entries: []) ostáva fallback na plánované cviky.
        const loggedEntries = todaysLogForTarget ? parseLoggedEntries(todaysLogForTarget.entries) : [];
        const loggedExercises: LoggedExercise[] | null = loggedEntries.length > 0 ? loggedEntries : null;
        session = {
          kind: doneToday ? "done" : "training",
          title: targetDay.name,
          // Builder nemá "focus" dňa. Názov plánu nesie riadok „Plán: … Zmeniť“ nad kartou
          // (PlanSwitch, planChoice) — pod názvom dňa by bol druhýkrát.
          focus: "",
          durationLabel: "",
          exercises: exList,
          loggedExercises,
          compare: todaysLogForTarget ? compareLog(todaysLogForTarget.plan_snapshot, todaysLogForTarget.entries) : null,
          completedAt: (todaysLogForTarget?.completed_at as string | null | undefined) ?? null,
          logId: (todaysLogForTarget?.id as string | undefined) ?? null,
          editableUntil: editableUntil(todaysLogForTarget?.completed_at as string | null | undefined),
          sessionRpe: (todaysLogForTarget?.rpe as number | null | undefined) ?? null,
          sessionNote: (todaysLogForTarget?.note as string | null | undefined) ?? null,
          // Krúžok postupu = cviky so skutočne zapísanou sériou (sanitizeEntries
          // vynecháva cviky bez série), nie automaticky všetky — inak po ukončení
          // ukazoval 3/3, hoci jeden cvik klient nezapísal. Len odklikutý tréning
          // bez zápisu (entries: []) ostáva ako celý hotový.
          completedCount: doneToday
            ? loggedExercises
              ? Math.min(loggedExercises.filter((e) => e.sets.length > 0).length, exList.length)
              : exList.length
            : 0,
          dayId: targetDay.id,
          // Ďalšie dnes odcvičené tréningy (iné dni plánu) — logy sú od najnovšieho.
          otherToday: logs
            .filter((l) => l.performed_on === isoDate && l.workout_day_id !== targetDay!.id)
            .map((l) => {
              const day = days.find((d) => d.id === l.workout_day_id);
              const entries = parseLoggedEntries(l.entries);
              return {
                logId: l.id as string,
                title: day?.name ?? (parsePlanSnapshot(l.plan_snapshot)?.dayName ?? L.t("workout")),
                planName: plan.name,
                fromOtherPlan: false,
                completedAt: (l.completed_at as string | null) ?? null,
                editableUntil: editableUntil(l.completed_at as string | null),
                rpe: (l.rpe as number | null) ?? null,
                note: (l.note as string | null) ?? null,
                loggedExercises: entries.length > 0 ? entries : null,
                compare: compareLog(l.plan_snapshot, l.entries),
                exercises: day ? parseEntries(day.exercises).map((e, i) => toPortalExercise(e, i, L)) : [],
              };
            }),
        };
      }
    }

    const [week, { data: note }, bodyMetrics, { data: nextAppt }, { data: streakTrainRows }, { data: streakFoodRows }, gamiRaw, todayRings, { data: todayLogRows }] =
      await sideData;

    // Dnešné tréningy mimo aktívneho plánu (iný plán trénera, vlastný plán klienta, zmazaný deň).
    // Logy aktívneho plánu (hero + otherToday vyššie) sa nezdvájajú. Najnovší prvý.
    const activePlanLogIds = new Set(
      (planRow?.workout_days ?? []).flatMap((d) => d.workout_logs ?? []).map((l) => l.id as string),
    );
    const LT = await portalLabels();
    const todayWorkouts: TodayOtherWorkout[] =
      (todayLogRows ?? [])
        .filter((l) => !activePlanLogIds.has(l.id as string))
        .map((l) => {
          const L = LT;
          const day = l.workout_days as unknown as {
            name: string | null;
            exercises: unknown;
            plan_id: string | null;
            workout_plans: { name: string | null } | null;
          } | null;
          const snap = parsePlanSnapshot(l.plan_snapshot);
          const entries = parseLoggedEntries(l.entries);
          const sourcePlanId = day?.plan_id ?? snap?.planId ?? null;
          return {
            logId: l.id as string,
            title: day?.name?.trim() || snap?.dayName || L.t("workout"),
            planName: day?.workout_plans?.name ?? snap?.planName ?? null,
            // bez aktívneho plánu nie je od čoho odlišovať — karta sa označí len „Dnešný tréning“
            fromOtherPlan: plan ? sourcePlanId !== plan.id : false,
            completedAt: (l.completed_at as string | null) ?? null,
            editableUntil: editableUntil(l.completed_at as string | null),
            rpe: (l.rpe as number | null) ?? null,
            note: (l.note as string | null) ?? null,
            loggedExercises: entries.length > 0 ? entries : null,
            compare: compareLog(l.plan_snapshot, l.entries),
            exercises: day ? parseEntries(day.exercises).map((e, i) => toPortalExercise(e, i, L)) : [],
          };
        });

    // Série sú len motivačná dekorácia — chyba ich dopytu (data = null) nesmie
    // zhodiť celú kartu Dnes, len sa ukážu prázdne (žiadna séria).
    const trainedDates = (streakTrainRows ?? []).map((r) => r.performed_on as string);
    const foodDates = (streakFoodRows ?? []).map((r) => r.eaten_on as string);
    // Zmrazenia série (v2): ak by druhé vynechanie v rade sériu pretrhlo a klient má zmrazenie, použije sa automaticky.
    const freezeState = await resolveFreezes(supabase, client.id, { trainedDates, foodDates, today: isoDate });
    const streaks = {
      training: computeTrainingStreak(trainedDates, isoDate, undefined, freezeState.frozenWeeks),
      food: computeFoodStreak(foodDates, isoDate, freezeState.frozenDays),
    };
    const recentUseCutoff = new Date(Date.now() - 21 * 86_400_000).toISOString();
    const freezes = { available: freezeState.available, recentUse: freezeState.uses.some((u) => u.usedAt >= recentUseCutoff) };
    // nápoveda z histórie pre cviky dnešného tréningu (jeden dopyt na posledné tréningy + rekordy cvikov dňa)
    const workoutHints =
      session && session.kind === "training" && session.exercises.length > 0
        ? await loadWorkoutHints(supabase, client.id, session.exercises.map((e) => e.name), isoDate)
        : undefined;
    // denné prstence + riadok „Tento týždeň: x/y tréningy“ (cieľ týždňa = počet dní aktívneho plánu, rovnaké pravidlo ako reporty)
    const gamification = gamiRaw
      ? buildGamificationHome(gamiRaw, {
          planDays: planChoice?.plans.find((p) => p.id === planChoice.activePlanId)?.dayCount ?? null,
          trainedDates: (streakTrainRows ?? []).map((r) => r.performed_on as string),
          today: isoDate,
          daily: todayRings,
        })
      : null;


    // ---------- odkaz trénera ----------
    let coachNote: CoachNote | null = null;
    if (note?.body) {
      const trainerName = firstNameOf((note.trainer as unknown as { full_name: string | null } | null)?.full_name);
      coachNote = {
        trainer: trainerName,
        initials: (trainerName?.[0] ?? "T").toUpperCase(),
        text: note.body,
      };
    }

    // cviky „s váhou“ (exercises.equipment) pre pravidlo neúplnej série — jeden dopyt na všetky cviky karty Dnes
    await markWeightedExercises(supabase, [
      session?.exercises ?? [],
      ...(session?.otherToday ?? []).map((w) => w.exercises),
      ...todayWorkouts.map((w) => w.exercises),
    ]);

    const data: PortalData = {
      clientFirstName: firstName ?? "",
      today: isoDate,
      hour,
      coachNote,
      session,
      todayWorkouts,
      hasTrainer: Boolean(client.trainer_id),
      week,
      streaks,
      gamification,
      freezes,
      workoutHints,
      deletionNotice: client.deletion_requested_at
        ? { requestedBy: client.deletion_requested_by as "trainer" | "client", requestedAt: client.deletion_requested_at }
        : null,
      // Zmazanie má prednosť pred bannerom o ukončení spolupráce — je naliehavejšie
      // (end_client_cooperation aj tak ended_at nikdy nenastaví popri deletion_requested_at).
      // Klient banner zavrie (dismiss_cooperation_notice) — dokým sa spolupráca znova
      // neukončí (nové ended_at je vtedy novšie než dismissed_at).
      cooperationEndedNotice:
        client.ended_at &&
        !client.deletion_requested_at &&
        (!client.ended_notice_dismissed_at || client.ended_notice_dismissed_at < client.ended_at)
          ? { endedAt: client.ended_at, removed: !client.trainer_id }
          : null,
      bodyMetrics: bodyMetrics ?? [],
      nextAppointment: nextAppt ? { id: nextAppt.id, title: nextAppt.title, startsAt: nextAppt.starts_at } : null,
      planChoice,
    };

    return { state: "ok", data };
  } catch (err) {
    return {
      state: "error",
      message: err instanceof Error ? err.message : await tErr("portal.unknownLoad"),
    };
  }
}

type MacroInputRow = { sex: PortalMacroInputs["sex"]; age: number | string; weight_kg: number | string; height_cm: number | string; activity_level: PortalMacroInputs["activityLevel"]; goal: PortalMacroInputs["goal"] };

function toMacroValues(r: MacroRow): PortalMacroValues {
  return { bmr: Number(r.bmr), tdee: Number(r.tdee), caloriesTarget: Number(r.calories_target), proteinG: Number(r.protein_g), carbsG: Number(r.carbs_g), fatG: Number(r.fat_g) };
}

function toMacroInputs(r: MacroInputRow): PortalMacroInputs {
  return { sex: r.sex, age: Number(r.age), weightKg: Number(r.weight_kg), heightCm: Number(r.height_cm), activityLevel: r.activity_level, goal: r.goal };
}

/** Nájde klienta prepojeného s prihláseným používateľom (rovnaká logika ako v getPortalData). */
async function getLinkedClient(userId: string) {
  // Nezávislé dopyty (profil a klient sa nepotrebujú navzájom) — paralelne, nie
  // jeden po druhom; volané z takmer každej portálovej stránky, takže sekvenčný
  // pár tu bol zbytočný round-trip navyše na každú navigáciu. `getProfile` je
  // navyše request-cache-ovaný — ak layout už profil tohto usera doťahoval
  // (kvôli role guardu), táto vetva ho dostane zadarmo.
  // `getMyClient` je tiež request-cache-ovaný — layout /portal ho už doťahoval.
  const [{ data: profile }, { data: client, error }] = await Promise.all([getProfile(userId), getMyClientEnsured(userId)]);

  const firstName = firstNameOf(client?.full_name) ?? firstNameOf(profile?.full_name);
  return { client, firstName, error };
}

/**
 * Jeden týždeň pre pás „Tento týždeň" — volané zo servera pri listovaní dozadu
 * (app/portal/actions.ts → WeekHistory). `mondayIso` sa normalizuje na pondelok,
 * budúce týždne sa zrezávajú na aktuálny, dozadu je strop ≈ 1 rok.
 */
export async function getPortalWeek(mondayIso: string): Promise<PortalWeekResult> {
  try {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(mondayIso)) return { state: "error", message: await tErr("portal.invalidWeek") };
    const parsed = new Date(`${mondayIso}T12:00:00Z`);
    if (Number.isNaN(parsed.getTime())) return { state: "error", message: await tErr("portal.invalidWeek") };

    const supabase = await createClient();
    const {
      data: { user },
    } = await getUser();
    if (!user) return { state: "error", message: await tErr("portal.sessionExpired") };

    const { client, error } = await getLinkedClient(user.id);
    if (error) return { state: "error", message: await dbErr(error, "data") };
    if (!client) return { state: "error", message: await tErr("portal.notLinked") };

    const { isoDate, base } = todayInTz();
    const currentMonday = mondayOf(base);
    const floor = addDays(currentMonday, -WEEK_HISTORY_FLOOR_DAYS);

    // kalendár listuje dozadu aj dopredu (budúce udalosti) — strop ≈ 1 rok na obe strany
    const ceiling = addDays(currentMonday, WEEK_HISTORY_FLOOR_DAYS);
    let monday = mondayOf(parsed);
    if (iso(monday) > iso(ceiling)) monday = mondayOf(ceiling);
    if (iso(monday) < iso(floor)) monday = floor;

    const week = await buildWeekView(supabase, client.id, monday, isoDate);
    return { state: "ok", week };
  } catch (err) {
    return { state: "error", message: err instanceof Error ? err.message : await tErr("portal.unknownLoad") };
  }
}

/**
 * Zoznam tréningových plánov klienta pre sekciu Tréning — plány od trénera aj
 * vlastné (`workout_plans.trainer_id is null` ⇔ vytvoril klient). Každý plán nesie
 * všetky svoje dni; "aktívny" (riadi kartu Dnes) je `clients.active_plan_id`, inak
 * najnovší. Klient bez `clients` riadku (bez trénera, ešte nič nevytvoril) →
 * prázdny zoznam, builder ostáva dostupný (self riadok vznikne pri prvom uložení).
 *
 * Globálna knižnica cvikov (~900 riadkov, cca 300 kB) sa sem predtým doťahovala
 * vždy, aj keď klient len otvoril zoznam plánov a builder vôbec nepoužil —
 * najťažší dopyt na stránke pre niečo, čo väčšina návštev nepotrebuje. Teraz ju
 * ťahá `getExerciseLibraryAction` (`./actions.ts`) až keď klient reálne otvorí
 * builder (`TrainingSection.openBuilder`), nie ako súčasť tejto funkcie.
 */
export async function getPortalTraining(): Promise<PortalTrainingResult> {
  const L = await portalLabels();
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await getUser();
    if (!user) return { state: "error", message: await tErr("portal.sessionExpired") };

    const { client, error: clientErr } = await getLinkedClient(user.id);
    if (clientErr) return { state: "error", message: await dbErr(clientErr, "data") };

    if (!client) {
      return { state: "ok", data: { plans: [], activePlanId: null, templates: [], draftOwner: user.id, hasTrainer: false } };
    }

    // published: false = trénerov koncept (0021) — v klientovom zozname sa nezobrazí,
    // kým ho tréner výslovne nepotvrdí (vlastné plány klienta majú default true).
    // Najnovší prvý — nový tréning od trénera (alebo vlastný) má byť hneď navrchu.
    // Dni plánov aj ich logy ako embed v tom istom dopyte (predtým plány → logy dvoma
    // round-tripmi za sebou) — `workout_days` má na workout_plans jedinú FK (plan_id),
    // embed je jednoznačný (rovnako ho používa /dashboard/klienti/[id]); logy sú cez
    // RLS len tohto klienta.
    // Šablóny klienta (z vlastných tréningov) naraz s plánmi. plan_templates.trainer_id
    // je v skutočnosti vlastník (RLS trainer_id = auth.uid()), tu = prihlásený klient.
    const [{ data: planRows, error: planErr }, { data: tplRows, error: tplErr }] = await Promise.all([
      supabase
        .from("workout_plans")
        .select(
          "id, name, trainer_id, created_at, workout_days(id, plan_id, name, exercises, day_number, workout_logs(id, workout_day_id, performed_on, completed_at, entries, plan_snapshot, rpe, note))",
        )
        .eq("client_id", client.id)
        .eq("published", true)
        .order("created_at", { ascending: false })
        .order("day_number", { referencedTable: "workout_days", ascending: true }),
      supabase
        .from("plan_templates")
        .select("id, name, plan_template_days(day_number, name, exercises)")
        .eq("trainer_id", user.id)
        .order("created_at", { ascending: false })
        .order("day_number", { referencedTable: "plan_template_days", ascending: true }),
    ]);
    if (planErr) return { state: "error", message: await dbErr(planErr, "data") };
    // Šablóny sú doplnok — ich chyba nezhodí celú sekciu Tréning, len sa nezobrazia.
    if (tplErr) console.error("getPortalTraining templates:", tplErr.message);
    const templates: PortalTemplate[] = (tplRows ?? []).map((t) => ({
      id: t.id,
      name: t.name,
      days: ((t.plan_template_days ?? []) as { name: string; exercises: unknown }[]).map((d) => ({
        name: d.name,
        exercises: parseEntries(d.exercises).map((e, i) => toPortalExercise(e, i, L)),
      })),
    }));

    const planList = planRows ?? [];
    const activePlanId = resolveActivePlanId(client.active_plan_id, planList);

    let plans: PortalPlan[] = [];
    if (planList.length > 0) {
      const dayRows = planList
        .flatMap((p) => (p.workout_days ?? []) as (DayRow & { plan_id: string; workout_logs: DayLogRow[] | null })[])
        .filter(hasExercises);

      // Ktoré dni má klient už niekedy odcvičené (aspoň jeden záznam v histórii) —
      // badge „Hotovo" v zozname dní tréningu. Najnovšie prvé (posledný záznam dňa nižšie).
      const doneRows = dayRows
        .flatMap((d) => d.workout_logs ?? [])
        .sort((a, b) => b.performed_on.localeCompare(a.performed_on));
      const doneIds = new Set((doneRows ?? []).map((r) => r.workout_day_id));
      // Bez tohto rozlíšenia by deň odcvičený pred týždňami (len "niekedy hotový")
      // dostal rovnaké akčné tlačidlo ako deň odcvičený DNES — "Začať tréning" by
      // po kliku skončil na karte Dnes v už-hotovom stave namiesto formulára sérií.
      const { isoDate: todayIso } = todayInTz();
      const doneTodayIds = new Set(
        (doneRows ?? []).filter((r) => r.performed_on === todayIso).map((r) => r.workout_day_id),
      );

      // Posledný záznam každého dňa (zoradené od najnovšieho) — "Upraviť hodnoty"
      // v 24 h okne po ukončení (0049); po ňom len informácia, že je zamknutý.
      const lastLogByDay = new Map<string, PortalDayLog>();
      for (const r of doneRows ?? []) {
        const dayId = r.workout_day_id as string;
        if (lastLogByDay.has(dayId)) continue;
        const until = editableUntil(r.completed_at as string | null);
        lastLogByDay.set(dayId, {
          id: r.id as string,
          completedAt: (r.completed_at as string | null) ?? null,
          editableUntil: isStillEditable(until) ? until : null,
          entries: parseLoggedEntries(r.entries),
          rpe: (r.rpe as number | null) ?? null,
          note: (r.note as string | null) ?? null,
          compare: compareLog(r.plan_snapshot, r.entries),
        });
      }

      const daysByPlan = new Map<string, PortalTrainingDay[]>();
      for (const d of dayRows) {
        const list = daysByPlan.get(d.plan_id) ?? [];
        list.push({
          id: d.id,
          name: d.name,
          exercises: parseEntries(d.exercises).map((e, i) => toPortalExercise(e, i, L)),
          done: doneIds.has(d.id),
          doneToday: doneTodayIds.has(d.id),
          lastLog: lastLogByDay.get(d.id) ?? null,
        });
        daysByPlan.set(d.plan_id, list);
      }

      plans = planList.map((p) => ({
        id: p.id,
        name: p.name,
        source: (p.trainer_id ? "trainer" : "client") as PlanSource,
        isActive: p.id === activePlanId,
        days: daysByPlan.get(p.id) ?? [],
      }));
    }

    return { state: "ok", data: { plans, activePlanId, templates, draftOwner: user.id, hasTrainer: Boolean(client.trainer_id) } };
  } catch (err) {
    return { state: "error", message: err instanceof Error ? err.message : await tErr("portal.unknownLoad") };
  }
}

/**
 * Globálna knižnica cvikov (`trainer_id is null`) pre builder vlastného tréningu
 * klienta — na požiadanie, viď getPortalTraining vyššie. Identická pre úplne
 * každého klienta (žiadny trénerov vlastný cvik sem nepatrí) a cache-ovaná naprieč
 * všetkými požiadavkami na hodinu (lib/exerciseLibrary — zmerané: 886 riadkov /
 * ~300 kB / 200-650 ms na dopyt). Volajúci (`getExerciseLibraryAction`) najprv
 * overí session. Chyba sa vyhodí (necachuje sa), getExerciseLibrary ju zachytí.
 */
async function getGlobalExerciseLibrary(): Promise<ExerciseOption[]> {
  // Zdieľaná cache s trénerovým builderom (lib/exerciseLibrary) — jeden záznam pre obe strany.
  const rows = await getGlobalExerciseRows();
  return rows.map((e) => ({
    id: e.id,
    name: e.name,
    nameSk: e.name_sk,
    muscleGroup: e.muscle_group,
    imageUrl: e.image_url[0] ?? null,
    equipment: e.equipment,
  }));
}

export async function getExerciseLibrary(): Promise<ExerciseOption[]> {
  try {
    return await getGlobalExerciseLibrary();
  } catch (err) {
    // Builder má degradovať na vlastné cviky, nie spadnúť; TrainingSection pri
    // prázdnej knižnici skúsi načítať znova pri ďalšom otvorení.
    console.error("getExerciseLibrary:", err instanceof Error ? err.message : err);
    return [];
  }
}

/** Tvar položky v meal_days.meals (JSONB), viď app/dashboard/jedalnicky/jedalnicek/actions.ts. */
type MealEntryRow = {
  entry_id?: string;
  food_id?: string | null;
  food_name?: string;
  meal_slot?: MealSlot;
  grams?: number;
  portion_unit?: string | null;
  portion_qty?: number | null;
  portion_base?: string | null;
  kcal_100g?: number;
  protein_100g?: number;
  carbs_100g?: number;
  fat_100g?: number;
  recipe_id?: string | null;
  recipe_servings?: number | null;
  recipe_snapshot?: unknown;
};

type MealDayRow = { id: string; name: string; meals: unknown; day_number?: number };

const mealRows = (meals: unknown) => (Array.isArray(meals) ? meals : []) as MealEntryRow[];

const snapshotField = (raw: unknown): { recipe_snapshot?: RecipeSnapshot } => {
  const snap = parseRecipeSnapshot(raw);
  return snap ? { recipe_snapshot: snap } : {};
};

/** Karta receptu zo snapshotu v položke (suroviny za `snap.servings` porcií; fotka podpísaná podľa `urls`). */
function snapshotToPortalRecipe(id: string, snap: RecipeSnapshot, urls: Map<string, string>): PortalRecipe {
  return {
    id,
    name: snap.name,
    servings: snap.servings,
    prepMinutes: snap.prep_minutes,
    description: snap.description,
    steps: snap.steps,
    ingredients: snap.ingredients.map((i) => ({
      name: i.name,
      grams: i.grams,
      portionUnit: i.portion_unit ?? null,
      portionQty: i.portion_qty ?? null,
      portionBase: i.portion_base ?? null,
    })),
    imageUrl: snap.image_path ? (urls.get(snap.image_path) ?? null) : null,
    imageCredit: snap.image_path && urls.has(snap.image_path) ? parseImageCredit(snap.image_credit) : null,
  };
}

/** Položka jedálnička pre builder klienta (úprava vlastného jedálnička / šablóny). */
function toEditableEntry(e: MealEntryRow, i: number): MealPlanEntryData {
  return {
    entry_id: e.entry_id || `e${i}`,
    food_id: e.food_id ?? null,
    food_name: e.food_name ?? "",
    meal_slot: e.meal_slot && MEAL_SLOT_ORDER.includes(e.meal_slot) ? e.meal_slot : "ine",
    grams: Number(e.grams) || 0,
    ...(isPortionUnit(e.portion_unit) && typeof e.portion_qty === "number"
      ? { portion_unit: e.portion_unit, portion_qty: e.portion_qty, portion_base: e.portion_base === "ml" ? ("ml" as const) : ("g" as const) }
      : {}),
    kcal_100g: Number(e.kcal_100g) || 0,
    protein_100g: Number(e.protein_100g) || 0,
    carbs_100g: Number(e.carbs_100g) || 0,
    fat_100g: Number(e.fat_100g) || 0,
    // recept (marker „Recept“, porcie, snapshot obsahu) sa pri úprave klientom nestratí
    ...(typeof e.recipe_id === "string" && e.recipe_id && typeof e.recipe_servings === "number"
      ? { recipe_id: e.recipe_id, recipe_servings: e.recipe_servings, ...snapshotField(e.recipe_snapshot) }
      : {}),
  };
}

const EMPTY_MACRO_SETUP: PortalMacroSetup = { own: null, trainer: null, defaults: { age: null, weightKg: null, heightCm: null } };

const EMPTY_NUTRITION: PortalNutritionData = {
  macroGoal: null,
  macroSetup: EMPTY_MACRO_SETUP,
  mealPlanId: null,
  mealPlanName: null,
  mealDays: [],
  plans: [],
  activeSource: null,
  editableDays: null,
  templates: [],
  draftOwner: "",
};

/**
 * Makro cieľ (BMR/TDEE/makrá) a aktívny jedálniček klienta — pre kartu Strava.
 * Obe časti sú nezávislé (klient môže mať jedno bez druhého), preto jediný "no_plan"
 * stav nedáva zmysel — každá časť má vlastný empty-state priamo v UI.
 *
 * Aktívny jedálniček = clients.active_meal_plan_id (0067, volí ho klient), inak
 * najnovší zverejnený — rovnako ako tréningový plán (resolveActivePlanId). Vlastné
 * jedálničky klienta (trainer_id IS NULL) sú v zozname so zdrojom "client" a pri
 * aktívnom vlastnom idú aj surové dni pre „Upraviť“. Klient bez riadku `clients`
 * dostane prázdne dáta — riadok sa založí až uložením vlastného jedálnička.
 */
export async function getPortalNutrition(viewPlanId?: string | null): Promise<PortalNutritionResult> {
  const L = await portalLabels();
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await getUser();
    if (!user) return { state: "error", message: await tErr("portal.sessionExpired") };

    const { client, error: clientErr } = await getLinkedClient(user.id);
    if (clientErr) return { state: "error", message: await dbErr(clientErr, "data") };

    // Šablóny patria používateľovi (meal_templates.trainer_id = vlastník), nie riadku clients.
    const templatesQuery = supabase
      .from("meal_templates")
      .select("id, name, meal_template_days(day_number, name, meals)")
      .eq("trainer_id", user.id)
      .order("created_at", { ascending: false })
      .order("day_number", { referencedTable: "meal_template_days", ascending: true });

    if (!client) {
      const { data: tplRows } = await templatesQuery;
      return { state: "ok", data: { ...EMPTY_NUTRITION, templates: toMealTemplates(tplRows), draftOwner: user.id } };
    }

    const [
      { data: profile, error: profileErr },
      { data: planRows, error: planErr },
      { data: activeRow, error: activeErr },
      { data: tplRows, error: tplErr },
      ownRes,
      { data: bodyRow },
    ] = await Promise.all([
      supabase
        .from("nutrition_profiles")
        .select(`${MACRO_COLS}, trainer_id, sex, age, weight_kg, height_cm, activity_level, goal`)
        .eq("client_id", client.id)
        .maybeSingle(),
      // Dni jedálničkov embedom (predtým ďalší round-trip až po pláne). Koncept vidí len
      // tréner (0044) — klient len zverejnené, aj vlastné (tie majú published default true).
      supabase
        .from("meal_plans")
        .select("id, name, trainer_id, meal_days(id, name, meals, day_number)")
        .eq("client_id", client.id)
        .eq("published", true)
        .order("created_at", { ascending: false })
        .order("day_number", { referencedTable: "meal_days", ascending: true }),
      // samostatne (nie v MY_CLIENT_COLUMNS) — pred migráciou 0067 stĺpec chýba a celý
      // portál by inak padol; tu sa len vráti chyba a platí „najnovší“
      supabase.from("clients").select("active_meal_plan_id").eq("id", client.id).maybeSingle(),
      templatesQuery,
      // vlastné makrá klienta (0089) — pred migráciou tabuľka chýba → žiadne vlastné makrá
      supabase.from("client_macro_goals").select(`active, ${MACRO_COLS}, sex, age, weight_kg, height_cm, activity_level, goal`).eq("client_id", client.id).maybeSingle(),
      supabase.from("clients").select("age, weight_kg, height_cm").eq("id", client.id).maybeSingle(),
    ]);
    if (profileErr) return { state: "error", message: await dbErr(profileErr, "data") };
    if (ownRes.error && !isMissingMacroTable(ownRes.error)) console.error("getPortalNutrition own macros:", ownRes.error.message);
    if (planErr) return { state: "error", message: await dbErr(planErr, "data") };
    if (activeErr && !isMissingColumn(activeErr)) console.error("getPortalNutrition active:", activeErr.message);
    // Šablóny sú doplnok — ich chyba nezhodí sekciu Strava, len sa nezobrazia.
    if (tplErr) console.error("getPortalNutrition templates:", tplErr.message);

    const own = ownRes.error ? null : (ownRes.data as unknown as (OwnMacroRow & MacroInputRow) | null);
    const trainerRow = profile as unknown as (MacroRow & Partial<MacroInputRow> & { trainer_id?: string | null }) | null;
    const picked = pickMacroTarget(own, trainerRow);
    const macroGoal: PortalMacroGoal | null = picked
      ? {
          source: picked.source,
          // trénerov cieľ po odpojení (trainer_id null, 0089) — klient ho ďalej používa, ale už nie je „od trénera“
          formerTrainer: picked.source === "trainer" && trainerRow?.trainer_id == null,
          bmr: picked.bmr,
          tdee: picked.tdee,
          caloriesTarget: picked.caloriesTarget,
          proteinG: picked.proteinG,
          carbsG: picked.carbsG,
          fatG: picked.fatG,
        }
      : null;
    const macroSetup: PortalMacroSetup = {
      own: own ? { ...toMacroValues(own), active: own.active, inputs: toMacroInputs(own) } : null,
      trainer: trainerRow ? { ...toMacroValues(trainerRow), inputs: trainerRow.sex ? toMacroInputs(trainerRow as MacroInputRow) : null } : null,
      defaults: {
        age: bodyRow?.age != null ? Number(bodyRow.age) : null,
        weightKg: bodyRow?.weight_kg != null ? Number(bodyRow.weight_kg) : null,
        heightCm: bodyRow?.height_cm != null ? Number(bodyRow.height_cm) : null,
      },
    };

    const planList = (planRows ?? []) as { id: string; name: string; trainer_id: string | null; meal_days: MealDayRow[] | null }[];
    const activeChoice = activeErr ? null : ((activeRow as { active_meal_plan_id?: string | null } | null)?.active_meal_plan_id ?? null);
    // `?plan=<id>` z odkazu zvončeka (viď NutritionSection) — zobrazí tento zverejnený jedálniček, aktívny sa NEMENÍ
    // (rovnako ako ?plan= v Tréningu); neznámy / cudzí / nezverejnený id sa ticho ignoruje.
    const viewId = viewPlanId && planList.some((p) => p.id === viewPlanId) ? viewPlanId : null;
    const activeId = viewId ?? resolveActivePlanId(activeChoice, planList);
    const plan = planList.find((p) => p.id === activeId) ?? null;

    const plans: PortalMealPlanOption[] = planList.map((p) => ({
      id: p.id,
      name: p.name,
      source: p.trainer_id ? "trainer" : "client",
      dayCount: (p.meal_days ?? []).length,
    }));

    let mealDays: PortalMealDay[] = [];
    let editableDays: EditableMealDay[] | null = null;

    if (plan) {
      const dayRows = plan.meal_days ?? [];
      // snapshoty receptov v položkách: fotky sa podpisujú naraz (zmazaná fotka = bez URL, karta ju ticho vynechá)
      const snapUrls = await signRecipeImages(dayRows.flatMap((d) => mealRows(d.meals).map((e) => parseRecipeSnapshot(e.recipe_snapshot)?.image_path)));

      mealDays = dayRows.map((d) => {
        const entries = mealRows(d.meals);
        const scaled = entries.map((e) => ({
          entry: e,
          macros: scaleFoodMacros(
            {
              kcal_100g: e.kcal_100g ?? 0,
              protein_100g: e.protein_100g ?? 0,
              carbs_100g: e.carbs_100g ?? 0,
              fat_100g: e.fat_100g ?? 0,
            },
            e.grams ?? 0,
          ),
        }));

        const groups: PortalMealGroup[] = MEAL_SLOT_ORDER.map((slot) => {
          const items = scaled.filter(({ entry }) => entry.meal_slot === slot);
          const mealEntries: PortalMealEntry[] = items.map(({ entry, macros }) => ({
            name: entry.food_name ?? "Potravina",
            grams: entry.grams ?? 0,
            portionUnit: isPortionUnit(entry.portion_unit) ? entry.portion_unit : null,
            portionQty: typeof entry.portion_qty === "number" ? entry.portion_qty : null,
            portionBase: entry.portion_base === "ml" ? ("ml" as const) : null,
            kcal: macros.kcal,
            proteinG: macros.proteinG,
            carbsG: macros.carbsG,
            fatG: macros.fatG,
            ...(typeof entry.recipe_id === "string" && entry.recipe_id
              ? {
                  recipeId: entry.recipe_id,
                  recipeServings: typeof entry.recipe_servings === "number" ? entry.recipe_servings : null,
                  recipeCard: (() => {
                    const snap = parseRecipeSnapshot(entry.recipe_snapshot);
                    return snap ? snapshotToPortalRecipe(entry.recipe_id as string, snap, snapUrls) : null;
                  })(),
                  slot,
                  macros100g: {
                    kcal: Number(entry.kcal_100g) || 0,
                    protein: Number(entry.protein_100g) || 0,
                    carbs: Number(entry.carbs_100g) || 0,
                    fat: Number(entry.fat_100g) || 0,
                  },
                }
              : {}),
          }));
          return { slotLabel: L.tl(`mealSlot.${slot}`), entries: mealEntries };
        }).filter((g) => g.entries.length > 0);

        const totalKcal = sumMacros(scaled.map(({ macros }) => macros)).kcal;

        return { id: d.id, name: d.name, groups, totalKcal };
      });

      if (!plan.trainer_id) {
        editableDays = dayRows.map((d) => ({ id: d.id, name: d.name, meals: mealRows(d.meals).map(toEditableEntry) }));
      }
    }

    const data: PortalNutritionData = {
      macroGoal,
      macroSetup,
      mealPlanId: plan?.id ?? null,
      mealPlanName: plan?.name ?? null,
      mealDays,
      plans,
      activeSource: plan ? (plan.trainer_id ? "trainer" : "client") : null,
      editableDays,
      templates: toMealTemplates(tplRows),
      draftOwner: user.id,
      recipes: await loadPlanRecipes(supabase, mealDays, plan?.trainer_id ?? null),
    };
    return { state: "ok", data };
  } catch (err) {
    return { state: "error", message: err instanceof Error ? err.message : await tErr("portal.unknownLoad") };
  }
}

/**
 * Recepty z aktívneho jedálnička (karta receptu v Strave, 0094): čítanie pod RLS klienta (recept v jeho zverejnenom
 * jedálničku alebo zdieľaný trénerom), fotky podpísané na serveri. Chyba (tabuľka ešte nie je, výpadok) = žiadne recepty —
 * položky jedálnička ostávajú normálne (makrá sú snapshot v nich).
 */
async function loadPlanRecipes(
  supabase: Awaited<ReturnType<typeof createClient>>,
  days: PortalMealDay[],
  trainerId: string | null,
): Promise<Record<string, PortalRecipe>> {
  // položky so snapshotom (recipeCard) živý recept nepotrebujú — ostáva len pre staré položky bez snapshotu
  const ids = [...new Set(days.flatMap((d) => d.groups.flatMap((g) => g.entries.flatMap((e) => (e.recipeId && !e.recipeCard ? [e.recipeId] : [])))))];
  if (ids.length === 0 || !trainerId) return {};
  try {
    // image_credit (0096) — pred migráciou stĺpec neexistuje, vtedy sa načíta bez neho
    const base: string = "id, name, description, instructions, servings, prep_minutes, image_path, ingredients";
    const withCredit: string = `${base}, image_credit`;
    let res = await supabase.from("recipes").select(withCredit).in("id", ids).eq("trainer_id", trainerId);
    if (res.error && isMissingColumn(res.error)) res = await supabase.from("recipes").select(base).in("id", ids).eq("trainer_id", trainerId);
    const { data, error } = res;
    if (error || !data) {
      if (error) console.error("getPortalNutrition recipes:", error.message);
      return {};
    }
    const rows = data as unknown as Pick<RecipeRow, "id" | "name" | "description" | "instructions" | "servings" | "prep_minutes" | "image_path" | "ingredients" | "image_credit">[];
    const urls = await signRecipeImages(rows.map((r) => r.image_path));
    const out: Record<string, PortalRecipe> = {};
    for (const r of rows) {
      out[r.id] = {
        id: r.id,
        name: r.name,
        servings: r.servings,
        prepMinutes: r.prep_minutes,
        description: r.description,
        steps: splitSteps(r.instructions),
        ingredients: parseIngredients(r.ingredients).map((i) => ({
          name: i.food_name,
          grams: i.grams,
          portionUnit: i.portion_unit ?? null,
          portionQty: i.portion_qty ?? null,
          portionBase: i.portion_base ?? null,
        })),
        imageUrl: r.image_path ? (urls.get(r.image_path) ?? null) : null,
        imageCredit: r.image_path && urls.has(r.image_path) ? parseImageCredit(r.image_credit) : null,
      };
    }
    return out;
  } catch (err) {
    console.error("getPortalNutrition recipes:", err instanceof Error ? err.message : err);
    return {};
  }
}

function toMealTemplates(rows: unknown): PortalMealTemplate[] {
  return ((rows ?? []) as { id: string; name: string; meal_template_days: { name: string; meals: unknown }[] | null }[]).map((t) => ({
    id: t.id,
    name: t.name,
    days: (t.meal_template_days ?? []).map((d) => ({ id: null, name: d.name, meals: mealRows(d.meals).map(toEditableEntry) })),
  }));
}

type FoodLogRow = {
  id: string;
  meal_slot: MealSlot;
  food_name: string;
  grams: number;
  /** 0066 — chýba, kým migrácia nie je spustená */
  portion_unit?: string | null;
  portion_qty?: number | null;
  portion_base?: string | null;
  kcal_100g: number;
  protein_100g: number;
  carbs_100g: number;
  fat_100g: number;
};


/**
 * Denník — čo klient zjedol v zobrazený deň, oproti makro cieľu. Zápis:
 * app/portal/actions.ts (addFoodLogAction / removeFoodLogAction). Potraviny na
 * pridanie hľadá panel AddFoodSheet sám (značky online, skener čiarových kódov).
 */
export async function getPortalFoodDiary(requestedDate?: string): Promise<PortalDiaryResult> {
  const L = await portalLabels();
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await getUser();
    if (!user) return { state: "error", message: await tErr("portal.sessionExpired") };

    const { client, firstName, error: clientErr } = await getLinkedClient(user.id);
    if (clientErr) return { state: "error", message: await dbErr(clientErr, "data") };
    if (!client) return { state: "unlinked", firstName };

    const { isoDate: todayIso } = todayInTz();
    // Zobrazený deň — dnešok, alebo klientom zvolený deň v povolenom rozsahu (?date=).
    const isoDate = validDiaryDate(requestedDate, todayIso) ?? todayIso;

    const loadLogs = async () => {
      const cols = "id, meal_slot, food_name, grams, kcal_100g, protein_100g, carbs_100g, fat_100g";
      const query = (select: string) =>
        supabase.from("food_logs").select(select).eq("client_id", client.id).eq("eaten_on", isoDate).order("created_at", { ascending: true });
      const res = await query(`${cols}, portion_unit, portion_qty, portion_base`);
      // portion_* vznikne až migráciou 0066 — pred ňou denník načítame bez nich (len gramy)
      return res.error ? await query(cols) : res;
    };
    const [{ data: profile, error: profileErr }, { data: logRows, error: logErr }] = await Promise.all([
      loadMacroTarget(supabase, client.id).then((data) => ({ data, error: null })),
      loadLogs(),
    ]);

    if (profileErr) return { state: "error", message: await dbErr(profileErr, "data") };
    if (logErr) return { state: "error", message: await dbErr(logErr, "data") };

    // efektívny cieľ: vlastné makrá klienta (ak sú aktívne), inak trénerove
    const goal: PortalMacroGoal | null = profile;

    // ---------- dnešné záznamy → skupiny podľa jedla dňa + súčty ----------
    const scaled = ((logRows ?? []) as unknown as FoodLogRow[]).map((r) => ({
      row: r,
      macros: scaleFoodMacros(
        {
          kcal_100g: r.kcal_100g,
          protein_100g: r.protein_100g,
          carbs_100g: r.carbs_100g,
          fat_100g: r.fat_100g,
        },
        r.grams,
      ),
    }));

    const groups: PortalDiaryGroup[] = MEAL_SLOT_ORDER.map((slot) => {
      const items = scaled.filter(({ row }) => row.meal_slot === slot);
      const entries: PortalDiaryEntry[] = items.map(({ row, macros }) => ({
        id: row.id,
        slot,
        name: row.food_name,
        grams: row.grams,
        portionUnit: isPortionUnit(row.portion_unit) ? row.portion_unit : null,
        portionQty: row.portion_qty == null ? null : Number(row.portion_qty),
        portionBase: row.portion_base === "ml" ? ("ml" as const) : null,
        kcal: macros.kcal,
        proteinG: macros.proteinG,
        carbsG: macros.carbsG,
        fatG: macros.fatG,
      }));
      return {
        slot,
        slotLabel: L.tl(`mealSlot.${slot}`),
        entries,
        kcal: sumMacros(items.map(({ macros }) => macros)).kcal,
      };
    }).filter((g) => g.entries.length > 0);

    const totals = sumMacros(scaled.map(({ macros }) => macros));

    const data: PortalDiaryData = {
      today: todayIso,
      date: isoDate,
      goal,
      groups,
      totals,
    };
    return { state: "ok", data };
  } catch (err) {
    return { state: "error", message: err instanceof Error ? err.message : await tErr("portal.unknownLoad") };
  }
}

/**
 * Chat klienta s trénerom — jedno vlákno na klienta. Pri načítaní označí správy
 * od trénera ako prečítané (RPC mark_messages_read). Refresh-based: ChatThread
 * polluje router.refresh(), Server Actions revalidujú /portal/chat.
 */
export async function getPortalChat(): Promise<PortalChatResult> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await getUser();
    if (!user) return { state: "error", message: await tErr("portal.sessionExpired") };

    const { client, firstName, error: clientErr } = await getLinkedClient(user.id);
    if (clientErr) return { state: "error", message: await dbErr(clientErr, "data") };
    if (!client) return { state: "unlinked", firstName };
    // Bez trénera nie je s kým chatovať — po napojení sem príde systémová správa
    // "tréner ťa pridal" a klient uvidí normálne vlákno (feature/registracia-update).
    if (!client.trainer_id) return { state: "no_trainer", firstName };

    // Označenie prečítaného rieši markClientChatSeenAction (mount / focus), nie render.
    // Meno trénera už prišlo embedom s klientom (getMyClient) — predtým ďalšie dva
    // dopyty (znova clients.trainer_id, potom profil) po správach.
    const { data: rows, error: msgErr } = await supabase
      .from("messages")
      .select("id, sender, body, created_at")
      .eq("client_id", client.id)
      // POSLEDNÝCH 300 (zostupne + otočiť nižšie) — vzostupne s limitom by vrátilo
      // prvých 300 a pri dlhšej spolupráci by sa nové správy prestali zobrazovať.
      .order("created_at", { ascending: false })
      .limit(300);

    if (msgErr) return { state: "error", message: await dbErr(msgErr, "data") };

    const messages: PortalChatMessage[] = [...(rows ?? [])].reverse().map((m) => ({
      id: m.id,
      sender: m.sender as "trainer" | "client" | "system",
      body: m.body,
      createdAt: m.created_at,
    }));

    const trainerName = firstNameOf((client.trainer as unknown as { full_name: string | null } | null)?.full_name);

    const data: PortalChatData = { messages, trainerName, cooperationEnded: Boolean(client.ended_at) };
    return { state: "ok", data };
  } catch (err) {
    return { state: "error", message: err instanceof Error ? err.message : await tErr("portal.unknownLoad") };
  }
}

/**
 * AI Kouč (AI blok, Krok 4b) — história AI chatu klienta. Dostupné len klientom
 * s prideleným trénerom (self-klienti "no_trainer", dohodnuté vopred — bez
 * trénera by eskalácia pri zdravotnej téme nemala kam ísť). Konverzácia sa
 * lazy zakladá až pri prvej odoslanej správe (app/portal/ai-kouc/actions.ts),
 * takže tu jej neexistencia nie je chyba — len prázdny zoznam správ.
 */
export async function getPortalAiChat(): Promise<PortalAiChatResult> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await getUser();
    if (!user) return { state: "error", message: await tErr("portal.sessionExpired") };

    const { client, firstName, error: clientErr } = await getLinkedClient(user.id);
    if (clientErr) return { state: "error", message: await dbErr(clientErr, "data") };
    if (!client) return { state: "unlinked", firstName };
    if (!client.trainer_id) return { state: "no_trainer" };
    // AI Kouč klienta je súčasťou tarify trénera (Pro/Business) — viď lib/billing
    if (!(await trainerAllowsCoach(client.trainer_id))) return { state: "coach_locked" };

    // Správy cez konverzáciu klienta jedným dopytom (predtým konverzácia → správy
    // za sebou). Konverzácia sa zakladá až pri prvej správe — bez nej je výsledok [].
    const { data: rows, error: msgErr } = await supabase
      .from("ai_messages")
      .select("id, role, content, escalated, exercise_refs, created_at, ai_conversations!inner(client_id)")
      .eq("ai_conversations.client_id", client.id)
      // posledných 300, nie prvých — viď getPortalChat
      .order("created_at", { ascending: false })
      .limit(300);
    if (msgErr) return { state: "error", message: await dbErr(msgErr, "data") };

    const locale = await getUserLocale();
    const messages: PortalAiChatMessage[] = [...(rows ?? [])].reverse().map((m) => ({
      id: m.id,
      role: m.role as "user" | "assistant",
      // staršie odpovede sa uložili ešte s markdownom (pred stripMarkdown v chat.ts)
      // správa, ktorou sa Kouč ozval sám (cron, 0100), je v DB po slovensky — preloží sa pri čítaní
      body: m.role === "assistant" ? localizeSystemMessage(stripMarkdown(m.content), locale) : m.content,
      createdAt: m.created_at,
      escalated: m.escalated ?? false,
      ...splitExerciseRefs(m.exercise_refs),
    }));

    const data: PortalAiChatData = { messages };
    return { state: "ok", data };
  } catch (err) {
    return { state: "error", message: err instanceof Error ? err.message : await tErr("portal.unknownLoad") };
  }
}
