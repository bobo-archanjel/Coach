// i18n-ignore-file: DEV náhľad (vymyslené dáta)
import type { AnalyticsData, ChallengesData, LeadFull, LeadRow } from "../_data-ostatne/ostatne";

const ago = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const dayAgo = (n: number) => ago(n).slice(0, 10);
const ahead = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

export const PREVIEW_LEADS: LeadRow[] = [
  { id: "l1", name: "Lucia Horváthová", email: "lucia@example.com", goal: "weight_loss", status: "new", created_at: ago(0.2), service_name: "Online vedenie" },
  { id: "l2", name: "Tomáš Kováč", email: "tomas@example.com", goal: "muscle_gain", status: "new", created_at: ago(1) },
  { id: "l3", name: "Eva Malá", email: "eva@example.com", goal: "health", status: "contacted", created_at: ago(3), service_name: "Osobný tréning" },
  { id: "l4", name: "Martin Sloboda", email: "martin@example.com", goal: "fitness", status: "invited", created_at: ago(8) },
  { id: "l5", name: "Zuzana Bielik", email: "zuzana@example.com", goal: "other", status: "closed", created_at: ago(20) },
];

export const PREVIEW_LEAD: LeadFull = {
  ...PREVIEW_LEADS[0],
  phone: "+421 900 123 456",
  experience: "beginner",
  availability: "Pondelok a štvrtok večer",
  message: "Ahoj, po tehotenstve sa chcem vrátiť do formy a naučiť sa správne cvičiť. Zaujíma ma online vedenie s jedálničkom.",
  notes: "",
  consent_version: "2026-01",
  consent_at: ago(0.2),
  invited_at: null,
};

export const PREVIEW_CHALLENGES: ChallengesData = {
  challenges: [
    {
      id: "c1",
      name: "Január v pohybe",
      description: "Osem tréningov za mesiac.",
      metric: "workouts",
      target: 8,
      startsOn: dayAgo(12),
      endsOn: ahead(16),
      countsFrom: ago(12),
      allClients: true,
      status: "active",
      phase: "active",
      participants: [
        { clientId: "c1", name: "Jana Nováková", value: 6, fraction: 0.75, done: false, completedAt: null },
        { clientId: "c2", name: "Peter Horváth", value: 8, fraction: 1, done: true, completedAt: ago(1) },
        { clientId: "c3", name: "Marek Kováč", value: 2, fraction: 0.25, done: false, completedAt: null },
      ],
      doneCount: 1,
    },
    { id: "c2", name: "Vianočný reštart", description: "", metric: "food_days", target: 14, startsOn: dayAgo(60), endsOn: dayAgo(32), countsFrom: ago(60), allClients: true, status: "ended", phase: "over", participants: [], doneCount: 0 },
  ],
  clients: [
    { id: "c1", full_name: "Jana Nováková" },
    { id: "c2", full_name: "Peter Horváth" },
    { id: "c3", full_name: "Marek Kováč" },
  ],
  today: dayAgo(0),
  defaultEnd: ahead(27),
  maxActive: 20,
  allowedTypes: ["workouts", "food_days", "streak_weeks", "prs", "volume_kg"],
  canSelectClients: true,
  limited: false,
};

const row = (n30: number | null, t30: number, plan: number | null, last: number | null, w: number | null, d: number | null) => ({
  nutritionPct30: n30, nutritionPct90: n30, trainingPct30: t30, trainingPct90: t30, planCompletionPct30: plan, lastTrainedOn: last === null ? null : dayAgo(last), latestWeightKg: w, weightDeltaKg: d,
});

export const PREVIEW_ANALYTICS: AnalyticsData = {
  clients: [{ id: "a1", name: "Oto" }, { id: "a2", name: "Petra" }, { id: "a3", name: "Viktor" }, { id: "a4", name: "Braňo" }, { id: "a5", name: "Nina" }],
  rows: [
    { id: "a1", name: "Ohrozený Oto", data: row(20, 13, 41, 9, 91.2, 1.4) },
    { id: "a5", name: "Nováčik Nina", data: row(null, 0, null, null, null, null) },
    { id: "a2", name: "Priemerná Petra", data: row(55, 50, 64, 2, 78.4, -0.6) },
    { id: "a4", name: "Bez cieľa Braňo", data: row(null, 70, null, 3, null, null) },
    { id: "a3", name: "Vzorový Viktor", data: row(90, 93, 88, 0, 82.1, -2.3) },
  ],
  prs: [
    { clientId: "a3", client: "Vzorový Viktor", exercise: "Drep s veľkou činkou", weight: 105, reps: 5, on: dayAgo(2) },
    { clientId: "a2", client: "Priemerná Petra", exercise: "Mŕtvy ťah", weight: 120, reps: 3, on: dayAgo(5) },
  ],
  insights: [
    { topic: "koleno", label: "bolesť/nepohodlie v kolene", clientCount: 5 },
    { topic: "motivácia", label: "pokles motivácie", clientCount: 3 },
  ],
  aiSummaries: true,
  failed: false,
};

export const PREVIEW_ROSTER_SUMMARY =
  "Portfólio je zmiešané — traja z piatich klientov držia tempo, dvaja potrebujú zásah. Zameraj sa na Ota: tréning aj strava sú dlhodobo pod 25 % a váha za 90 dní stúpla o 1,4 kg. Nina za mesiac neodcvičila ani jeden tréning, over, či má aktívny plán.";
