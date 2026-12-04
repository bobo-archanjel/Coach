// i18n-ignore-file: DEV náhľad (vymyslené dáta)
import type { ClientDetail } from "../_data/klient";

const d = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const ymd = (n: number) => d(n).slice(0, 10);

/** Dev náhľad detailu klienta (?preview=1). */
export const PREVIEW_DETAIL: ClientDetail = {
  client: { id: "p1", fullName: "Ján Novák", goal: "Naberanie svalov", since: d(120), age: 32, weightKg: 84.5, heightCm: 181, endedAt: null, deletionRequestedAt: null, deletionRequestedBy: null, hasAccount: true },
  plans: [
    { id: "pl1", name: "Sila 4 dni", published: true, isActive: true, allDone: false, completed: 2, total: 4, hasCompleted: true, days: [{ id: "d1", name: "Hrudník a triceps", done: true }, { id: "d2", name: "Chrbát a biceps", done: true }, { id: "d3", name: "Nohy", done: false }, { id: "d4", name: "Ramená", done: false }] },
    { id: "pl2", name: "Jesenná forma", published: true, isActive: false, allDone: true, completed: 3, total: 3, hasCompleted: true, days: [{ id: "d5", name: "Celé telo A", done: true }, { id: "d6", name: "Celé telo B", done: true }, { id: "d7", name: "Celé telo C", done: true }] },
    { id: "pl3", name: "Zimný objem", published: false, isActive: false, allDone: false, completed: 0, total: 5, hasCompleted: false, days: [] },
  ],
  history: [
    { logId: "l1", planName: "Sila 4 dni", dayName: "Chrbát a biceps", completedAt: d(1), rpe: 8, note: "Dobrý tréning, ťah išiel ľahko.", commentsAvailable: true, comment: "Super, pridaj nabudúce 2,5 kg.", exercises: [{ name: "Mŕtvy ťah", status: "planned", rows: [{ index: 1, plannedReps: "5", plannedLoad: 120, reps: 5, weight: 120 }, { index: 2, plannedReps: "5", plannedLoad: 120, reps: 5, weight: 122.5 }] }, { name: "Zhyby", status: "extra", rows: [{ index: 1, plannedReps: null, plannedLoad: null, reps: 8, weight: 0 }] }] },
    { logId: "l2", planName: "Sila 4 dni", dayName: "Hrudník a triceps", completedAt: d(3), rpe: 7, note: null, commentsAvailable: true, comment: null, exercises: [{ name: "Bench press", status: "planned", rows: [{ index: 1, plannedReps: "6", plannedLoad: 80, reps: 6, weight: 80 }] }] },
  ],
  nutrition: { sex: "muz", age: 32, weight_kg: 84.5, height_cm: 181, activity_level: "stredna", goal: "naberanie", bmr: 1826, tdee: 2830, calories_target: 3130, protein_g: 185, carbs_g: 370, fat_g: 85, notes: "Intolerancia laktózy." },
  ownGoal: null,
  mealPlans: [
    { id: "m1", name: "Naberanie — týždeň 3", createdAt: d(10), published: true, isActive: true, avgKcal: 3120, days: 7 },
    { id: "m2", name: "Naberanie — týždeň 2", createdAt: d(24), published: true, isActive: false, avgKcal: 3050, days: 7 },
  ],
  privateNote: "Pozor na pravé rameno, vyhýbať sa tlaku nad hlavu.",
  analytics: {
    trainPct30: 73,
    planPct30: 81,
    foodPct30: 76,
    metrics: [90, 76, 62, 48, 34, 20, 6].map((n, i) => ({ measuredOn: ymd(n), weightKg: Math.round((82 + i * 0.4) * 10) / 10 })),
    prs: [{ exercise: "Drep s veľkou činkou", bestWeightKg: 100, reps: 6, achievedOn: ymd(3) }, { exercise: "Mŕtvy ťah", bestWeightKg: 122.5, reps: 5, achievedOn: ymd(1) }],
  },
};
