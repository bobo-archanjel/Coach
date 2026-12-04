// i18n-ignore-file: DEV náhľad (vymyslené dáta)
import type { RosterClient } from "../_data/roster";

const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

/** Dev náhľad zoznamu klientov (?preview=1). */
export const PREVIEW_ROSTER: RosterClient[] = [
  { id: "p1", fullName: "Ján Novák", goal: "Naberanie svalov", since: day(120), unread: 2, state: "active", purgeAt: null, daysSince: 0, late: false, planCount: 3, mealPlanCount: 2, lastWorkoutDays: 0, activePlan: { name: "Sila 4 dni", done: 2, total: 4 } },
  { id: "p2", fullName: "Lucia Kováčová", goal: "Chudnutie", since: day(75), unread: 0, state: "active", purgeAt: null, daysSince: 5, late: true, planCount: 1, mealPlanCount: 1, lastWorkoutDays: 5, activePlan: { name: "Chudnutie 3 dni", done: 0, total: 3 } },
  { id: "p3", fullName: "Marek Hudák", goal: "Kondícia", since: day(40), unread: 3, state: "active", purgeAt: null, daysSince: 2, late: false, planCount: 2, mealPlanCount: 0, lastWorkoutDays: 2, activePlan: { name: "Kondícia", done: 3, total: 5 } },
  { id: "p4", fullName: "Zuzana Baková", goal: "Tonizácia", since: day(210), unread: 0, state: "active", purgeAt: null, daysSince: 1, late: false, planCount: 4, mealPlanCount: 3, lastWorkoutDays: 1, activePlan: { name: "Tonizácia — fáza 2", done: 4, total: 4 } },
  { id: "p5", fullName: "Nina Nová", goal: "Kondícia", since: day(6), unread: 0, state: "active", purgeAt: null, daysSince: null, late: false, planCount: 0, mealPlanCount: 0, lastWorkoutDays: null, activePlan: null },
  { id: "p6", fullName: "Ivan Odídený", goal: "Kondícia", since: day(300), unread: 0, state: "ended", purgeAt: null, daysSince: 40, late: false, planCount: 2, mealPlanCount: 1, lastWorkoutDays: 40, activePlan: null },
  { id: "p7", fullName: "Zora Zmazaná", goal: null, since: day(200), unread: 0, state: "deleting", purgeAt: new Date(Date.now() + 25 * 86_400_000).toISOString(), daysSince: null, late: false, planCount: 1, mealPlanCount: 0, lastWorkoutDays: null, activePlan: null },
];
