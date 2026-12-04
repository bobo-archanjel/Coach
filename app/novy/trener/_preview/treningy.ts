// i18n-ignore-file: DEV náhľad (vymyslené dáta)
import { compareLog } from "@/lib/workouts/completed";
import { buildPlanReview } from "@/lib/portal/planReview";
import type { BuilderData, BuilderDay, ClientOption, DoneDayView, LibItem, PlanListItem, ReportData, TemplateItem, WorkoutExerciseEntry } from "../treningy/_ui/types";

export const PREVIEW_CLIENTS: ClientOption[] = [
  { id: "c1", full_name: "Ján Novák", sex: "muz" },
  { id: "c2", full_name: "Lucia Kováčová", sex: "zena" },
  { id: "c3", full_name: "Marek Hudák", sex: "muz" },
  { id: "c4", full_name: "Zuzana Baková", sex: "zena" },
];

export const PREVIEW_PLANS: PlanListItem[] = [
  { id: "p1", name: "Hypertrofia — 4 dni", clientId: "c1", clientName: "Ján Novák", status: "live", dayCount: 4, exerciseCount: 14, completedDays: 2, createdAt: "2026-11-02" },
  { id: "p2", name: "Chudnutie — celé telo", clientId: "c2", clientName: "Lucia Kováčová", status: "draft", dayCount: 3, exerciseCount: 12, completedDays: 0, createdAt: "2026-11-20" },
  { id: "p3", name: "Silový základ", clientId: "c3", clientName: "Marek Hudák", status: "done", dayCount: 3, exerciseCount: 9, completedDays: 3, createdAt: "2026-09-14" },
  { id: "p4", name: "Zadok a nohy", clientId: "c4", clientName: "Zuzana Baková", status: "live", dayCount: 3, exerciseCount: 11, completedDays: 1, createdAt: "2026-10-21" },
  { id: "p5", name: "Obnova po pauze", clientId: "c1", clientName: "Ján Novák", status: "draft", dayCount: 2, exerciseCount: 6, completedDays: 0, createdAt: "2026-12-01" },
];

function entry(i: number, name: string, over: Partial<WorkoutExerciseEntry> = {}): WorkoutExerciseEntry {
  return { entry_id: `p${i}`, exercise_id: `x${i}`, exercise_name: name, sets: 3, reps: "8-10", load_kg: i % 2 ? 40 : null, tempo: null, rest_seconds: 90, superset: null, ...over };
}

export const PREVIEW_DAYS: BuilderDay[] = [
  {
    id: "d1",
    day_number: 1,
    name: "Deň 1 — Tlak (hrudník, ramená, triceps)",
    exercises: [
      entry(0, "Bench press", { sets: 4, reps: "6-8", load_kg: 80, rest_seconds: 120, tempo: "pomaly dole, pauza na hrudi" }),
      entry(1, "Tlaky nad hlavu", { load_kg: 40 }),
      entry(2, "Rozpažky s jednoručkami", { superset: "ss1", load_kg: 14, reps: "12", rest_seconds: null }),
      entry(3, "Francúzsky tlak", { superset: "ss1", load_kg: 25, reps: "10-12" }),
      entry(4, "Tlak na hrudník na stroji", { load_kg: null }),
      entry(5, "Plank", { sets: 3, reps: "60 s", load_kg: null, rest_seconds: 60 }),
    ],
  },
  { id: "d2", day_number: 2, name: "Deň 2 — Nohy a spodný chrbát", exercises: [entry(10, "Drep s veľkou činkou", { sets: 5, reps: "5", load_kg: 100 }), entry(11, "Rumunský mŕtvy ťah"), entry(12, "Výpady")] },
  { id: "d3", day_number: 3, name: "Deň 3 — Ťah (chrbát, biceps)", exercises: [entry(20, "Zhyby", { load_kg: null }), entry(21, "Veslovanie v predklone", { load_kg: 40 }), entry(22, "Bicepsový zdvih")] },
  { id: "d4", day_number: 4, name: "Deň 4 — Horná časť a core", exercises: [entry(30, "Plank", { reps: "45 s" }), entry(31, "Mŕtvy ťah")] },
];

const sets = (e: WorkoutExerciseEntry, reps: number[]) => ({ entryId: e.entry_id, name: e.exercise_name, sets: reps.map((r) => ({ reps: r, weight: e.load_kg })) });

function done(day: BuilderDay, iso: string, rpe: number, note: string | null, logged: ReturnType<typeof sets>[]): DoneDayView {
  return { logId: `log-${day.id}`, completedAt: iso, compare: compareLog({ exercises: day.exercises }, logged), rpe, note, editedAt: null };
}

export const PREVIEW_DONE: Record<string, DoneDayView> = {
  d3: done(PREVIEW_DAYS[2], "2026-11-16T17:30:00Z", 8, "Zhyby v poslednej sérii už s gumou.", [
    { entryId: "p20", name: "Zhyby", sets: [{ reps: 10, weight: null }, { reps: 8, weight: null }, { reps: 7, weight: null }] },
    { entryId: "p21", name: "Veslovanie v predklone", sets: [{ reps: 9, weight: 40 }, { reps: 8, weight: 42.5 }] },
  ]),
};

const ALL_DONE: Record<string, DoneDayView> = Object.fromEntries(
  PREVIEW_DAYS.map((d, i) => [d.id, PREVIEW_DONE[d.id] ?? done(d, `2026-11-${10 + i * 2}T17:30:00Z`, 7, null, d.exercises.map((e) => sets(e, [10, 9, 8])))]),
);

export const PREVIEW_LIBRARY: LibItem[] = [
  ["Barbell Hip Thrust", "Hip thrust s činkou", "zadok", "barbell"],
  ["Farmer's Walk", "Farmárska chôdza", "predlaktia", "dumbbell"],
  ["Lat Pulldown", "Sťahovanie kladky k hrudi", "chrbát", "plna_posilnovna"],
  ["Dumbbell Curl", "Bicepsový zdvih", "ruky", "domace_vybavenie"],
  ["Push-up", "Kliky", "hrudník", "len_telo"],
  ["Goblet Squat", "Drep s kettlebellom", "nohy", "domace_vybavenie"],
  ["Cable Row", "Veslovanie na kladke", "chrbát", "plna_posilnovna"],
  ["Lateral Raise", "Upažovanie", "ramená", "domace_vybavenie"],
  ["Crunch", "Skracovačky", "brucho", "len_telo"],
  ["Leg Press", "Tlak nohami", "nohy", "plna_posilnovna"],
  ["Triceps Pushdown", "Triceps na kladke", "ruky", "plna_posilnovna"],
  ["Incline Bench Press", "Tlak na šikmej lavici", "hrudník", "plna_posilnovna"],
].map(([name, nameSk, muscle, equipment], i) => ({ id: `lib${i}`, name, nameSk, muscle, img: null, equipment }));

function head(over: Partial<BuilderData["head"]> = {}): BuilderData["head"] {
  return { id: "p1", name: "Hypertrofia — 4 dni", clientId: "c1", clientName: "Ján Novák", published: false, locked: false, pending: false, hasCompleted: false, recipients: [{ clientId: "c3", name: "Marek Hudák" }], ...over };
}

export function previewBuilder(kind: string): BuilderData {
  const base = { library: PREVIEW_LIBRARY, dayAliases: {} };
  if (kind === "empty") return { ...base, head: head({ recipients: [] }), days: [], doneDays: {} };
  if (kind === "live") return { ...base, head: head({ published: true, hasCompleted: true, recipients: [] }), days: PREVIEW_DAYS, doneDays: PREVIEW_DONE };
  if (kind === "pending") return { ...base, head: head({ published: true, pending: true, hasCompleted: true, recipients: [] }), days: PREVIEW_DAYS, doneDays: PREVIEW_DONE };
  if (kind === "done") return { ...base, head: head({ published: true, locked: true, hasCompleted: true, recipients: [] }), days: PREVIEW_DAYS, doneDays: ALL_DONE };
  return { ...base, head: head(), days: PREVIEW_DAYS, doneDays: {} };
}

export function previewReport(): ReportData {
  const review = buildPlanReview({
    days: PREVIEW_DAYS,
    logs: [
      { id: "old", dayId: null, performedOn: "2026-10-20", completedAt: null, rpe: null, note: null, entries: [{ entryId: "old", name: "Tlaky nad hlavu", sets: [{ reps: 10, weight: 35 }] }], planSnapshot: null },
      ...PREVIEW_DAYS.map((d, i) => ({
        id: `log-${d.id}`,
        dayId: d.id,
        performedOn: `2026-11-${10 + i * 2}`,
        completedAt: null,
        rpe: 7,
        note: null,
        entries: d.exercises.map((e) => sets(e, [10, 9, 8])),
        planSnapshot: { exercises: d.exercises },
      })),
    ],
    nameOf: (_id, name) => name,
  });
  return {
    head: { id: "p1", name: "Hypertrofia — 4 dni", clientId: "c1", clientName: "Ján Novák" },
    review,
    days: PREVIEW_DAYS.map((d, i) => ({ id: d.id, name: d.name, exerciseCount: d.exercises.length, done: i < 3 ? ALL_DONE[d.id] : null })),
    allDone: false,
    doneCount: 3,
    progressionDays: [],
  };
}

export const PREVIEW_TEMPLATES: { workout: TemplateItem[]; meal: TemplateItem[] } = {
  workout: [
    { id: "t1", name: "Push / Pull / Legs", days: [{ name: "Push", items: ["Bench press", "Tlaky nad hlavu", "Francúzsky tlak"] }, { name: "Pull", items: ["Zhyby", "Veslovanie v predklone", "Bicepsový zdvih"] }, { name: "Legs", items: ["Drep", "Rumunský mŕtvy ťah", "Výpady", "Lýtka"] }] },
    { id: "t2", name: "Celé telo 3×", days: [{ name: "Celé telo A", items: ["Drep", "Bench press", "Veslovanie"] }, { name: "Celé telo B", items: ["Mŕtvy ťah", "Tlaky nad hlavu", "Zhyby"] }] },
    { id: "t3", name: "Domáci minimalizmus", days: [{ name: "Doma", items: ["Kliky", "Drep s vlastnou váhou", "Plank"] }] },
  ],
  meal: [
    { id: "m1", name: "Redukcia 1 800 kcal", days: [{ name: "Deň A", items: ["Ovsená kaša 60 g", "Kuracie prsia 150 g", "Ryža 70 g"] }, { name: "Deň B", items: ["Vajíčka 3 ks", "Losos 150 g", "Zemiaky 200 g"] }] },
    { id: "m2", name: "Naberanie 2 800 kcal", days: [{ name: "Deň A", items: ["Ovsená kaša 100 g", "Hovädzie 180 g", "Cestoviny 120 g"] }] },
  ],
};
