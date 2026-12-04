"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Badge, Button, Dialog, GlassBar, Icon, SheetFallback, TextField, useToast } from "../../../ui";
import {
  addDayAction,
  deleteDayAction,
  discardPlanEditsAction,
  duplicateDayAction,
  moveExerciseEntryAction,
  removeExerciseEntryAction,
  renameDayAction,
  renamePlanAction,
  savePlanEditsAction,
  setPlanPublishedAction,
  toggleSupersetLinkAction,
} from "@/app/dashboard/treningy/actions";
import { saveWorkoutTemplateAction } from "@/app/dashboard/sablony/actions";
import { removePlanRecipientAction, sendToRemainingRecipientsAction } from "@/app/dashboard/planRecipientActions";
import { detachFromSuperset, isLinkedToNext, supersetPositions, toggleLinkWithNext } from "@/lib/workouts/superset";
import { formatCompletedDate } from "@/lib/workouts/completed";
import type { Locale } from "@/lib/i18n/locales";
import { deletePlan } from "../actions";
import { useTr, useTrLocale } from "../_i18n";
import { CompareList } from "./Compare";
import { ConfirmDialog } from "./ConfirmDialog";
import dynamic from "next/dynamic";

import { ExerciseRow } from "./ExerciseRow";
import { Library } from "./Library";
import { Menu } from "./Menu";
import { XIcon } from "./icons";
import type { BuilderData, BuilderDay } from "./types";
import s from "./builder.module.css";
import c from "./common.module.css";

const ExerciseDetailSheet = dynamic(() => import("./ExerciseDetailSheet").then((m) => m.ExerciseDetailSheet), { ssr: false, loading: () => <SheetFallback /> });

const planHref = (id: string) => `/novy/trener/treningy/${id}`;

/** Builder plánu: dni (pilulky), plátno s cvikmi, knižnica vpravo (na mobile sheet), spodná lišta s uložením. */
export function PlanBuilder({ data, preview }: { data: BuilderData; preview: boolean }) {
  const t = useTr();
  const tl = useTrLocale();
  const locale: Locale = tl.startsWith("cs") ? "cs" : "sk";
  const router = useRouter();
  const toast = useToast();
  const { head, library, doneDays, dayAliases } = data;
  const locked = head.locked;
  const [days, setDays] = useState<BuilderDay[]>(data.days);
  const [activeId, setActiveId] = useState<string | null>(data.days[0]?.id ?? null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [reorderPending, startReorder] = useTransition();
  const [libOpen, setLibOpen] = useState(false);
  const [detail, setDetail] = useState<{ id: string; name: string } | null>(null);
  const [dlg, setDlg] = useState<null | "add" | "rename" | "delDay" | "delPlan">(null);
  const wantEdit = useRef<string | null>(null);
  const known = useRef<Set<string> | null>(null);
  const wantDay = useRef<string | null>(null);

  const notify = (text: string, error = false) => toast(text, error ? "error" : undefined);
  const refresh = () => router.refresh();
  const guard = () => {
    if (!preview) return false;
    notify(t("tr.previewNote"));
    return true;
  };

  useEffect(() => setDays(data.days), [data.days]);
  const libById = useMemo(() => new Map(library.map((l) => [l.id, l])), [library]);

  // výber dňa po pridaní / duplikovaní a po zmene id dní (kópia úprav); úprava práve pridaného cviku
  useEffect(() => {
    if (wantEdit.current && days.some((d) => d.exercises.some((e) => e.entry_id === wantEdit.current))) {
      setEditingId(wantEdit.current);
      wantEdit.current = null;
    }
    const k = known.current;
    const added = k ? days.find((d) => !k.has(d.id) && !k.has(Object.keys(dayAliases).find((l) => dayAliases[l] === d.id) ?? "")) : undefined;
    if (added) {
      known.current = null;
      setActiveId(added.id);
      return;
    }
    if (wantDay.current) {
      if (!days.some((d) => d.id === wantDay.current)) return;
      setActiveId(wantDay.current);
      wantDay.current = null;
      return;
    }
    if (days.length === 0) return setActiveId(null);
    if (!days.some((d) => d.id === activeId)) {
      const alias = activeId ? dayAliases[activeId] : undefined;
      setActiveId(alias && days.some((d) => d.id === alias) ? alias : days[0].id);
    }
  }, [days, activeId, dayAliases]);

  const day = days.find((d) => d.id === activeId) ?? null;
  const done = day ? doneDays[day.id] : undefined;
  const setCount = day ? day.exercises.reduce((n, e) => n + e.sets, 0) : 0;

  function move(entryId: string, dir: "up" | "down") {
    if (!day || guard()) return;
    const dayId = day.id;
    setDays((prev) =>
      prev.map((d) => {
        if (d.id !== dayId) return d;
        const i = d.exercises.findIndex((e) => e.entry_id === entryId);
        const j = dir === "up" ? i - 1 : i + 1;
        if (i < 0 || j < 0 || j >= d.exercises.length) return d;
        const ex = [...d.exercises];
        [ex[i], ex[j]] = [ex[j], ex[i]];
        return { ...d, exercises: detachFromSuperset(ex, j) };
      }),
    );
    startReorder(async () => {
      await moveExerciseEntryAction({ planId: head.id, dayId, entryId, direction: dir });
      refresh();
    });
  }

  function toggleSs(entryId: string) {
    if (!day || guard()) return;
    const dayId = day.id;
    setDays((prev) => prev.map((d) => (d.id !== dayId ? d : { ...d, exercises: toggleLinkWithNext(d.exercises, d.exercises.findIndex((e) => e.entry_id === entryId)) })));
    startReorder(async () => {
      await toggleSupersetLinkAction({ planId: head.id, dayId, entryId });
      refresh();
    });
  }

  function remove(entryId: string) {
    if (!day || guard()) return;
    const dayId = day.id;
    setDays((prev) => prev.map((d) => (d.id !== dayId ? d : { ...d, exercises: d.exercises.filter((e) => e.entry_id !== entryId) })));
    startReorder(async () => {
      const fd = new FormData();
      fd.set("day_id", dayId);
      fd.set("plan_id", head.id);
      fd.set("entry_id", entryId);
      const res = await removeExerciseEntryAction({ error: null }, fd);
      if (res.error) notify(res.error, true);
      refresh();
    });
  }

  const libCtx = (inSheet: boolean) => ({
    planId: head.id,
    preview,
    dayId: day?.id ?? null,
    notify,
    onDetail: (id: string, name: string) => setDetail({ id, name }),
    onAdded: (entryId: string | null, name: string) => {
      if (entryId && !inSheet) wantEdit.current = entryId;
      if (inSheet) notify(t("tr.b.addedToast", { name }));
      refresh();
    },
  });

  return (
    <div className={s.page}>
      <Link href="/novy/trener/treningy" className={s.back}>
        <Icon name="chevronLeft" size={16} />
        {t("tr.title")}
      </Link>

      <PlanHeader data={data} preview={preview} notify={notify} refresh={refresh} guard={guard} onDelete={() => setDlg("delPlan")} />

      <div className={`${s.grid} ${!done && !locked ? "" : s.gridOne}`}>
        <section className={s.canvas} aria-label={t("tr.b.daysAria")}>
          <div className={s.pills} role="group" aria-label={t("tr.b.daysAria")}>
            {days.map((d) => (
              <button key={d.id} type="button" className={s.pill} aria-current={d.id === activeId ? "true" : undefined} onClick={() => setActiveId(d.id)} title={d.name}>
                {doneDays[d.id] && <Icon name="check" size={14} strokeWidth={2.25} />}
                <span className={s.pillName}>{d.name}</span>
                <span className={s.pillCount}>{d.exercises.length}</span>
              </button>
            ))}
            {!locked && (
              <button
                type="button"
                className={`${s.pill} ${s.pillAdd}`}
                onClick={() => {
                  known.current = new Set(days.map((d) => d.id));
                  setDlg("add");
                }}
              >
                <Icon name="plus" size={14} />
                {t("tr.b.addDay")}
              </button>
            )}
          </div>

          {day ? (
            <>
              <div className={s.dayHead}>
                <div className={s.dayTitle}>
                  <h2>{day.name}</h2>
                  <p className={s.num}>
                    {t("tr.b.daySummary", { exercises: day.exercises.length, sets: setCount })}
                  </p>
                </div>
                {!done && !locked && (
                  <div className={s.dayActions}>
                    <Button variant="ghost" size="sm" onClick={() => setDlg("rename")}>
                      <XIcon name="pencil" size={16} />
                      <span className={s.btnText}>{t("tr.b.rename")}</span>
                    </Button>
                    <DuplicateButton planId={head.id} dayId={day.id} guard={guard} notify={notify} onDuplicated={(id) => { if (days.some((d) => d.id === id)) setActiveId(id); else wantDay.current = id; refresh(); }} />
                    <Button variant="ghost" size="sm" onClick={() => setDlg("delDay")}>
                      <XIcon name="trash" size={16} />
                      <span className={s.btnText}>{t("tr.b.deleteDay")}</span>
                    </Button>
                  </div>
                )}
              </div>

              {done ? (
                <div className={s.doneBox}>
                  <div className={s.doneBar}>
                    <Badge tone="moss">
                      <Icon name="check" size={12} strokeWidth={2.25} />
                      {t("tr.b.dayDone", { date: formatCompletedDate(done.completedAt, locale) })}
                    </Badge>
                    {!locked && <span className={s.muted}>{t("tr.b.dayDoneHint")}</span>}
                  </div>
                  {(done.rpe != null || done.note) && (
                    <p className={s.doneMeta}>
                      {done.rpe != null && <span>{t("tr.b.rpe", { rpe: done.rpe })}</span>}
                      {done.note && <span>{t("tr.b.clientNote", { note: done.note })}</span>}
                    </p>
                  )}
                  <CompareList compare={done.compare} />
                </div>
              ) : day.exercises.length > 0 ? (
                <ul className={s.rows}>
                  {(() => {
                    const list = day.exercises;
                    const pos = supersetPositions(list);
                    return list.map((e, i) => {
                      const linked = isLinkedToNext(list, i);
                      return (
                        <Fragment key={e.entry_id}>
                          <ExerciseRow
                            entry={e}
                            dayId={day.id}
                            ctx={{ planId: head.id, preview, notify, onDone: refresh }}
                            lib={e.exercise_id ? libById.get(e.exercise_id) : undefined}
                            superset={pos[i]}
                            isFirst={i === 0}
                            isLast={i === list.length - 1}
                            busy={reorderPending}
                            editing={editingId === e.entry_id}
                            onEdit={(on) => setEditingId(on ? e.entry_id : null)}
                            onMove={(dir) => move(e.entry_id, dir)}
                            onRemove={() => remove(e.entry_id)}
                            onDetail={() => e.exercise_id && setDetail({ id: e.exercise_id, name: e.exercise_name })}
                          />
                          {i < list.length - 1 && (
                            <li className={s.linkRow}>
                              <button
                                type="button"
                                className={`${s.linkBtn} ${linked ? s.linkOn : ""}`}
                                disabled={reorderPending}
                                onClick={() => toggleSs(e.entry_id)}
                                aria-label={linked ? t("tr.b.ssUnlinkAria", { a: e.exercise_name, b: list[i + 1].exercise_name }) : t("tr.b.ssLinkAria", { a: e.exercise_name, b: list[i + 1].exercise_name })}
                              >
                                <XIcon name="link" size={13} />
                                {linked ? t("tr.b.ssUnlink") : t("tr.b.ssLink")}
                              </button>
                            </li>
                          )}
                        </Fragment>
                      );
                    });
                  })()}
                </ul>
              ) : (
                <div className={s.emptyDay}>
                  <p>{t("tr.b.emptyDay")}</p>
                  <Button variant="secondary" size="sm" className={s.onlyMobile} onClick={() => setLibOpen(true)}>
                    <Icon name="plus" size={16} />
                    {t("tr.b.addExercise")}
                  </Button>
                </div>
              )}
            </>
          ) : (
            <div className={s.emptyDay}>
              <p>{t("tr.b.noDays")}</p>
              {!locked && (
                <Button
                  size="sm"
                  onClick={() => {
                    known.current = new Set();
                    setDlg("add");
                  }}
                >
                  <Icon name="plus" size={16} />
                  {t("tr.b.newDayTitle")}
                </Button>
              )}
            </div>
          )}
        </section>

        {!done && !locked && (
          <aside className={s.library} aria-label={t("tr.b.libraryTitle")}>
            <Library items={library} ctx={libCtx(false)} />
          </aside>
        )}
      </div>

      <StatusBar data={data} preview={preview} notify={notify} refresh={refresh} guard={guard} onAddExercise={!done && !locked ? () => setLibOpen(true) : undefined} />

      <Dialog open={libOpen} onClose={() => setLibOpen(false)} title={t("tr.b.libraryTitle")} closeLabel={t("tr.close")}>
        <Library items={library} ctx={libCtx(true)} sheet />
      </Dialog>

      {detail && <ExerciseDetailSheet exerciseId={detail.id} fallbackName={detail.name} onClose={() => setDetail(null)} preview={preview} />}

      <DayNameDialog
        open={dlg === "add"}
        title={t("tr.b.newDayTitle")}
        initial=""
        placeholder={t("tr.b.dayPlaceholder", { n: days.length + 1 })}
        submit={t("tr.b.add")}
        onClose={() => {
          known.current = null;
          setDlg(null);
        }}
        onSubmit={async (name) => {
          if (preview) return t("tr.previewNote");
          const fd = new FormData();
          fd.set("plan_id", head.id);
          fd.set("day_number", String(days.length + 1));
          fd.set("name", name);
          const res = await addDayAction({ error: null }, fd);
          if (res.error) return res.error;
          setDlg(null);
          refresh();
          return null;
        }}
      />
      <DayNameDialog
        open={dlg === "rename" && !!day}
        title={t("tr.b.renameDayTitle")}
        initial={day?.name ?? ""}
        submit={t("tr.b.done")}
        onClose={() => setDlg(null)}
        onSubmit={async (name) => {
          if (!day) return null;
          if (!name) return t("tr.b.dayNameRequired");
          if (preview) return t("tr.previewNote");
          const res = await renameDayAction(head.id, day.id, name);
          if (res.error) return res.error;
          setDlg(null);
          refresh();
          return null;
        }}
      />
      <ConfirmAsync
        open={dlg === "delDay" && !!day}
        title={t("tr.b.deleteDay")}
        text={day ? t("tr.b.deleteDayConfirm", { name: day.name, extra: day.exercises.length > 0 ? t("tr.b.deleteDayWith", { count: day.exercises.length }) : "" }) : ""}
        confirm={t("tr.b.yesDeleteDay")}
        onClose={() => setDlg(null)}
        run={async () => {
          if (!day) return null;
          if (preview) return t("tr.previewNote");
          const res = await deleteDayAction(head.id, day.id);
          if (!res.error) refresh();
          return res.error;
        }}
      />
      <ConfirmAsync
        open={dlg === "delPlan"}
        title={head.published ? t("tr.b.delete") : t("tr.b.deleteDraft")}
        text={head.published ? t("tr.b.deletePlanConfirm", { name: head.name }) + (head.hasCompleted ? t("tr.b.deletePlanKeepsLogs") : "") : t("tr.b.deleteDraftConfirm")}
        confirm={t("tr.b.yesDelete")}
        onClose={() => setDlg(null)}
        run={async () => {
          if (preview) return t("tr.previewNote");
          const res = await deletePlan(head.id);
          return res?.error ?? null; // úspech = presmerovanie na zoznam
        }}
      />
    </div>
  );
}

/* ---------- pomocné komponenty ---------- */

function DuplicateButton({ planId, dayId, guard, notify, onDuplicated }: { planId: string; dayId: string; guard: () => boolean; notify: (t: string, e?: boolean) => void; onDuplicated: (id: string) => void }) {
  const t = useTr();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      busy={pending}
      title={t("tr.b.duplicateTitle")}
      onClick={() => {
        if (guard()) return;
        start(async () => {
          const res = await duplicateDayAction(planId, dayId);
          if (res.error || !res.dayId) notify(res.error ?? t("tr.b.duplicateFailed"), true);
          else onDuplicated(res.dayId);
        });
      }}
    >
      <Icon name="copy" size={16} />
      <span className={s.btnText}>{t("tr.b.duplicate")}</span>
    </Button>
  );
}

function DayNameDialog({ open, title, initial, placeholder, submit, onClose, onSubmit }: { open: boolean; title: string; initial: string; placeholder?: string; submit: string; onClose: () => void; onSubmit: (name: string) => Promise<string | null> }) {
  const t = useTr();
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    if (open) {
      setValue(initial);
      setError(null);
    }
  }, [open, initial]);
  return (
    <Dialog open={open} onClose={onClose} title={title} closeLabel={t("tr.close")}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => setError(await onSubmit(value.trim())));
        }}
      >
        <TextField label={t("tr.b.dayName")} value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} maxLength={120} autoFocus error={error} />
        <div className={c.confirmActions}>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={pending}>
            {t("tr.cancel")}
          </Button>
          <Button size="sm" type="submit" busy={pending}>
            {submit}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function ConfirmAsync({ open, title, text, confirm, onClose, run }: { open: boolean; title: string; text: string; confirm: string; onClose: () => void; run: () => Promise<string | null | undefined> }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    if (open) setError(null);
  }, [open]);
  return (
    <ConfirmDialog
      open={open}
      title={title}
      text={text}
      confirmLabel={confirm}
      busy={pending}
      error={error}
      onClose={onClose}
      onConfirm={() =>
        start(async () => {
          const err = await run();
          if (err) setError(err);
          else onClose();
        })
      }
    />
  );
}

type HeadProps = { data: BuilderData; preview: boolean; notify: (t: string, e?: boolean) => void; refresh: () => void; guard: () => boolean };

function PlanHeader({ data, preview, notify, refresh, guard, onDelete }: HeadProps & { onDelete: () => void }) {
  const t = useTr();
  const { head } = data;
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(head.name);
  const [shown, setShown] = useState(head.name);
  const [pending, start] = useTransition();
  const [tplPending, startTpl] = useTransition();
  useEffect(() => {
    if (!editing) {
      setShown(head.name);
      setName(head.name);
    }
  }, [head.name, editing]);

  function saveName() {
    const next = name.trim();
    if (!next || next === shown) return setEditing(false);
    if (guard()) return;
    start(async () => {
      const res = await renamePlanAction(head.id, next);
      if (res.error) return notify(res.error, true);
      setShown(next);
      setEditing(false);
      refresh();
    });
  }

  const status = head.locked ? { tone: "moss" as const, label: t("tr.status.done") } : head.published ? { tone: "moss" as const, label: t("tr.status.live") } : { tone: "amber" as const, label: t("tr.status.draft") };

  return (
    <header className={s.head}>
      <div className={s.headMain}>
        {editing ? (
          <form
            className={s.titleForm}
            onSubmit={(e) => {
              e.preventDefault();
              saveName();
            }}
          >
            <input className={`${c.inp} ${s.titleInput}`} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Escape" && (setName(shown), setEditing(false))} maxLength={120} autoFocus aria-label={t("tr.b.planName")} disabled={pending} />
            <Button size="sm" type="submit" busy={pending}>
              {t("tr.b.save")}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => (setName(shown), setEditing(false))}>
              {t("tr.cancel")}
            </Button>
          </form>
        ) : (
          <div className={s.titleRow}>
            <h1 className={s.title}>{shown}</h1>
            {!head.locked && (
              <Button variant="ghost" size="sm" iconOnly aria-label={t("tr.b.editPlanName")} onClick={() => setEditing(true)}>
                <XIcon name="pencil" size={16} />
              </Button>
            )}
          </div>
        )}
        <div className={s.meta}>
          <Link href={`/novy/trener/klienti/${head.clientId}`} className={s.client}>
            {head.clientName}
          </Link>
          <Badge tone={status.tone}>{status.label}</Badge>
          {head.pending && <Badge tone="accent">{t("tr.b.pendingBadge")}</Badge>}
        </div>
        {head.recipients.length > 0 && <Recipients head={head} preview={preview} notify={notify} refresh={refresh} guard={guard} />}
      </div>
      <Menu
        label={t("tr.more")}
        items={[
          { key: "report", label: t("tr.b.report"), icon: <XIcon name="chart" size={16} />, href: `${planHref(head.id)}/report` },
          { key: "pdf", label: t("tr.b.downloadPdf"), icon: <XIcon name="download" size={16} />, href: `/api/export/plan/${head.id}/pdf` },
          {
            key: "tpl",
            label: tplPending ? t("tr.tpl.saving") : t("tr.tpl.save"),
            icon: <XIcon name="save" size={16} />,
            disabled: tplPending,
            onSelect: () => {
              if (guard()) return;
              startTpl(async () => {
                const fd = new FormData();
                fd.set("plan_id", head.id);
                fd.set("name", head.name);
                const res = await saveWorkoutTemplateAction({ error: null }, fd);
                notify(res.error ?? t("tr.tpl.saved"), !!res.error);
              });
            },
          },
          { key: "del", label: head.published ? t("tr.b.delete") : t("tr.b.deleteDraft"), icon: <XIcon name="trash" size={16} />, danger: true, onSelect: onDelete },
        ]}
      />
    </header>
  );
}

function Recipients({ head, preview, notify, refresh, guard }: { head: BuilderData["head"]; preview: boolean } & Omit<HeadProps, "data" | "preview">) {
  const t = useTr();
  const [pending, start] = useTransition();
  void preview;
  return (
    <div className={s.recipients}>
      <span className={s.muted}>{head.published ? t("tr.rec.failed") : t("tr.rec.alsoSends")}</span>
      {head.recipients.map((r) => (
        <span key={r.clientId} className={s.rchip}>
          {r.name}
          {!head.published && (
            <button
              type="button"
              disabled={pending}
              aria-label={t("tr.rec.remove", { name: r.name })}
              onClick={() => {
                if (guard()) return;
                start(async () => {
                  const res = await removePlanRecipientAction("workout", head.id, r.clientId);
                  if (res.error) notify(res.error, true);
                  refresh();
                });
              }}
            >
              <Icon name="x" size={12} />
            </button>
          )}
        </span>
      ))}
      {head.published && (
        <Button
          size="sm"
          variant="secondary"
          busy={pending}
          onClick={() => {
            if (guard()) return;
            start(async () => {
              const res = await sendToRemainingRecipientsAction("workout", head.id);
              if (res.error) notify(res.error, true);
              refresh();
            });
          }}
        >
          {t("tr.rec.resend")}
        </Button>
      )}
    </div>
  );
}

/** Spodná lišta: stav plánu a hlavná akcia (uloženie/odoslanie klientovi) + „Pridať cvik“ na mobile.
 *  Plávajúce sklo (GlassBar) len na lište; obsah pod ňou ostáva pevný. */
function StatusBar({ data, preview, notify, refresh, guard, onAddExercise }: HeadProps & { onAddExercise?: () => void }) {
  const t = useTr();
  const { head } = data;
  const [pending, start] = useTransition();
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [busy, setBusy] = useState<"save" | "discard" | null>(null);
  void preview;
  if (head.locked && !onAddExercise) return null;

  function publish() {
    if (guard()) return;
    const fd = new FormData();
    fd.set("plan_id", head.id);
    fd.set("published", "true");
    start(async () => {
      const res = await setPlanPublishedAction({ error: null }, fd);
      if (res.error) return notify(res.error, true);
      notify(head.recipients.length > 0 ? t("tr.b.sentToMany", { count: head.recipients.length + 1 }) : t("tr.b.savedVisible"));
      refresh();
    });
  }

  function pendingRun(kind: "save" | "discard") {
    if (guard()) return;
    setBusy(kind);
    start(async () => {
      const res = kind === "save" ? await savePlanEditsAction(head.id) : await discardPlanEditsAction(head.id);
      if (res.error) notify(res.error, true);
      setConfirmDiscard(false);
      setBusy(null);
      refresh();
    });
  }

  const statusText = head.pending ? t("tr.b.pendingEditsHint") : head.published ? t("tr.b.published") : t("tr.b.draftBadge");

  return (
    <>
    <GlassBar label={t("tr.b.barAria")} className={s.bar} actions={<>
        {onAddExercise && (
          <Button variant="secondary" size="sm" className={s.onlyMobile} onClick={onAddExercise}>
            <Icon name="plus" size={16} />
            {t("tr.b.addExercise")}
          </Button>
        )}
        {head.pending ? (
          <>
            <Button variant="ghost" size="sm" onClick={() => setConfirmDiscard(true)} disabled={pending}>
              {t("tr.b.discardEdits")}
            </Button>
            <Button size="sm" onClick={() => pendingRun("save")} busy={pending && busy === "save"}>
              {t("tr.b.saveEdits")}
            </Button>
          </>
        ) : !head.published && !head.locked ? (
          <Button size="sm" onClick={publish} busy={pending}>
            {head.recipients.length > 0 ? t("tr.b.sendTo", { count: head.recipients.length + 1 }) : t("tr.b.confirmSave")}
          </Button>
        ) : null}
      </>}>
      <p className={s.barText}>{head.locked ? t("tr.b.lockedTitle") : statusText}</p>
    </GlassBar>
    <ConfirmDialog open={confirmDiscard} title={t("tr.b.discardEdits")} text={t("tr.b.discardEditsConfirm")} confirmLabel={t("tr.b.yesDiscard")} busy={pending} onClose={() => setConfirmDiscard(false)} onConfirm={() => pendingRun("discard")} />
    </>
  );
}
