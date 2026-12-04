"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { PortalData } from "@/lib/portal/types";
import { HIDDEN_APPOINTMENT_COOKIE } from "@/lib/portal/appointmentNotice";
import { dismissCooperationNoticeAction } from "@/app/portal/actions";
import { setRestDayAction } from "@/app/portal/gamificationActions";
import { Avatar, Button, Card, PageHeader, useToast } from "../../ui";
import { Bar, Notice, SectionHead, fmtNum } from "../_ui/kui";
import { useIntlLocale, useK } from "../i18n";
import { Measurements } from "./Measurements";
import { PlanSwitch } from "./PlanSwitch";
import { OtherDoneCards, TodayWorkout } from "./TodayWorkout";
import { WeekStrip } from "./WeekStrip";
import type { ChallengeView, DiaryGlance, GamView, MissionView } from "./types";
import s from "./dnes.module.css";
import k from "../_ui/kui.module.css";

const cap = (str: string) => str.charAt(0).toUpperCase() + str.slice(1);

export function DnesView({
  data,
  diary,
  gam,
  missions,
  challenges,
  preview,
  hiddenAppointmentId,
  userName,
  aiKoucVisible,
}: {
  data: PortalData;
  diary: DiaryGlance | null;
  gam: GamView | null;
  missions: MissionView[];
  challenges: ChallengeView[];
  preview: boolean;
  hiddenAppointmentId: string;
  userName: string;
  aiKoucVisible: boolean;
}) {
  const t = useK();
  const locale = useIntlLocale();
  const router = useRouter();
  const [apptHidden, setApptHidden] = useState(false);
  const [, start] = useTransition();
  const { session, planChoice, today } = data;
  const d = new Date(`${today}T12:00:00Z`);
  const dateLabel = cap(d.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }));
  const appt = data.nextAppointment;
  const apptWhen = appt ? appointmentWhen(appt.startsAt, locale, t) : "";
  const purge = (iso: string) => new Date(new Date(iso).getTime() + 30 * 86_400_000).toLocaleDateString(locale);
  const planName = planChoice?.activePlanName ?? null;
  const planSwitch = planChoice ? <PlanSwitch choice={planChoice} preview={preview} /> : null;

  return (
    <div className={k.stackLg}>
      <PageHeader
        meta={dateLabel}
        title={t("nav.today")}
        actions={
          <Link href="/novy/klient/profil" className={s.hdrAvatar} aria-label={t("nav.profile")}>
            <Avatar name={userName || data.clientFirstName} size={40} />
          </Link>
        }
      />

      <div className={k.stack}>
        {data.deletionNotice && (
          <Notice tone="amber" icon="alert" title={data.deletionNotice.requestedBy === "trainer" ? t("today.removedByTrainer") : t("today.deletionInProgress")} action={<Link href="/novy/klient/profil" style={{ color: "var(--accent-ink)", fontWeight: 500 }}>{t("today.manageInProfile")}</Link>}>
            {t("today.deletionText", { date: purge(data.deletionNotice.requestedAt) })}
          </Notice>
        )}
        {!data.deletionNotice && data.cooperationEndedNotice && (
          <Notice
            tone="amber"
            icon="info"
            title={data.cooperationEndedNotice.removed ? t("today.coopRemoved") : t("today.coopEnded")}
            onClose={() => !preview && start(async () => { await dismissCooperationNoticeAction(); router.refresh(); })}
            closeLabel={t("common.close")}
          >
            {t("today.coopText")}
          </Notice>
        )}
        {data.coachNote && (
          <Card pad={16}>
            <div className={k.row} style={{ alignItems: "flex-start" }}>
              <Avatar name={data.coachNote.trainer ?? data.coachNote.initials} size={36} />
              <div>
                <p className={k.muted}>{data.coachNote.trainer ? t("today.trainerNamed", { name: data.coachNote.trainer }) : t("today.trainer")}</p>
                <p style={{ fontSize: 15, lineHeight: "22px", fontWeight: 400 }}>{data.coachNote.text}</p>
              </div>
            </div>
          </Card>
        )}
        {appt && appt.id !== hiddenAppointmentId && !apptHidden && (
          <Notice
            icon="calendar"
            tone="accent"
            title={appt.title}
            onClose={() => {
              document.cookie = `${HIDDEN_APPOINTMENT_COOKIE}=${encodeURIComponent(appt.id)}; path=/; max-age=${60 * 60 * 24 * 90}; samesite=lax`;
              setApptHidden(true);
            }}
            closeLabel={t("today.hideAppointment")}
          >
            {t("today.nextAppointment", { when: apptWhen })}
          </Notice>
        )}
      </div>

      {session ? (
        <div className={k.stack}>
          <TodayWorkout session={session} planName={planName} planSwitch={planSwitch} hints={data.workoutHints} preview={preview} />
          {session.otherToday && session.otherToday.length > 0 && <OtherDoneCards workouts={session.otherToday} preview={preview} />}
        </div>
      ) : (
        <Card pad={20}>
          <p className={k.muted}>{t("today.plan")}</p>
          <h2 style={{ fontSize: 22, fontWeight: 500, marginTop: 2 }}>{planName ? t("today.emptyNamed", { name: planName }) : data.hasTrainer ? t("today.onTheWay") : t("today.noPlan")}</h2>
          <p className={k.muted} style={{ marginTop: 6 }}>{data.hasTrainer ? t("today.emptyTrainer") : t("today.emptyOwn")}</p>
          <div className={k.row} style={{ marginTop: 16, gap: 8 }}>
            {!data.hasTrainer && (
              <Link href="/novy/klient/trening" className="" style={{ color: "var(--accent-ink)", fontWeight: 500 }}>
                {planName ? t("today.fillPlan") : t("today.createPlan")}
              </Link>
            )}
            {planSwitch}
          </div>
        </Card>
      )}
      {data.todayWorkouts && data.todayWorkouts.length > 0 && (
        <div className={k.stack}>
          <OtherDoneCards workouts={data.todayWorkouts} preview={preview} />
        </div>
      )}

      {diary && <NutritionGlance diary={diary} />}
      {gam && <GamificationCard gam={gam} preview={preview} />}

      <WeekStrip initial={data.week} streaks={data.streaks} preview={preview} today={today} />
      <Measurements today={today} history={data.bodyMetrics} preview={preview} />

      {missions.length > 0 && (
        <Card pad={20}>
          <SectionHead title={t("today.missions")} sub={t("today.missionsSub")} />
          <div className={k.stack}>
            {missions.map((m) => (
              <div key={m.id}>
                <div className={k.row} style={{ justifyContent: "space-between", fontSize: 14, marginBottom: 6 }}>
                  <span>{m.text}</span>
                  <span className={k.muted}>{m.progressText}</span>
                </div>
                <Bar value={m.value} max={m.goal} label={m.text} />
              </div>
            ))}
          </div>
        </Card>
      )}
      {challenges.length > 0 && (
        <Card pad={20}>
          <SectionHead title={t("today.challenges")} />
          <div className={k.stack}>
            {challenges.map((c) => (
              <div key={c.id}>
                <div className={k.row} style={{ justifyContent: "space-between", fontSize: 14, marginBottom: 6 }}>
                  <span style={{ fontWeight: 500 }}>{c.name}</span>
                  <span className={k.muted}>{c.value}/{c.target}</span>
                </div>
                <Bar value={c.value} max={c.target} label={c.name} />
                <p className={k.muted} style={{ marginTop: 6 }}>{c.metricText} · {c.footText}</p>
              </div>
            ))}
          </div>
        </Card>
      )}

      {aiKoucVisible && (
        <Link href="/novy/klient/spravy/ai-kouc" className={k.linkRow} style={{ paddingBottom: 8 }}>
          <span>{t("today.askCoach")}</span>
          <span aria-hidden="true">→</span>
        </Link>
      )}
    </div>
  );
}

function appointmentWhen(iso: string, locale: string, t: ReturnType<typeof useK>): string {
  const start = new Date(iso);
  const now = new Date();
  const time = start.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  if (start.toDateString() === now.toDateString()) return t("today.todayAt", { time });
  if (start.toDateString() === new Date(now.getTime() + 86_400_000).toDateString()) return t("today.tomorrowAt", { time });
  return t("today.dayAt", { day: start.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "numeric" }), time });
}

function NutritionGlance({ diary }: { diary: DiaryGlance }) {
  const t = useK();
  const locale = useIntlLocale();
  return (
    <Link href="/novy/klient/strava/dennik" style={{ textDecoration: "none", color: "inherit" }} aria-label={t("today.openDiary")}>
      <Card pad={20}>
        <div className={s.kcalRow}>
          <span className={s.kcalMain}>
            {fmtNum(Math.round(diary.kcal), locale, 0)}
            {diary.goalKcal != null && <span className={s.kcalOf}>{t("today.ofKcal", { goal: fmtNum(diary.goalKcal, locale, 0) })}</span>}
          </span>
          <span className={k.muted}>{t("nav.food")}</span>
        </div>
        <div className={s.macros}>
          {diary.macros.map((m) => (
            <div key={m.key} className={s.macro}>
              <div className={s.macroTop}>
                <span>{t(`macro.${m.key}` as "macro.protein")}</span>
                <span>{t("macro.grams", { value: fmtNum(m.value, locale, 0) })}</span>
              </div>
              {m.goal != null && <Bar value={m.value} max={m.goal} label={t(`macro.${m.key}` as "macro.protein")} />}
            </div>
          ))}
        </div>
      </Card>
    </Link>
  );
}

function GamificationCard({ gam, preview }: { gam: GamView; preview: boolean }) {
  const t = useK();
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const toggleRest = (next: boolean) => {
    if (preview) return toast(t("common.previewNoSave"));
    start(async () => {
      const res = await setRestDayAction(next);
      if (res.ok) {
        setErr(null);
        router.refresh();
      } else setErr(t("today.restError"));
    });
  };
  return (
    <Card pad={20}>
      <SectionHead title={t("today.dayGoals")} sub={gam.weekLine} />
      <div className={s.ringRows}>
        {gam.rings.map((r) => (
          <div key={r.id} className={s.ringRow}>
            <span>{r.label}</span>
            <span className={s.ringVal}>{r.hint}</span>
            <Bar value={r.value} max={r.goal} label={r.label} accent={r.done} />
          </div>
        ))}
      </div>
      {gam.rest.available && !gam.rest.workoutToday && (
        <div style={{ marginTop: 14 }}>
          <Button variant="secondary" size="sm" busy={pending} onClick={() => toggleRest(!gam.rest.active)}>
            {gam.rest.active ? t("today.restUndo") : t("today.restButton")}
          </Button>
          {gam.rest.active && <span className={k.muted} style={{ marginLeft: 10 }}>{t("today.restActive")}</span>}
          {err && <p role="alert" style={{ color: "var(--error)", fontSize: 14, marginTop: 6 }}>{err}</p>}
        </div>
      )}
      <div className={s.level}>
        <div className={s.levelHead}>
          <span>{gam.levelLine}</span>
          <span>{gam.xpLine}</span>
        </div>
        <Bar value={gam.levelPercent} max={100} label={gam.levelLine} />
        <div className={s.levelFoot}>
          <span>{gam.toNextLine}</span>
          <Link href="/novy/klient/profil/uspechy" style={{ color: "var(--accent-ink)", fontWeight: 500 }}>
            {gam.badgesLine}
          </Link>
        </div>
        {gam.nextLine && <p className={k.muted} style={{ marginTop: 8 }}>{gam.nextLine}</p>}
        {gam.freezeLine && <p className={k.muted}>{gam.freezeLine}</p>}
      </div>
    </Card>
  );
}
