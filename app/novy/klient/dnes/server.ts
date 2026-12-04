import { getTranslations } from "next-intl/server";
import { createClient, getMyClient } from "@/lib/supabase/server";
import { getUser } from "../../safeUser";
import { syncMissions } from "@/lib/gamification/missionsServer";
import { loadClientChallenges } from "@/lib/gamification/challengesServer";
import { displayAmount } from "@/lib/gamification/badges";
import { intlLocale, type Locale } from "@/lib/i18n/locales";
import type { GamificationHome } from "@/lib/gamification/stats";
import type { PortalDiaryData } from "@/lib/portal/types";
import { todayIso } from "@/lib/reports/period";
import type { ChallengeView, DiaryGlance, GamView, MissionView } from "./types";

export function diaryGlance(d: PortalDiaryData): DiaryGlance {
  return {
    kcal: d.totals.kcal,
    goalKcal: d.goal?.caloriesTarget ?? null,
    macros: [
      { key: "protein", value: d.totals.proteinG, goal: d.goal?.proteinG ?? null },
      { key: "carbs", value: d.totals.carbsG, goal: d.goal?.carbsG ?? null },
      { key: "fat", value: d.totals.fatG, goal: d.goal?.fatG ?? null },
    ],
  };
}

/** Preložený pohľad na gamifikáciu — texty z existujúceho menného priestoru `gamification`. */
export async function gamView(home: GamificationHome, freezes: number | null): Promise<GamView> {
  const t = await getTranslations("gamification");
  const td = await getTranslations("gamification.daily");
  const { detail } = home;
  const next = home.next[0];
  return {
    rings: home.rings.map((r) => ({
      id: r.id,
      label: td(r.id),
      value: r.value,
      goal: r.goal,
      fraction: r.fraction,
      done: r.done,
      hint: r.id === "protein" ? td("proteinHint", { value: r.value, goal: r.goal }) : td("value", { value: r.value, goal: r.goal }),
    })),
    weekLine: td("weekLine", { done: home.week.done, target: home.week.target }),
    levelLine: t("levelDetail.detail", { n: detail.n, title: t(`levelTitles.${detail.n}` as never) }),
    xpLine: t("level.xp", { xp: home.level.xp }),
    levelPercent: Math.round(detail.fraction * 100),
    toNextLine: detail.nextN != null && detail.toNext != null ? t("levelDetail.toNext", { count: detail.toNext, n: detail.nextN }) : t("level.max"),
    badgesLine: t("home.badges", { count: home.badgeCount, total: home.badgeTotal }),
    nextLine: next
      ? t("next.line", {
          amount: t(`next.units.${next.unit}` as never, { count: displayAmount(next.unit, next.remaining) } as never),
          name: t(`badges.${next.id}.name` as never),
        })
      : null,
    freezeLine: freezes != null && freezes > 0 ? t("freeze.chip", { count: freezes }) : null,
    rest: home.rest,
  };
}

/** Misie týždňa a výzvy trénera (rovnaké loadery ako pôvodný portál; v náhľade sa nevolajú). */
export async function loadMissionsAndChallenges(locale: Locale): Promise<{ missions: MissionView[]; challenges: ChallengeView[] }> {
  const {
    data: { user },
  } = await getUser();
  if (!user) return { missions: [], challenges: [] };
  const { data: client } = await getMyClient(user.id);
  if (!client) return { missions: [], challenges: [] };
  const supabase = await createClient();
  const [res, items] = await Promise.all([
    syncMissions(supabase, { clientId: client.id, activePlanId: client.active_plan_id ?? null }, todayIso()),
    loadClientChallenges(supabase, client.id, client.trainer_id ?? null, todayIso()),
  ]);
  const tm = await getTranslations("gamification.missions");
  const tc = await getTranslations("gamification.challenges");
  const short = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(intlLocale(locale), { day: "numeric", month: "numeric", timeZone: "UTC" });
  const missions: MissionView[] = (res?.views ?? []).map((v) => {
    const goal = v.progress.goal;
    const done = v.completedAt != null || v.progress.done;
    const text = tm(`kind.${v.kind}` as never, { n: v.target, exercise: v.params.exerciseName ?? "", kg: v.target } as never);
    const value = done ? goal : v.progress.value;
    return { id: v.id, text, value, goal, done, progressText: v.kind === "volume" ? tm("progressKg", { value, goal }) : tm("progress", { value, goal }) };
  });
  const challenges: ChallengeView[] = items.slice(0, 3).map((c) => ({
    id: c.id,
    name: c.name,
    value: c.progress.value,
    target: c.target,
    done: c.state === "done",
    metricText: (tc as unknown as (k: string, v: { target: number }) => string)(`metric.${c.metric}`, { target: c.target }),
    footText: c.state === "done" ? tc("done") : c.state === "upcoming" ? tc("startsOn", { date: short(c.startsOn) }) : tc("endsOn", { date: short(c.endsOn) }),
  }));
  return { missions, challenges };
}
