import "server-only";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getUser } from "../../safeUser";
import { tryCreateAdminClient } from "@/lib/supabase/admin";
import { getTrainerExerciseLibrary } from "@/lib/exerciseLibrary";
import { attachDoneComments, buildDoneDays, fetchPlanLogs, toProgressionDays } from "@/lib/dashboard/planDoneDays";
import { getPlanCompletion } from "@/lib/dashboard/planCompletion";
import { listPlanRecipients } from "@/lib/planRecipients";
import { getPlanReview } from "@/lib/portal/planReviewData";
import type { BuilderData, BuilderDay, ClientOption, DoneDayView, LibItem, PlanListItem, ReportData, TemplateItem, WorkoutExerciseEntry } from "./_ui/types";
import { PREVIEW_CLIENTS, PREVIEW_PLANS, PREVIEW_TEMPLATES, previewBuilder, previewReport } from "../_preview/treningy";

type Sb = Awaited<ReturnType<typeof createClient>>;
type SP = { preview?: string };

/** Dev náhľad (?preview=…) — bez session a len mimo produkcie. */
export const previewOf = (sp: SP): string | null => (process.env.NODE_ENV !== "production" && sp.preview ? sp.preview : null);

async function trainer(): Promise<{ supabase: Sb; userId: string }> {
  const {
    data: { user },
  } = await getUser();
  if (!user) redirect("/novy/prihlasenie");
  return { supabase: await createClient(), userId: user.id };
}

async function loadClients(supabase: Sb, userId: string): Promise<ClientOption[]> {
  // zdroj: app/dashboard/treningy/page.tsx — nutrition_profiles(sex) len na predvyplnenie zamerania AI plánu
  const { data } = await supabase.from("clients").select("id, full_name, nutrition_profiles(sex)").eq("trainer_id", userId).order("full_name");
  return (data ?? []).map((c) => {
    const p = c.nutrition_profiles as unknown as { sex: "muz" | "zena" } | { sex: "muz" | "zena" }[] | null;
    return { id: c.id, full_name: c.full_name, sex: (Array.isArray(p) ? p[0]?.sex : p?.sex) ?? null };
  });
}

/** Zoznam plánov + klienti pre formuláre. */
export async function loadPlansPage(sp: SP): Promise<{ plans: PlanListItem[]; clients: ClientOption[]; preview: boolean }> {
  if (previewOf(sp)) {
    return { plans: sp.preview === "empty" ? [] : PREVIEW_PLANS, clients: PREVIEW_CLIENTS, preview: true };
  }
  const { supabase, userId } = await trainer();
  const [clients, { data }] = await Promise.all([
    loadClients(supabase, userId),
    supabase
      .from("workout_plans")
      // explicitná FK (clients má aj active_plan_id → workout_plans); skrytá kópia úprav (edit_of) nie je samostatný plán
      .select("id, name, client_id, published, created_at, clients!workout_plans_client_id_fkey(full_name), workout_days(id, exercises)")
      .eq("trainer_id", userId)
      .is("edit_of", null)
      .order("created_at", { ascending: false })
      .limit(200),
  ]);
  const rows = data ?? [];
  const completion = await getPlanCompletion(
    supabase,
    rows.map((p) => ({ id: p.id, dayIds: ((p.workout_days as unknown as { id: string }[] | null) ?? []).map((d) => d.id) })),
  );
  const plans = rows.map<PlanListItem>((p) => {
    const days = (p.workout_days as unknown as { id: string; exercises: unknown }[] | null) ?? [];
    const c = completion.get(p.id);
    return {
      id: p.id,
      name: p.name,
      clientId: p.client_id,
      clientName: (p.clients as unknown as { full_name: string } | null)?.full_name ?? "?",
      status: c?.allDone ? "done" : p.published ? "live" : "draft",
      dayCount: days.length,
      exerciseCount: days.reduce((n, d) => n + (Array.isArray(d.exercises) ? d.exercises.length : 0), 0),
      completedDays: c?.completedDays ?? 0,
      createdAt: p.created_at,
    };
  });
  return { plans, clients, preview: false };
}

const toLib = (rows: { id: string; name: string; name_sk: string | null; muscle_group: string | null; image_url: string[]; equipment: string | null }[]): LibItem[] =>
  rows.map((r) => ({ id: r.id, name: r.name, nameSk: r.name_sk, muscle: r.muscle_group, img: r.image_url?.[0] ?? null, equipment: r.equipment }));

const toDone = (d: Awaited<ReturnType<typeof attachDoneComments>>[string]): DoneDayView => ({
  logId: d.logId,
  completedAt: d.completedAt,
  compare: d.compare,
  rpe: d.rpe,
  note: d.note,
  editedAt: d.editedAt,
});

/** Builder plánu. Zdroj: app/dashboard/treningy/[planId]/page.tsx. */
export async function loadBuilder(planId: string, sp: SP): Promise<BuilderData> {
  const pv = previewOf(sp);
  if (pv) {
    const data = previewBuilder(pv);
    // reálne (verejné) cviky s obrázkami len na čítanie — ako pôvodný ?preview=builder
    const admin = tryCreateAdminClient();
    if (admin) {
      const { data: rows } = await admin.from("exercises").select("id, name, name_sk, muscle_group, image_url, equipment").is("trainer_id", null).not("image_url", "eq", "{}").order("name").limit(80);
      if (rows && rows.length > 0) data.library = toLib(rows as never);
    }
    return data;
  }
  const { supabase } = await trainer();
  const [{ data: plan }, { days, locked }, exercises, { data: completedLogs }, { data: draft }, recipients] = await Promise.all([
    supabase.from("workout_plans").select("id, name, client_id, published, edit_of, clients!workout_plans_client_id_fkey(full_name)").eq("id", planId).maybeSingle(),
    supabase
      .from("workout_days")
      .select("id, day_number, name, exercises")
      .eq("plan_id", planId)
      .order("day_number")
      .then(async ({ data: ds }) => {
        const completion = await getPlanCompletion(supabase, [{ id: planId, dayIds: (ds ?? []).map((d) => d.id) }]);
        return { days: ds, locked: completion.get(planId)?.allDone ?? false };
      }),
    getTrainerExerciseLibrary(supabase),
    fetchPlanLogs(supabase, planId),
    // rozpracované úpravy zverejneného plánu (0071) — skrytá kópia
    supabase.from("workout_plans").select("id, name, workout_days(id, day_number, name, exercises, source_day_id)").eq("edit_of", planId).order("day_number", { referencedTable: "workout_days", ascending: true }).maybeSingle(),
    listPlanRecipients(supabase, "workout", planId),
  ]);
  if (!plan) notFound();
  if (plan.edit_of) redirect(`/novy/trener/treningy/${plan.edit_of}`);

  const doneDays = await attachDoneComments(supabase, buildDoneDays(completedLogs ?? []));
  type DraftDay = BuilderDay & { source_day_id: string | null };
  const pendingDraft = plan.published && !locked && draft ? draft : null;
  const draftDays = ((pendingDraft?.workout_days ?? []) as DraftDay[]).slice().sort((a, b) => a.day_number - b.day_number);
  const viewDays = (pendingDraft ? draftDays : (days ?? [])) as BuilderDay[];
  const viewDone = pendingDraft
    ? Object.fromEntries(draftDays.flatMap((d) => (d.source_day_id && doneDays[d.source_day_id] ? [[d.id, doneDays[d.source_day_id]]] : [])))
    : doneDays;
  const dayAliases = Object.fromEntries(draftDays.flatMap((d) => (d.source_day_id ? [[d.source_day_id, d.id]] : [])));

  return {
    head: {
      id: planId,
      name: (pendingDraft?.name as string | undefined) ?? plan.name,
      clientId: plan.client_id,
      clientName: (plan.clients as unknown as { full_name: string } | null)?.full_name ?? "?",
      published: plan.published,
      locked,
      pending: !!pendingDraft,
      hasCompleted: (completedLogs?.length ?? 0) > 0,
      recipients,
    },
    days: viewDays.map((d) => ({ id: d.id, day_number: d.day_number, name: d.name, exercises: (Array.isArray(d.exercises) ? d.exercises : []) as WorkoutExerciseEntry[] })),
    library: toLib(exercises),
    doneDays: Object.fromEntries(Object.entries(viewDone).map(([k, v]) => [k, toDone(v)])),
    dayAliases,
  };
}

/** Report plánu. Zdroj: app/dashboard/treningy/[planId]/report/page.tsx. */
export async function loadReport(planId: string, sp: SP): Promise<ReportData> {
  if (previewOf(sp)) return previewReport();
  const { supabase } = await trainer();
  const [{ data: plan }, { data: days }, { data: logs }, review] = await Promise.all([
    supabase.from("workout_plans").select("id, name, client_id, edit_of, clients!workout_plans_client_id_fkey(full_name)").eq("id", planId).maybeSingle(),
    supabase.from("workout_days").select("id, day_number, name, exercises").eq("plan_id", planId).order("day_number"),
    fetchPlanLogs(supabase, planId),
    getPlanReview(planId),
  ]);
  if (!plan) notFound();
  if (plan.edit_of) redirect(`/novy/trener/treningy/${plan.edit_of}/report`);
  const planDays = days ?? [];
  const done = buildDoneDays(logs ?? []);
  const doneCount = planDays.filter((d) => done[d.id]).length;
  return {
    head: { id: planId, name: plan.name, clientId: plan.client_id, clientName: (plan.clients as unknown as { full_name: string } | null)?.full_name ?? "?" },
    review,
    days: planDays.map((d) => ({ id: d.id, name: d.name, exerciseCount: Array.isArray(d.exercises) ? d.exercises.length : 0, done: done[d.id] ? toDone(done[d.id]) : null })),
    allDone: planDays.length > 0 && doneCount === planDays.length,
    doneCount,
    progressionDays: toProgressionDays(planDays),
  };
}

type MealEntryLite = { grams?: number; portion_unit?: string; portion_qty?: number; portion_base?: string };
type DayRow = { day_number: number; name: string; exercises?: unknown; meals?: unknown };

function toDays(rows: DayRow[] | null, kind: "workout" | "meal"): TemplateItem["days"] {
  return [...(rows ?? [])]
    .sort((a, b) => a.day_number - b.day_number)
    .map((d) => {
      const raw = (kind === "workout" ? d.exercises : d.meals) as unknown;
      const entries = (Array.isArray(raw) ? raw : []) as ({ exercise_name?: string; food_name?: string } & MealEntryLite)[];
      const items = entries
        .map((e) => (kind === "workout" ? e.exercise_name : e.food_name ? `${e.food_name}${e.grams ? ` ${Math.round((e.grams ?? 0) * 10) / 10} ${e.portion_base === "ml" ? "ml" : "g"}` : ""}` : null))
        .filter((x): x is string => Boolean(x));
      return { name: d.name, items };
    });
}

/** Šablóny. Zdroj: app/dashboard/sablony/page.tsx. */
export async function loadTemplates(sp: SP): Promise<{ workout: TemplateItem[]; meal: TemplateItem[]; clients: { id: string; full_name: string }[] }> {
  if (previewOf(sp)) return { ...PREVIEW_TEMPLATES, clients: PREVIEW_CLIENTS };
  const { supabase, userId } = await trainer();
  const [{ data: clients }, { data: pt }, { data: mt }] = await Promise.all([
    supabase.from("clients").select("id, full_name").eq("trainer_id", userId).order("full_name"),
    supabase.from("plan_templates").select("id, name, created_at, plan_template_days(day_number, name, exercises)").eq("trainer_id", userId).order("created_at", { ascending: false }),
    supabase.from("meal_templates").select("id, name, created_at, meal_template_days(day_number, name, meals)").eq("trainer_id", userId).order("created_at", { ascending: false }),
  ]);
  return {
    workout: (pt ?? []).map((t) => ({ id: t.id, name: t.name, days: toDays(t.plan_template_days as DayRow[] | null, "workout") })),
    meal: (mt ?? []).map((t) => ({ id: t.id, name: t.name, days: toDays(t.meal_template_days as DayRow[] | null, "meal") })),
    clients: clients ?? [],
  };
}
