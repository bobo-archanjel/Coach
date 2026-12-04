import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getNutritionAdherence, getTrainingAdherence } from "@/lib/dashboard/adherence";
import { getAllStrengthProgress, getBodyMetrics } from "@/lib/dashboard/bodyMetrics";
import { getPlanCompletion } from "@/lib/dashboard/planCompletion";
import { attachDoneComments, buildDoneDays } from "@/lib/dashboard/planDoneDays";
import { getActiveMealPlanIds } from "@/lib/dashboard/activeMealPlan";
import { mealPlanAvgDayKcal } from "@/lib/meals";
import { resolveActivePlanId, resolveTrainerActiveMealPlanId } from "@/lib/portal/activePlan";

/* Detail klienta — kópia dopytov z app/dashboard/klienti/[id]/page.tsx (plány + odcvičenosť, história tréningov
   s komentármi, výživový profil, jedálničky, súkromná poznámka, adherencia, merania, sila). */

export type HistoryExercise = {
  name: string;
  status: "planned" | "extra" | "skipped";
  rows: { index: number; plannedReps: string | null; plannedLoad: number | null; reps: number | null; weight: number | null }[];
};
export type HistoryItem = {
  logId: string;
  planName: string;
  dayName: string;
  completedAt: string;
  rpe: number | null;
  note: string | null;
  exercises: HistoryExercise[];
  comment: string | null;
  /** false = tabuľka komentárov ešte neexistuje (pred migráciou 0092) */
  commentsAvailable: boolean;
};
export type PlanItem = {
  id: string;
  name: string;
  published: boolean;
  isActive: boolean;
  allDone: boolean;
  completed: number;
  total: number;
  hasCompleted: boolean;
  days: { id: string; name: string; done: boolean }[];
};
export type NutritionData = {
  sex: string; age: number; weight_kg: number; height_cm: number; activity_level: string; goal: string;
  bmr: number; tdee: number; calories_target: number; protein_g: number; carbs_g: number; fat_g: number; notes: string | null;
};
export type MealPlanItem = { id: string; name: string; createdAt: string; published: boolean; isActive: boolean; avgKcal: number | null; days: number };

export type ClientDetail = {
  client: {
    id: string; fullName: string; goal: string | null; since: string; age: number | null; weightKg: number | null; heightCm: number | null;
    endedAt: string | null; deletionRequestedAt: string | null; deletionRequestedBy: "trainer" | "client" | null; hasAccount: boolean;
  };
  plans: PlanItem[];
  history: HistoryItem[];
  nutrition: NutritionData | null;
  ownGoal: { calories_target: number; protein_g: number; carbs_g: number; fat_g: number } | null;
  mealPlans: MealPlanItem[];
  privateNote: string | null;
  analytics: {
    trainPct30: number | null;
    planPct30: number | null;
    foodPct30: number | null;
    metrics: { measuredOn: string; weightKg: number | null }[];
    prs: { exercise: string; bestWeightKg: number; reps: number | null; achievedOn: string }[];
  };
};

export async function loadClientDetail(supabase: SupabaseClient, id: string): Promise<ClientDetail | null> {
  const analyticsData = Promise.all([getNutritionAdherence(id), getTrainingAdherence(id), getBodyMetrics(id), getAllStrengthProgress(id)]);
  analyticsData.catch(() => {});

  const plansWithCompletion = supabase
    .from("workout_plans")
    .select("id, name, created_at, published, workout_days(id, name, day_number)")
    .eq("client_id", id)
    .is("edit_of", null)
    .order("created_at", { ascending: false })
    .then(async ({ data: plans }) => {
      const planCompletion = await getPlanCompletion(
        supabase,
        (plans ?? []).map((p) => ({ id: p.id as string, dayIds: ((p.workout_days as unknown as { id: string }[] | null) ?? []).map((d) => d.id) })),
      );
      const doneDayIds = [...planCompletion.values()].flatMap((c) => c.doneDayIds);
      const { data: doneLogs } = doneDayIds.length
        ? await supabase
            .from("workout_logs")
            .select("id, workout_day_id, completed_at, performed_on, plan_snapshot, entries, rpe, note, edited_at")
            .in("workout_day_id", doneDayIds)
            .eq("status", "completed")
            .order("completed_at", { ascending: false })
        : { data: [] };
      return { plans, planCompletion, doneDays: await attachDoneComments(supabase, buildDoneDays(doneLogs ?? [])) };
    });

  const [{ data: client }, { plans, planCompletion, doneDays }, { data: nutrition }, { data: privateNote }, { data: mealPlans }, { data: nutritionNote }, { data: ownGoalRow }, activeMealIds] =
    await Promise.all([
      supabase
        .from("clients")
        .select("id, full_name, goal, created_at, paired_at, age, weight_kg, height_cm, ended_at, deletion_requested_at, deletion_requested_by, active_plan_id, user_id")
        .eq("id", id)
        .maybeSingle(),
      plansWithCompletion,
      supabase.from("nutrition_profiles").select("sex, age, weight_kg, height_cm, activity_level, goal, bmr, tdee, calories_target, protein_g, carbs_g, fat_g").eq("client_id", id).maybeSingle(),
      supabase.from("trainer_private_notes").select("notes").eq("client_id", id).eq("scope", "client").maybeSingle(),
      supabase.from("meal_plans").select("id, name, created_at, published, meal_days(meals)").eq("client_id", id).order("created_at", { ascending: false }),
      supabase.from("trainer_private_notes").select("notes").eq("client_id", id).eq("scope", "nutrition").maybeSingle(),
      supabase.from("client_macro_goals").select("active, calories_target, protein_g, carbs_g, fat_g").eq("client_id", id).maybeSingle(),
      getActiveMealPlanIds(supabase, [id]),
    ]);
  if (!client) return null;

  const published = (plans ?? []).filter((p) => p.published);
  const activePlanId = resolveActivePlanId(client.active_plan_id as string | null, published as never);
  const activeMealPlanId = resolveTrainerActiveMealPlanId(activeMealIds.get(id), (mealPlans ?? []).filter((p) => p.published) as never);

  const history: HistoryItem[] = [];
  const planItems: PlanItem[] = (plans ?? []).map((p) => {
    const days = ((p.workout_days as unknown as { id: string; name: string; day_number: number }[] | null) ?? []).slice().sort((a, b) => a.day_number - b.day_number);
    const done = planCompletion.get(p.id as string);
    const doneSet = new Set(done?.doneDayIds ?? []);
    for (const d of days) {
      const dd = doneDays[d.id];
      if (!dd) continue;
      history.push({
        logId: dd.logId,
        planName: p.name as string,
        dayName: d.name,
        completedAt: dd.completedAt,
        rpe: dd.rpe,
        note: dd.note,
        exercises: dd.compare.exercises.map((e) => ({
          name: e.name,
          status: e.status,
          rows: e.rows.map((r) => ({ index: r.index, plannedReps: r.planned?.reps ?? null, plannedLoad: r.planned?.loadKg ?? null, reps: r.actual?.reps ?? null, weight: r.actual?.weight ?? null })),
        })),
        comment: dd.comments?.whole?.body ?? null,
        commentsAvailable: dd.comments !== undefined,
      });
    }
    return {
      id: p.id as string,
      name: p.name as string,
      published: Boolean(p.published),
      isActive: Boolean(p.published) && p.id === activePlanId,
      allDone: done?.allDone ?? false,
      completed: done?.completedDays ?? 0,
      total: days.length,
      hasCompleted: (done?.completedDays ?? 0) > 0,
      days: days.map((d) => ({ id: d.id, name: d.name, done: doneSet.has(d.id) })),
    };
  });
  history.sort((a, b) => b.completedAt.localeCompare(a.completedAt));

  const [adh, train, metrics, strength] = await analyticsData;
  return {
    client: {
      id: client.id as string,
      fullName: client.full_name as string,
      goal: (client.goal as string | null) ?? null,
      since: ((client.paired_at as string | null) ?? (client.created_at as string)) as string,
      age: (client.age as number | null) ?? null,
      weightKg: (client.weight_kg as number | null) ?? null,
      heightCm: (client.height_cm as number | null) ?? null,
      endedAt: (client.ended_at as string | null) ?? null,
      deletionRequestedAt: (client.deletion_requested_at as string | null) ?? null,
      deletionRequestedBy: (client.deletion_requested_by as "trainer" | "client" | null) ?? null,
      hasAccount: client.user_id != null,
    },
    plans: planItems,
    history,
    nutrition: nutrition ? ({ ...nutrition, notes: nutritionNote?.notes ?? null } as NutritionData) : null,
    ownGoal: ownGoalRow?.active
      ? { calories_target: Number(ownGoalRow.calories_target), protein_g: Number(ownGoalRow.protein_g), carbs_g: Number(ownGoalRow.carbs_g), fat_g: Number(ownGoalRow.fat_g) }
      : null,
    mealPlans: (mealPlans ?? []).map((m) => {
      const days = (m.meal_days as unknown as { meals: unknown }[] | null) ?? [];
      return { id: m.id as string, name: m.name as string, createdAt: m.created_at as string, published: Boolean(m.published), isActive: m.id === activeMealPlanId, avgKcal: mealPlanAvgDayKcal(days as never), days: days.length };
    }),
    privateNote: privateNote?.notes ?? null,
    analytics: {
      trainPct30: train?.window30.pct ?? null,
      planPct30: train?.planCompletion.window30.pct ?? null,
      foodPct30: adh?.window30.pct ?? null,
      metrics: (metrics ?? []).map((m) => ({ measuredOn: m.measuredOn, weightKg: m.weightKg })),
      prs: (strength?.prs ?? []).map((p) => ({ exercise: p.exercise, bestWeightKg: p.bestWeightKg, reps: p.reps ?? null, achievedOn: p.achievedOn })),
    },
  };
}
