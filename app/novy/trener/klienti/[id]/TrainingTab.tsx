"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteTrainerPlanAction, setClientActivePlanAction } from "@/app/dashboard/klienti/actions";
import { deleteWorkoutCommentAction, saveWorkoutCommentAction } from "@/app/dashboard/klienti/[id]/commentActions";
import { Badge, Button, ButtonLink, Card, Dialog, EmptyState, ErrorText, Icon, Textarea, Ticks } from "../../../ui";
import { useTT, useTrainerLocale } from "../../_i18n";
import { plural } from "../../_ui/format";
import type { HistoryItem, PlanItem } from "../../_data/klient";
import s from "./detail.module.css";

function PlanCard({ clientId, plan }: { clientId: string; plan: PlanItem }) {
  const t = useTT();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);

  const run = (fn: () => Promise<{ error: string | null }>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (r.error) setError(r.error);
      else {
        setError(null);
        after?.();
        router.refresh();
      }
    });

  return (
    <Card className={`${s.plan} ${plan.isActive ? s.planActive : ""}`} pad={16}>
      <div className={s.planHead}>
        <b className={s.planName}>{plan.name}</b>
        {plan.isActive && <Badge tone="accent">{t("klient.plan.active")}</Badge>}
        {plan.allDone && <Badge tone="moss">{t("klient.plan.done")}</Badge>}
        {!plan.published && <Badge>{t("klient.plan.draft")}</Badge>}
      </div>
      <p className={s.sub}>{plural(t, "klient.plan.trainings", plan.total)}</p>
      {plan.total > 0 ? (
        <div className={s.planTicks}>
          <Ticks total={plan.total} done={plan.completed} size="sm" label={t("klient.plan.progress", { done: plan.completed, total: plan.total })} />
          <span className={s.sub}>{t("klient.plan.progress", { done: plan.completed, total: plan.total })}</span>
        </div>
      ) : (
        <p className={s.sub}>{t("klient.plan.noDays")}</p>
      )}
      {plan.days.length > 0 && (
        <ul className={s.days}>
          {plan.days.map((d) => (
            <li key={d.id} data-done={d.done || undefined}>
              <span className={s.dayMark} aria-hidden="true">
                {d.done && <Icon name="check" size={12} />}
              </span>
              {d.name}
              {d.done && <span className="sr-only" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden" }}> {t("klient.plan.dayDone")}</span>}
            </li>
          ))}
        </ul>
      )}
      <div className={s.planActions}>
        {plan.published && !plan.isActive && !plan.allDone && (
          <Button size="sm" variant="secondary" busy={pending} onClick={() => run(() => setClientActivePlanAction(clientId, plan.id))}>
            {t("klient.plan.setActive")}
          </Button>
        )}
        {!plan.allDone && (
          <ButtonLink size="sm" variant="ghost" href={`/novy/trener/treningy/${plan.id}`}>
            {t("klient.plan.open")}
          </ButtonLink>
        )}
        <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}>
          {t("klient.plan.delete")}
        </Button>
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      <Dialog open={confirm} onClose={() => setConfirm(false)} title={t("klient.plan.delete")} closeLabel={t("common.close")}>
        <p>
          {t("klient.plan.deleteConfirm", { name: plan.name })} {plan.hasCompleted && t("klient.plan.deleteKeepsLogs")}
        </p>
        <div className={s.dialogActions}>
          <Button variant="ghost" onClick={() => setConfirm(false)}>
            {t("common.cancel")}
          </Button>
          <Button busy={pending} onClick={() => run(() => deleteTrainerPlanAction(plan.id), () => setConfirm(false))}>
            {t("klient.plan.yesDelete")}
          </Button>
        </div>
      </Dialog>
    </Card>
  );
}

function Comment({ item }: { item: HistoryItem }) {
  const t = useTT();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(item.comment ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!item.commentsAvailable) return null;

  const save = () =>
    start(async () => {
      const r = await saveWorkoutCommentAction(item.logId, null, body);
      if (r.error) setError(r.error);
      else {
        setError(null);
        setEditing(false);
        router.refresh();
      }
    });
  const remove = () =>
    start(async () => {
      const r = await deleteWorkoutCommentAction(item.logId, null);
      if (r.error) setError(r.error);
      else {
        setBody("");
        setEditing(false);
        router.refresh();
      }
    });

  if (!editing) {
    return (
      <div className={s.comment}>
        <b>{t("klient.comment.title")}</b>
        {item.comment ? <p>{item.comment}</p> : null}
        <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
          {item.comment ? t("klient.comment.edit") : t("klient.comment.add")}
        </Button>
      </div>
    );
  }
  return (
    <div className={s.comment}>
      <Textarea label={t("klient.comment.title")} value={body} onChange={(e) => setBody(e.currentTarget.value)} placeholder={t("klient.comment.placeholder")} maxLength={1000} error={error} />
      <div className={s.dialogActions}>
        {item.comment && (
          <Button size="sm" variant="ghost" busy={pending} onClick={remove}>
            {t("klient.comment.delete")}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
          {t("common.cancel")}
        </Button>
        <Button size="sm" busy={pending} onClick={save}>
          {t("klient.comment.save")}
        </Button>
      </div>
    </div>
  );
}

function HistoryRow({ item }: { item: HistoryItem }) {
  const t = useTT();
  const intl = useTrainerLocale();
  const [open, setOpen] = useState(false);
  const date = new Date(item.completedAt).toLocaleDateString(intl, { day: "numeric", month: "numeric", year: "numeric", timeZone: "Europe/Bratislava" });
  const name = `${item.planName}: ${item.dayName}`;
  return (
    <li className={s.hist}>
      <button type="button" className={s.histBtn} aria-expanded={open} aria-label={t("klient.history.expand", { name })} onClick={() => setOpen((o) => !o)}>
        <span className={s.histMain}>
          <span className={s.histName}>{item.dayName}</span>
          <span className={s.sub}>
            {item.planName} · {t("klient.history.done", { date })}
            {item.rpe != null && ` · ${t("klient.history.rpe", { rpe: item.rpe })}`}
          </span>
        </span>
        <span className={`${s.chev} ${open ? s.chevOpen : ""}`}>
          <Icon name="more" size={18} />
        </span>
      </button>
      {open && (
        <div className={s.histBody}>
          {item.note && <p className={s.note}>„{item.note}“</p>}
          {item.exercises.length === 0 && <p className={s.sub}>{t("klient.history.noValues")}</p>}
          {item.exercises.map((e, i) => (
            <div key={`${e.name}-${i}`} className={s.ex}>
              <b>{e.name}</b>
              {e.status !== "planned" && <span className={s.sub}> · {t(`klient.history.${e.status}`)}</span>}
              <ul className={s.sets}>
                {e.rows.map((r) => (
                  <li key={r.index}>
                    <span>{t("klient.history.set", { n: r.index })}</span>
                    <span className={s.num}>{r.reps != null || r.weight != null ? `${r.reps ?? "–"} × ${r.weight ?? "–"} kg` : "—"}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <Comment item={item} />
        </div>
      )}
    </li>
  );
}

export function TrainingTab({ clientId, plans, history }: { clientId: string; plans: PlanItem[]; history: HistoryItem[] }) {
  const t = useTT();
  return (
    <div className={s.stack}>
      <section>
        <div className={s.secHead}>
          <h2>{t("klient.plans.title")}</h2>
          {plans.length > 0 && <span className={s.sub}>{plural(t, "klient.plans.count", plans.length)}</span>}
        </div>
        {plans.length === 0 ? (
          <Card>
            <EmptyState icon="dumbbell" title={t("klient.plans.empty")} action={<ButtonLink size="sm" href="/novy/trener/treningy">{t("klient.plans.create")}</ButtonLink>} />
          </Card>
        ) : (
          <div className={s.planGrid}>
            {plans.map((p) => (
              <PlanCard key={p.id} clientId={clientId} plan={p} />
            ))}
          </div>
        )}
      </section>
      <section>
        <div className={s.secHead}>
          <h2>{t("klient.history.title")}</h2>
        </div>
        {history.length === 0 ? (
          <p className={s.sub}>{t("klient.history.empty")}</p>
        ) : (
          <Card pad={0}>
            <ul className={s.histList}>
              {history.map((h) => (
                <HistoryRow key={h.logId} item={h} />
              ))}
            </ul>
          </Card>
        )}
      </section>
    </div>
  );
}
