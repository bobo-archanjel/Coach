"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { WEEKDAY_SHORT } from "@/lib/i18n/dates";
import { dayTitle, type CalendarDay } from "@/lib/calendar/month";
import { createAppointmentAction, deleteAppointmentAction, updateAppointmentAction, type ActionState, type AppointmentFormValues } from "@/app/dashboard/kalendar/actions";
import { Button, Card, Dialog, ErrorText, Icon, Select, Textarea, TextField } from "../../ui";
import { useTT, useTrainerLocale } from "../_i18n";
import s from "./kalendar.module.css";

export type DayAppointment = {
  id: string;
  time: string;
  endTime: string | null;
  title: string;
  clientName: string | null;
  note: string | null;
  editValues: AppointmentFormValues;
};
type Client = { id: string; full_name: string };

const EMPTY: AppointmentFormValues = { client_id: "", client_ids: [], title: "", date: "", time: "", end_time: "", note: "" };
const initial: ActionState = { error: null };

function Form({ clients, initialValues, appointmentId, onDone }: { clients: Client[]; initialValues: AppointmentFormValues; appointmentId?: string; onDone: () => void }) {
  const t = useTT();
  const router = useRouter();
  const [state, action, pending] = useActionState(appointmentId ? updateAppointmentAction : createAppointmentAction, initial);
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !pending && !state.error) {
      onDone();
      router.refresh();
    }
    was.current = pending;
  }, [pending, state.error, onDone, router]);
  const v = state.values ?? initialValues;
  return (
    <form action={action} className={s.form}>
      {appointmentId && <input type="hidden" name="appointment_id" value={appointmentId} />}
      <Select name="client_id" label={t("kalendar.client")} defaultValue={v.client_id}>
        <option value="">{t("kalendar.noClient")}</option>
        {clients.map((c) => (
          <option key={c.id} value={c.id}>
            {c.full_name}
          </option>
        ))}
      </Select>
      <TextField name="title" label={t("kalendar.titleField")} placeholder={t("kalendar.titlePlaceholder")} defaultValue={v.title} maxLength={200} />
      <TextField name="date" type="date" label={t("kalendar.date")} defaultValue={v.date} required />
      <div className={s.row2}>
        <TextField name="time" type="time" label={t("kalendar.from")} defaultValue={v.time} required />
        <TextField name="end_time" type="time" label={t("kalendar.to")} defaultValue={v.end_time} />
      </div>
      <Textarea name="note" label={t("kalendar.note")} defaultValue={v.note} />
      {state.error && <ErrorText>{state.error}</ErrorText>}
      <Button type="submit" busy={pending}>
        {t("kalendar.save")}
      </Button>
    </form>
  );
}

function Row({ a, clients }: { a: DayAppointment; clients: Client[] }) {
  const t = useTT();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  if (editing) return <Form clients={clients} initialValues={a.editValues} appointmentId={a.id} onDone={() => setEditing(false)} />;
  return (
    <li className={s.appt}>
      <span className={`${s.time} ${s.num}`}>
        {a.time}
        {a.endTime && `–${a.endTime}`}
      </span>
      <span className={s.apptBody}>
        <b>{a.title}</b>
        <span className={s.sub}>{a.clientName ? t("kalendar.forClient", { name: a.clientName }) : t("kalendar.own")}</span>
        {a.note && <span className={s.sub}>{a.note}</span>}
        {confirm ? (
          <span className={s.confirm} role="alertdialog">
            {t("kalendar.deleteConfirm")}
            <Button
              size="sm"
              busy={pending}
              onClick={async () => {
                setPending(true);
                await deleteAppointmentAction(a.id);
                setPending(false);
                setConfirm(false);
                router.refresh();
              }}
            >
              {t("kalendar.delete")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>
              {t("common.cancel")}
            </Button>
          </span>
        ) : (
          <span className={s.apptActions}>
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
              {t("kalendar.edit")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}>
              {t("kalendar.delete")}
            </Button>
          </span>
        )}
      </span>
    </li>
  );
}

export function CalendarView({
  title,
  prevHref,
  nextHref,
  todayHref,
  days,
  todayKey,
  appointments,
  clients,
}: {
  title: string;
  prevHref: string;
  nextHref: string;
  todayHref: string | null;
  days: CalendarDay[];
  todayKey: string;
  appointments: Record<string, DayAppointment[]>;
  clients: Client[];
}) {
  const t = useTT();
  const locale = useTrainerLocale().startsWith("cs") ? "cs" : "sk";
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const items = openKey ? (appointments[openKey] ?? []) : [];
  const openTitle = openKey ? dayTitle(openKey, locale) : "";
  const close = () => {
    setOpenKey(null);
    setAdding(false);
  };

  return (
    <Card className={s.cal}>
      <div className={s.head}>
        <Link href={prevHref} scroll={false} className={s.nav} aria-label={t("kalendar.prev")}>
          <span aria-hidden="true">‹</span>
        </Link>
        <h2 className={s.month} aria-live="polite">
          {title}
        </h2>
        <Link href={nextHref} scroll={false} className={s.nav} aria-label={t("kalendar.next")}>
          <span aria-hidden="true">›</span>
        </Link>
        {todayHref && (
          <Link href={todayHref} scroll={false} className={s.todayBtn}>
            {t("kalendar.today")}
          </Link>
        )}
      </div>
      <div className={s.weekdays} aria-hidden="true">
        {WEEKDAY_SHORT[locale].map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>
      <div className={s.grid} role="group" aria-label={title}>
        {days.map((d) => {
          const list = appointments[d.key] ?? [];
          const isToday = d.key === todayKey;
          return (
            <button
              key={d.key}
              type="button"
              className={`${s.day} ${d.inMonth ? "" : s.outside} ${isToday ? s.today : ""}`}
              onClick={() => {
                setOpenKey(d.key);
                setAdding(false);
              }}
              aria-label={list.length > 0 ? t("kalendar.dayAria", { date: dayTitle(d.key, locale), count: list.length }) : dayTitle(d.key, locale)}
              aria-current={isToday ? "date" : undefined}
            >
              <span className={s.dayNum}>{d.day}</span>
              {list.length > 0 && (
                <span className={s.chips}>
                  <span className={s.chip}>
                    <span className={s.num}>{list[0].time}</span> {list[0].title}
                  </span>
                  {list.length > 1 && <span className={`${s.more} ${s.num}`}>+{list.length - 1}</span>}
                </span>
              )}
              <span className={`${s.dot} ${list.length > 0 ? s.dotOn : ""}`} aria-hidden="true" />
            </button>
          );
        })}
      </div>

      <Dialog open={openKey !== null} onClose={close} title={openTitle} closeLabel={t("common.close")}>
        {adding ? (
          <>
            <p className={s.formLabel}>{t("kalendar.newTitle")}</p>
            <Form key={openKey} clients={clients} initialValues={{ ...EMPTY, date: openKey ?? "" }} onDone={() => setAdding(false)} />
          </>
        ) : (
          <>
            {items.length > 0 ? (
              <ul className={s.apptList}>
                {items.map((a) => (
                  <Row key={a.id} a={a} clients={clients} />
                ))}
              </ul>
            ) : (
              <p className={s.sub}>{t("kalendar.empty")}</p>
            )}
            <div className={s.addRow}>
              <Button size="sm" variant="secondary" onClick={() => setAdding(true)} aria-label={t("kalendar.addAria", { date: openTitle })}>
                <Icon name="plus" size={16} />
                {t("kalendar.add")}
              </Button>
            </div>
          </>
        )}
      </Dialog>
    </Card>
  );
}
