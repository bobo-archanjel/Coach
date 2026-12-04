import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getUser } from "../../safeUser";
import { dateKeyInTz, gridRangeUtc, monthGrid, monthParam, monthTitle, parseMonthParam, shiftMonth, timeInTz } from "@/lib/calendar/month";
import { PageHeader } from "../../ui";
import { getTT } from "../_i18n-server";
import { IS_DEV_PREVIEW } from "../_preview/shell";
import { PREVIEW_CLIENTS, previewAppointments } from "../_preview/kalendar";
import { CalendarView, type DayAppointment } from "./CalendarView";

/* Kalendár /novy/trener/kalendar (pôvodne app/dashboard/kalendar/page.tsx — rovnaké dopyty). Mesiac v URL
   `?mesiac=2026-11`. Dev náhľad: ?preview=1. */

type Row = { id: string; client_id: string | null; title: string; starts_at: string; ends_at: string | null; note: string | null; clients: { full_name: string } | null };

export default async function KalendarPage({ searchParams }: { searchParams: Promise<{ mesiac?: string; preview?: string }> }) {
  const { mesiac, preview } = await searchParams;
  const { t, locale } = await getTT();
  const todayKey = dateKeyInTz(new Date());
  const current = parseMonthParam(undefined, todayKey);
  const shown = parseMonthParam(mesiac, todayKey);
  const grid = monthGrid(shown);
  const range = gridRangeUtc(grid);

  let clients: { id: string; full_name: string }[];
  let byDay: Record<string, DayAppointment[]> = {};
  const isPreview = preview === "1" && IS_DEV_PREVIEW;
  if (isPreview) {
    clients = PREVIEW_CLIENTS;
    byDay = previewAppointments(todayKey);
  } else {
    const {
      data: { user },
    } = await getUser();
    if (!user) redirect("/novy/prihlasenie");
    const supabase = await createClient();
    const [{ data: cl }, { data: appointments }] = await Promise.all([
      supabase.from("clients").select("id, full_name").eq("trainer_id", user.id).order("full_name"),
      supabase
        .from("appointments")
        .select("id, client_id, title, starts_at, ends_at, note, clients(full_name)")
        .eq("trainer_id", user.id)
        .gte("starts_at", range.from)
        .lt("starts_at", range.to)
        .order("starts_at", { ascending: true }),
    ]);
    clients = cl ?? [];
    for (const a of (appointments ?? []) as unknown as Row[]) {
      const key = dateKeyInTz(new Date(a.starts_at));
      const time = timeInTz(a.starts_at);
      const endTime = a.ends_at ? timeInTz(a.ends_at) : null;
      (byDay[key] ??= []).push({
        id: a.id,
        time,
        endTime,
        title: a.title,
        clientName: a.client_id ? (a.clients?.full_name ?? "?") : null,
        note: a.note,
        editValues: { client_id: a.client_id ?? "", title: a.title, date: key, time, end_time: endTime ?? "", note: a.note ?? "" },
      });
    }
  }

  const q = isPreview ? "&preview=1" : "";
  const href = (m: { year: number; month: number }) => `/novy/trener/kalendar?mesiac=${monthParam(m)}${q}`;
  const isCurrent = shown.year === current.year && shown.month === current.month;
  return (
    <>
      <PageHeader title={t("kalendar.title")} />
      <div style={{ marginTop: 24 }}>
        <CalendarView
          key={monthParam(shown)}
          title={monthTitle(shown, locale)}
          prevHref={href(shiftMonth(shown, -1))}
          nextHref={href(shiftMonth(shown, 1))}
          todayHref={isCurrent ? null : href(current)}
          days={grid}
          todayKey={todayKey}
          appointments={byDay}
          clients={clients}
        />
      </div>
    </>
  );
}
