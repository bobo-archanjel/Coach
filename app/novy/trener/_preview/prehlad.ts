// i18n-ignore-file: DEV náhľad (vymyslené dáta)
import { addDaysToKey, dateKeyInTz } from "@/lib/calendar/month";
import { lateDismissKey, achievementDismissKey } from "@/lib/dashboard/attention";
import type { PrehladData } from "../_data/prehlad";
import { PREVIEW_ROSTER } from "./klienti";

const todayKey = dateKeyInTz(new Date());
const dow = (new Date(`${todayKey}T00:00:00Z`).getUTCDay() + 6) % 7;
const weekStartKey = addDaysToKey(todayKey, -dow);
const DONE = [5, 4, 3, 4, 2, 1, 0];
const PREV = [4, 6, 5, 5, 6, 3, 1];

/** Dev náhľad Prehľadu (?preview=1): týždeň s dnešným dňom v strede, aby graf vyzeral reálne. */
export const PREVIEW_PREHLAD: PrehladData = {
  roster: PREVIEW_ROSTER,
  attention: {
    unread: 5,
    unreadByClient: [
      { id: "p3", name: "Marek Hudák", count: 3 },
      { id: "p1", name: "Ján Novák", count: 2 },
    ],
    late: [{ id: "p2", name: "Lucia Kováčová", days: 5, key: lateDismissKey("p2", "2026-01-01") }],
    appointments: [{ id: "a1", clientName: "Zuzana Baková", title: "Kontrola postupu", startsAt: new Date(Date.now() + 20 * 3_600_000).toISOString(), key: "appt:a1" }],
    achievements: [{ id: "x1", clientId: "p1", clientName: "Ján Novák", text: "Nový osobný rekord: drep 120 kg", key: achievementDismissKey("x1") }],
    digest: null,
  },
  days: Array.from({ length: 7 }, (_, i) => ({ key: addDaysToKey(weekStartKey, i), done: i <= dow ? DONE[i] ?? 0 : 0, prev: PREV[i] })),
  todayKey,
  weekStartKey,
  weekEndKey: addDaysToKey(weekStartKey, 6),
  doneWeek: DONE.slice(0, dow + 1).reduce((a, b) => a + b, 0),
  donePrevWeekSoFar: PREV.slice(0, dow + 1).reduce((a, b) => a + b, 0) - 3,
  plannedWeek: 18,
  weekByClient: { p1: 2, p2: 0, p3: 3, p4: 4 },
  unreadMessages: 5,
  unreadClients: 2,
};
