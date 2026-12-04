"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { PortalTrainingData } from "@/lib/portal/types";
import type { ExerciseDetail } from "@/lib/exercises";
import { displayExerciseName } from "@/lib/exercises";
import type { ExerciseOption } from "@/lib/portal/types";
import { chooseActivePlanAction, getExerciseDetailAction, getExerciseLibraryAction } from "@/app/portal/trening/actions";
import { markWorkoutStarted } from "@/app/portal/workoutSession";
import { Badge, Button, Card, EmptyState, GlassBadge, Icon, PageHeader, Select, Sheet, useToast } from "../../ui";
import { SectionHead } from "../_ui/kui";
import { useIntlLocale, useK } from "../i18n";
import s from "./trening.module.css";
import k from "../_ui/kui.module.css";

export function TreningView({ data, preview }: { data: PortalTrainingData; preview: boolean }) {
  const t = useK();
  const locale = useIntlLocale();
  const router = useRouter();
  const toast = useToast();
  const [planId, setPlanId] = useState(data.activePlanId ?? data.plans[0]?.id ?? "");
  const [pending, start] = useTransition();
  const plan = data.plans.find((p) => p.id === planId) ?? null;
  // „na rade“ = prvý neodcvičený deň aktívneho plánu
  const nextDayId = plan?.isActive ? (plan.days.find((d) => !d.done)?.id ?? null) : null;

  function activate() {
    if (!plan) return;
    if (preview) return toast(t("common.previewNoSave"));
    start(async () => {
      await chooseActivePlanAction(plan.id);
      router.refresh();
    });
  }

  function begin(dayId: string) {
    markWorkoutStarted(dayId);
    router.push("/novy/klient/dnes" + (preview ? "?preview=ok" : ""));
  }

  return (
    <div className={k.stackLg}>
      <PageHeader title={t("train.title")} meta={t("train.meta")} />

      {data.plans.length === 0 ? (
        <Card pad={0}>
          <EmptyState icon="dumbbell" title={t("train.emptyTitle")} text={data.hasTrainer === false ? t("train.emptyOwn") : t("train.emptyTrainer")} />
        </Card>
      ) : (
        <>
          <div className={k.stack}>
            <Select label={t("train.plan")} value={planId} onChange={(e) => setPlanId(e.target.value)}>
              {data.plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
            {plan && (
              <div className={k.inline}>
                <Badge tone={plan.source === "trainer" ? "neutral" : "accent"}>{plan.source === "trainer" ? t("train.fromTrainer") : t("train.own")}</Badge>
                {plan.isActive ? <Badge tone="moss">{t("train.active")}</Badge> : (
                  <Button size="sm" variant="secondary" busy={pending} onClick={activate}>
                    {t("train.setActive")}
                  </Button>
                )}
              </div>
            )}
          </div>

          {plan?.days.map((day) => (
            <Card key={day.id} pad={20}>
              <div className={s.dayHead}>
                <div>
                  <h2 className={s.dayName}>{day.name}</h2>
                  <p className={k.muted}>{t("train.exerciseCount", { count: day.exercises.length })}</p>
                </div>
                {day.done ? <Badge tone="moss">{day.doneToday ? t("train.doneToday") : t("train.done")}</Badge> : day.id === nextDayId ? <Badge tone="accent">{t("train.next")}</Badge> : null}
              </div>
              <ul className={s.exList}>
                {day.exercises.map((ex) => (
                  <li key={ex.idx} className={s.ex}>
                    <span>{ex.name}</span>
                    <span className={s.exMeta}>{[ex.scheme, ex.load].filter(Boolean).join(" · ")}</span>
                  </li>
                ))}
              </ul>
              {day.lastLog?.completedAt && (
                <p className={s.last}>
                  {t("train.last", { date: new Date(day.lastLog.completedAt).toLocaleDateString(locale) })}
                  {day.lastLog.rpe != null ? ` · ${t("done.rpe", { rpe: day.lastLog.rpe })}` : ""}
                </p>
              )}
              {day.id === nextDayId && (
                <div style={{ marginTop: 16 }}>
                  <Button block onClick={() => begin(day.id)}>
                    {t("today.start")}
                  </Button>
                </div>
              )}
            </Card>
          ))}
        </>
      )}

      <Library preview={preview} />
    </div>
  );
}

function Library({ preview }: { preview: boolean }) {
  const t = useK();
  const [open, setOpen] = useState(false);
  const [lib, setLib] = useState<ExerciseOption[] | null>(null);
  const [q, setQ] = useState("");
  const [detail, setDetail] = useState<ExerciseDetail | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [limit, setLimit] = useState(10);

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (next && !lib && !preview) setLib(await getExerciseLibraryAction());
    if (next && preview) setLib([]);
  }

  async function show(id: string) {
    if (preview) return;
    setDetailOpen(true);
    setDetail(null);
    setDetail(await getExerciseDetailAction(id));
  }

  const query = q.trim().toLowerCase();
  const items = (lib ?? []).filter((e) => !query || displayExerciseName(e.name, e.nameSk).toLowerCase().includes(query));

  return (
    <Card pad={20}>
      <SectionHead
        title={t("train.library")}
        sub={t("train.librarySub")}
        action={
          <Button variant="secondary" size="sm" onClick={toggle} aria-expanded={open}>
            {open ? t("common.close") : t("train.libraryOpen")}
          </Button>
        }
      />
      {open && (
        <>
          <input className={k.field} value={q} onChange={(e) => { setQ(e.target.value); setLimit(10); }} placeholder={t("train.search")} aria-label={t("train.search")} />
          {lib === null ? (
            <p className={k.muted} style={{ marginTop: 12 }}>{t("common.loading")}</p>
          ) : items.length === 0 ? (
            <p className={k.muted} style={{ marginTop: 12 }}>{t("train.noResults")}</p>
          ) : (
            <div style={{ marginTop: 8 }}>
              {items.slice(0, limit).map((e) => (
                <button key={e.id} type="button" className={s.libItem} onClick={() => show(e.id)}>
                  <span>{displayExerciseName(e.name, e.nameSk)}</span>
                  <span className={s.libMeta}>{e.muscleGroup}</span>
                </button>
              ))}
              {items.length > limit && (
                <Button variant="ghost" size="sm" onClick={() => setLimit(limit + 10)}>
                  <Icon name="chevronDown" size={16} />
                  {t("train.more")}
                </Button>
              )}
            </div>
          )}
        </>
      )}
      <Sheet open={detailOpen} onClose={() => setDetailOpen(false)} title={detail ? displayExerciseName(detail.name, detail.nameSk) : t("common.loading")} closeLabel={t("common.close")}>
        {detail && (
          <div>
            {detail.images[0] && (
              <div style={{ position: "relative" }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className={s.detailImg} src={detail.images[0]} alt="" />
                {detail.muscleGroup && <GlassBadge style={{ position: "absolute", left: 10, bottom: 10 }}>{detail.muscleGroup}</GlassBadge>}
              </div>
            )}
            {detail.muscleGroup && !detail.images[0] && <p className={k.muted} style={{ marginTop: 8 }}>{detail.muscleGroup}</p>}
            {detail.instructions.length > 0 && (
              <ol className={s.steps}>
                {detail.instructions.map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ol>
            )}
          </div>
        )}
      </Sheet>
    </Card>
  );
}
