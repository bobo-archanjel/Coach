"use client";

import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState, useTransition } from "react";
import { Badge, Button, Card, EmptyState, PageHeader, Select, Textarea, TextField, NumberField, Checkbox } from "../../ui";
import { useBilling } from "@/app/dashboard/BillingContext";
import { createChallengeAction, deleteChallengeAction, endChallengeAction } from "@/app/dashboard/vyzvy/actions";
import { CHALLENGE_METRICS, targetBounds, type ChallengeMetric } from "@/lib/gamification/challenges";
import { intlLocale, type Locale } from "@/lib/i18n/locales";
import type { TrainerChallenge } from "@/lib/gamification/challengesServer";
import type { ChallengesData } from "../_data-ostatne/ostatne";
import { ClientPicker } from "./Common";
import o from "./o.module.css";

/** /novy/trener/vyzvy — výzvy pre klientov: nová výzva a zoznam s progresom účastníkov. Limity tarify znova overuje server. */
export function ChallengesView({ data }: { data: ChallengesData }) {
  const t = useTranslations("gamification.challenges");
  const items = data.challenges ?? [];
  const active = items.filter((c) => c.status === "active").length;
  const formRef = useRef<HTMLDivElement>(null);

  return (
    <div className={o.page}>
      <PageHeader meta={t("page.subtitle")} title={t("page.title")} />
      {data.challenges === null && <p className={`${o.notice} ${o.noticeWarn}`}>{t("trainer.unavailable")}</p>}

      <Card>
        <div className={o.cardHead}>
          <h2 className={o.h2}>{t("trainer.newTitle")}</h2>
          <Badge tone={active >= data.maxActive ? "amber" : "neutral"}>{t("trainer.counter", { active, max: data.maxActive })}</Badge>
        </div>
        <div ref={formRef}>
          {active > data.maxActive && <p className={`${o.notice} ${o.noticeWarn}`}>{t("trainer.overLimit", { active, max: data.maxActive })}</p>}
          {active >= data.maxActive ? (
            <p className={o.notice}>{data.limited ? t("errors.limitOne") : t("errors.limit", { max: data.maxActive })}</p>
          ) : data.clients.length === 0 ? (
            <p className={o.notice}>{t("trainer.noClients")}</p>
          ) : (
            <ChallengeForm data={data} />
          )}
        </div>
      </Card>

      <Card pad={0}>
        <div className={o.groupHead}>
          <h2 className={o.h2}>{t("trainer.listTitle")}</h2>
        </div>
        <ChallengeList items={items} />
      </Card>
    </div>
  );
}

function ChallengeForm({ data }: { data: ChallengesData }) {
  const t = useTranslations("gamification.challenges");
  const router = useRouter();
  const readOnly = useBilling().readOnly;
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [metric, setMetric] = useState<ChallengeMetric>(data.allowedTypes[0] ?? "workouts");
  const [target, setTarget] = useState("8");
  const [startsOn, setStartsOn] = useState(data.today);
  const [endsOn, setEndsOn] = useState(data.defaultEnd);
  const [everyone, setEveryone] = useState(true);
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  const bounds = startsOn && endsOn && endsOn >= startsOn ? targetBounds(metric, startsOn, endsOn) : null;

  return (
    <form
      className={o.stack}
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        setDone(false);
        start(async () => {
          const res = await createChallengeAction({ name, description, metric, target: Number(target), startsOn, endsOn, allClients: everyone || !data.canSelectClients, clientIds: everyone || !data.canSelectClients ? [] : selected });
          if (res.error) return setError(res.error);
          setDone(true);
          setName("");
          setDescription("");
          router.refresh();
        });
      }}
    >
      <div className={`${o.fieldGrid} ${o.fieldGrid2}`}>
        <TextField label={t("form.name")} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required placeholder={t("form.namePlaceholder")} />
        <Select label={t("form.metric")} value={metric} onChange={(e) => setMetric(e.target.value as ChallengeMetric)}>
          {CHALLENGE_METRICS.map((m) => (
            <option key={m} value={m} disabled={!data.allowedTypes.includes(m)}>
              {t(`metricName.${m}`)}
              {data.allowedTypes.includes(m) ? "" : ` (${t("form.fromPro")})`}
            </option>
          ))}
        </Select>
        <NumberField label={t("form.target")} value={target} onChange={(e) => setTarget(e.target.value)} required hint={bounds ? t("form.targetHint", { min: bounds.min, max: bounds.max }) : t(`metricHint.${metric}`)} />
        <TextField label={t("form.startsOn")} type="date" value={startsOn} min={data.today} onChange={(e) => setStartsOn(e.target.value)} required hint={t("form.startsOnHint")} />
        <TextField label={t("form.endsOn")} type="date" value={endsOn} min={startsOn} onChange={(e) => setEndsOn(e.target.value)} required />
      </div>
      <p className={o.muted}>{t(`metricHint.${metric}`)}</p>
      <Textarea label={t("form.description")} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} rows={2} />
      {data.canSelectClients ? (
        <div className={o.stack} style={{ gap: 8 }}>
          <span style={{ fontSize: 14, fontWeight: 500 }}>{t("form.who")}</span>
          <Checkbox checked={everyone} onChange={(e) => setEveryone(e.target.checked)}>
            {t("form.everyone")}
          </Checkbox>
          {!everyone && <ClientPicker clients={data.clients} selected={selected} onChange={setSelected} />}
        </div>
      ) : (
        <p className={o.muted}>{t("form.everyoneOnly")}</p>
      )}
      {error && (
        <p className={o.err} role="alert">
          {error}
        </p>
      )}
      {done && (
        <p className={o.ok} role="status">
          {t("form.created")}
        </p>
      )}
      <div>
        <Button type="submit" busy={pending} disabled={readOnly}>
          {pending ? t("form.creating") : t("form.create")}
        </Button>
      </div>
    </form>
  );
}

function ChallengeList({ items }: { items: TrainerChallenge[] }) {
  const t = useTranslations("gamification.challenges");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const readOnly = useBilling().readOnly;
  const [confirm, setConfirm] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const fmt = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(intlLocale(locale), { day: "numeric", month: "numeric", year: "numeric", timeZone: "UTC" });
  const run = (fn: () => Promise<{ error: string | null }>) =>
    start(async () => {
      setError(null);
      const res = await fn();
      if (res.error) setError(res.error);
      else {
        setConfirm(null);
        router.refresh();
      }
    });

  if (items.length === 0) return <EmptyState icon="users" title={t("trainer.empty")} />;

  return (
    <div>
      {items.map((c) => (
        <article key={c.id} style={{ padding: "16px 20px", borderTop: "1px solid var(--line)" }} data-challenge={c.id}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start" }}>
            <div style={{ minWidth: 0 }}>
              <div className={o.h3}>{c.name}</div>
              <div className={o.muted}>
                {t(`metricName.${c.metric}`)} · {t("trainer.targetOf", { target: c.target })} · {fmt(c.startsOn)} – {fmt(c.endsOn)}
              </div>
            </div>
            <Badge tone={c.phase === "active" ? "accent" : "neutral"}>{t(`phase.${c.phase}`)}</Badge>
          </div>
          {c.description && (
            <p className={o.sub} style={{ marginTop: 8 }}>
              {c.description}
            </p>
          )}
          <p className={o.sub} style={{ marginTop: 8 }}>
            {t("trainer.doneOf", { done: c.doneCount, total: c.participants.length })}
          </p>
          {c.participants.length > 0 && (
            <div style={{ marginTop: 8 }}>
              <Button variant="ghost" size="sm" onClick={() => setOpen(open === c.id ? null : c.id)} aria-expanded={open === c.id}>
                {t("trainer.progress")}
              </Button>
              {open === c.id && (
                <ul style={{ listStyle: "none", margin: "8px 0 0", padding: 0, display: "grid", gap: 10 }}>
                  {c.participants.map((p) => {
                    const pct = Math.round(p.fraction * 100);
                    return (
                      <li key={p.clientId} style={{ display: "grid", gridTemplateColumns: "minmax(80px, 160px) 1fr 64px", gap: 12, alignItems: "center", fontSize: 14 }}>
                        <span>{p.name}</span>
                        <div className={o.bar} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`${p.name}: ${pct} %`}>
                          <span className={`${o.barFill} ${p.done ? "" : o.barMuted}`} style={{ width: `${pct}%` }} />
                        </div>
                        <span className={`${o.muted} ${o.num}`} style={{ textAlign: "right" }}>
                          {p.done ? t("trainer.partDone") : `${p.value}/${c.target}`}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
          <div className={o.actions} style={{ marginTop: 12 }}>
            {c.status === "active" && (
              <Button variant="secondary" size="sm" disabled={pending || readOnly} onClick={() => run(() => endChallengeAction(c.id))}>
                {t("trainer.end")}
              </Button>
            )}
            {confirm === c.id ? (
              <>
                <Button size="sm" disabled={pending || readOnly} onClick={() => run(() => deleteChallengeAction(c.id))}>
                  {t("trainer.deleteConfirm")}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirm(null)}>
                  {t("trainer.cancel")}
                </Button>
              </>
            ) : (
              <Button variant="ghost" size="sm" disabled={pending || readOnly} onClick={() => setConfirm(c.id)}>
                {t("trainer.delete")}
              </Button>
            )}
          </div>
        </article>
      ))}
      {error && (
        <p className={o.err} role="alert" style={{ padding: "0 20px 16px" }}>
          {error}
        </p>
      )}
    </div>
  );
}
