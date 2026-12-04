// i18n-ignore-file: DEV náhľad (vymyslené dáta)
import { addDaysToKey } from "@/lib/calendar/month";
import type { DayAppointment } from "../kalendar/CalendarView";

export const PREVIEW_CLIENTS = [
  { id: "p1", full_name: "Ján Novák" },
  { id: "p2", full_name: "Lucia Kováčová" },
  { id: "p4", full_name: "Zuzana Baková" },
];

const mk = (id: string, date: string, time: string, endTime: string | null, title: string, clientName: string | null, note: string | null): DayAppointment => ({
  id, time, endTime, title, clientName, note,
  editValues: { client_id: "", title, date, time, end_time: endTime ?? "", note: note ?? "" },
});

export function previewAppointments(todayKey: string): Record<string, DayAppointment[]> {
  const day = (n: number) => addDaysToKey(todayKey, n);
  return {
    [todayKey]: [mk("a1", todayKey, "09:00", "10:00", "Kontrola postupu", "Ján Novák", "Merania a fotky")],
    [day(1)]: [mk("a2", day(1), "17:30", "18:30", "Osobný tréning", "Lucia Kováčová", null), mk("a3", day(1), "19:00", null, "Príprava plánov", null, null)],
    [day(4)]: [mk("a4", day(4), "08:00", "09:00", "Konzultácia", "Zuzana Baková", null)],
    [day(-3)]: [mk("a5", day(-3), "16:00", "17:00", "Osobný tréning", "Ján Novák", null)],
  };
}
