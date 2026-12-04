"use client";

import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState, useTransition } from "react";
import { Badge, Button, ButtonLink, Card, EmptyState, PageHeader, Select, Textarea, type Tone } from "../../ui";
import { inviteLeadAction, saveLeadNotesAction, setLeadStatusAction } from "@/app/dashboard/zaujemcovia/actions";
import { deleteLead } from "../actions-ostatne";
import { intlLocale, type Locale } from "@/lib/i18n/locales";
import { charLength } from "@/lib/branding/validation";
import { LEAD_LIMITS_TEXT, LEAD_STATUSES, canSetStatus, type LeadStatus } from "@/lib/publicPage/leads";
import type { LeadFull, LeadRow } from "../_data-ostatne/ostatne";
import { useHref } from "../_i18n-ostatne";
import { Locked, PLink } from "./Common";
import { TrashIcon } from "./icons";
import o from "./o.module.css";

const TONE: Record<LeadStatus, Tone> = { new: "accent", contacted: "amber", invited: "moss", closed: "neutral" };

/** /novy/trener/zaujemcovia — záujemcovia z verejnej stránky, filter podľa stavu. */
export function LeadsListView({ rows, error, unlocked }: { rows: LeadRow[]; error: boolean; unlocked: boolean }) {
  const t = useTranslations("publicPage.leads");
  const tg = useTranslations("publicPage.lead.goals");
  const locale = useLocale() as Locale;
  const [filter, setFilter] = useState<LeadStatus | "all">("all");
  const fmt = useMemo(() => new Intl.DateTimeFormat(intlLocale(locale), { day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Bratislava" }), [locale]);
  const shown = filter === "all" ? rows : rows.filter((r) => r.status === filter);
  const counts = Object.fromEntries(LEAD_STATUSES.map((s) => [s, rows.filter((r) => r.status === s).length])) as Record<LeadStatus, number>;

  return (
    <div className={o.page}>
      <PageHeader meta={t("subtitle")} title={t("title")} />
      {!unlocked && rows.length === 0 ? (
        <Locked title={t("locked.title")} text={t("locked.text")} cta={t("locked.upgrade")} />
      ) : (
        <>
          {error && <p className={`${o.notice} ${o.noticeError}`}>{t("unavailable")}</p>}
          <div style={{ display: "flex", gap: 8, overflowX: "auto" }} role="group" aria-label={t("setStatus")}>
            <Button size="sm" variant={filter === "all" ? "primary" : "secondary"} aria-pressed={filter === "all"} onClick={() => setFilter("all")}>
              {t("filterAll")} <span className={o.num}>{rows.length}</span>
            </Button>
            {LEAD_STATUSES.map((s) => (
              <Button key={s} size="sm" variant={filter === s ? "primary" : "secondary"} aria-pressed={filter === s} onClick={() => setFilter(s)}>
                {t(`status.${s}`)} <span className={o.num}>{counts[s]}</span>
              </Button>
            ))}
          </div>
          <Card pad={0}>
            {!error && shown.length === 0 ? (
              <EmptyState icon="users" title={rows.length === 0 ? t("empty") : t("emptyFilter")} />
            ) : (
              <ul className={o.list}>
                {shown.map((r) => (
                  <li key={r.id}>
                    <PLink to={`/novy/trener/zaujemcovia/${r.id}`} className={o.listRow}>
                      <span className={o.rowMain}>
                        <span className={o.rowTitle}>{r.name}</span>
                        <span className={o.rowMeta}>
                          {r.service_name ? r.service_name : tg(r.goal as never)} · {fmt.format(new Date(r.created_at))}
                        </span>
                      </span>
                      <span className={o.rowEnd}>
                        <Badge tone={TONE[r.status]}>{t(`status.${r.status}`)}</Badge>
                      </span>
                    </PLink>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

/** /novy/trener/zaujemcovia/[id] — detail záujemcu, stav, poznámky, pozvánka, zmazanie. */
export function LeadDetailView({ lead, mailReady }: { lead: LeadFull; mailReady: boolean }) {
  const t = useTranslations("publicPage.leads");
  const tg = useTranslations("publicPage.lead.goals");
  const te = useTranslations("publicPage.lead.experiences");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const href = useHref();
  const dateFmt = new Intl.DateTimeFormat(intlLocale(locale), { day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Bratislava" });
  const dayFmt = new Intl.DateTimeFormat(intlLocale(locale), { day: "numeric", month: "numeric", year: "numeric", timeZone: "Europe/Bratislava" });
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [text, setText] = useState(lead.notes);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [picked, setPicked] = useState<LeadStatus | null>(null);
  const status = lead.status;

  const run = (fn: () => Promise<{ error: string | null }>, ok?: string, after?: () => void) => {
    setError(null);
    setInfo(null);
    start(async () => {
      const res = await fn();
      setPicked(null);
      if (res?.error) setError(res.error);
      else {
        if (ok) setInfo(ok);
        after?.();
      }
    });
  };

  const facts: [string, React.ReactNode][] = [
    [t("email"), <a key="e" href={`mailto:${lead.email}`} className={o.link}>{lead.email}</a>],
    ...(lead.phone ? ([[t("phone"), <a key="p" href={`tel:${lead.phone.replace(/[^+\d]/g, "")}`} className={o.link}>{lead.phone}</a>]] as [string, React.ReactNode][]) : []),
    ...(lead.service_name ? ([[t("service"), lead.service_name]] as [string, React.ReactNode][]) : []),
    [t("goal"), tg(lead.goal as never)],
    [t("experience"), te(lead.experience as never)],
    ...(lead.availability ? ([[t("availability"), lead.availability]] as [string, React.ReactNode][]) : []),
  ];

  return (
    <div className={o.page}>
      <PageHeader meta={<PLink to="/novy/trener/zaujemcovia" className={o.link}>{t("back")}</PLink>} title={<span style={{ overflowWrap: "anywhere" }}>{lead.name}</span>} actions={<Badge tone={TONE[status]}>{t(`status.${status}`)}</Badge>} />
      <p className={o.sub}>{t("received", { date: dateFmt.format(new Date(lead.created_at)) })}</p>

      <div className={`${o.cols}`} style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
        <div className={`${o.cols} ${o.cols2}`} style={{ alignItems: "start" }}>
          <Card>
            {facts.map(([k, v]) => (
              <div key={k} className={o.kv}>
                <span className={o.kvLabel}>{k}</span>
                <span className={o.kvValue}>{v}</span>
              </div>
            ))}
            <h2 className={o.h3} style={{ margin: "20px 0 8px" }}>
              {t("message")}
            </h2>
            <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 15, lineHeight: "24px" }}>{lead.message || t("noMessage")}</p>
            <p className={o.muted} style={{ marginTop: 16 }}>
              {t("consent", { date: dayFmt.format(new Date(lead.consent_at)), version: lead.consent_version })}
            </p>
          </Card>

          <div className={o.stack}>
            <Card>
              <h2 className={o.h3} style={{ marginBottom: 12 }}>
                {t("setStatus")}
              </h2>
              <Select
                label={t("setStatus")}
                value={picked ?? status}
                disabled={pending}
                onChange={(e) => {
                  const next = e.target.value as LeadStatus;
                  setPicked(next);
                  run(() => setLeadStatusAction(lead.id, next), undefined, () => router.refresh());
                }}
              >
                {LEAD_STATUSES.map((s) => (
                  <option key={s} value={s} disabled={s !== status && !canSetStatus(status, s)}>
                    {t(`status.${s}`)}
                  </option>
                ))}
              </Select>
              {lead.invited_at && (
                <p className={o.muted} style={{ marginTop: 8 }}>
                  {t("invitedAt", { date: dateFmt.format(new Date(lead.invited_at)) })}
                </p>
              )}
              <div className={o.actions} style={{ marginTop: 16 }}>
                <Button size="sm" disabled={!mailReady} busy={pending} onClick={() => run(() => inviteLeadAction(lead.id), t("invited"), () => router.refresh())}>
                  {pending ? t("inviting") : t("invite")}
                </Button>
                <ButtonLink variant="secondary" size="sm" href={`mailto:${lead.email}`}>
                  {t("reply")}
                </ButtonLink>
              </div>
              <p className={o.muted} style={{ marginTop: 8 }}>
                {mailReady ? t("inviteHint") : t("errors.mailNotConfigured")}
              </p>
            </Card>

            <Card>
              <h2 className={o.h3} style={{ marginBottom: 12 }}>
                {t("notes")}
              </h2>
              <Textarea label={t("notes")} value={text} maxLength={LEAD_LIMITS_TEXT.notesMax} onChange={(e) => setText(e.target.value)} rows={3} hint={`${t("notesHint", { max: LEAD_LIMITS_TEXT.notesMax })} (${charLength(text)} / ${LEAD_LIMITS_TEXT.notesMax})`} />
              <div style={{ marginTop: 12 }}>
                <Button variant="secondary" size="sm" disabled={pending || text === lead.notes} onClick={() => run(() => saveLeadNotesAction(lead.id, text), t("notesSaved"), () => router.refresh())}>
                  {t("saveNotes")}
                </Button>
              </div>
            </Card>

            {(error || info) && (
              <p className={error ? o.err : o.ok} role={error ? "alert" : "status"}>
                {error ?? info}
              </p>
            )}

            <Card>
              <h2 className={o.h3} style={{ marginBottom: 4 }}>
                {t("delete")}
              </h2>
              <p className={o.muted} style={{ marginBottom: 12 }}>
                {t("deleteHint")}
              </p>
              {confirmDelete ? (
                <div className={o.confirmRow}>
                  <span className={o.confirmText}>{t("deleteConfirm")}</span>
                  <Button variant="ghost" size="sm" disabled={pending} onClick={() => setConfirmDelete(false)}>
                    {t("deleteNo")}
                  </Button>
                  {/* po zmazaní server presmeruje na zoznam (redirect v akcii) */}
                  <Button size="sm" busy={pending} onClick={() => run(() => deleteLead(lead.id), undefined, () => router.push(href("/novy/trener/zaujemcovia")))}>
                    {pending ? t("deleting") : t("deleteYes")}
                  </Button>
                </div>
              ) : (
                <Button variant="secondary" size="sm" onClick={() => setConfirmDelete(true)}>
                  <TrashIcon size={16} />
                  {t("delete")}
                </Button>
              )}
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
