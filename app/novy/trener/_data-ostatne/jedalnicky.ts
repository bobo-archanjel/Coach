import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getUserLocale } from "@/lib/i18n/server";
import { foodNameForLocale } from "@/lib/foodStaples";
import type { FoodSource } from "@/lib/portal/types";
import { listPlanRecipients, type PlanRecipient } from "@/lib/planRecipients";
import { getActiveMealPlanIds } from "@/lib/dashboard/activeMealPlan";
import { getMyTrainerBilling } from "@/lib/billing/server";
import { loadTrainerRecipes, type RecipeCardData } from "@/lib/recipesData";
import { loadMacroTargets } from "@/lib/macroTarget";
import type { MealEntry } from "@/app/dashboard/jedalnicky/jedalnicek/actions";
import type { BuilderDay, LibraryFood, MacroTargetLite, PlanListItem } from "./types";

/* Načítanie dát pre Jedálničky. Dopyty sú skopírované z pôvodných stránok:
   app/dashboard/jedalnicky/page.tsx a app/dashboard/jedalnicky/jedalnicek/[planId]/page.tsx. */

export interface BuilderData {
  planId: string;
  name: string;
  clientId: string;
  clientName: string;
  published: boolean;
  visibleToClient: boolean;
  days: BuilderDay[];
  library: LibraryFood[];
  recipes: RecipeCardData[] | null;
  recipients: PlanRecipient[];
  target: MacroTargetLite | null;
}

type FoodRow = {
  id: string;
  name: string;
  name_cs?: string | null;
  source: FoodSource;
  kcal_100g: number;
  protein_100g: number;
  carbs_100g: number;
  fat_100g: number;
  serving_g?: number | null;
  unit_base?: string | null;
  piece_g?: number | null;
  package_g?: number | null;
};

const toLite = (t: { caloriesTarget: number; proteinG: number; carbsG: number; fatG: number } | undefined): MacroTargetLite | null =>
  t && t.caloriesTarget > 0
    ? { kcal: Math.round(t.caloriesTarget), protein: Math.round(t.proteinG), carbs: Math.round(t.carbsG), fat: Math.round(t.fatG) }
    : null;

/** Builder jedálnička; null = jedálniček neexistuje (404). */
export async function loadMealPlanBuilder(supabase: SupabaseClient, userId: string, planId: string): Promise<BuilderData | null> {
  // Stĺpec name_cs vznikne až migráciou 0064 a unit_base/piece_g/package_g až 0066; kým nie sú spustené,
  // select zlyhá — builder nesmie ostať bez knižnice, preto sa zopakuje postupne bez nových stĺpcov.
  const loadFoods = async (): Promise<FoodRow[] | null> => {
    const base = "id, name, source, kcal_100g, protein_100g, carbs_100g, fat_100g, serving_g";
    let rows: FoodRow[] | null = null;
    for (const cols of [`${base}, name_cs, unit_base, piece_g, package_g`, `${base}, name_cs`, base]) {
      const res = await supabase.from("foods").select(cols).neq("source", "off").order("name");
      rows = res.data as unknown as FoodRow[] | null;
      if (!res.error) break;
    }
    return rows;
  };

  const [{ data: plan }, { data: days }, foods] = await Promise.all([
    supabase.from("meal_plans").select("id, name, client_id, published, created_at, clients!meal_plans_client_id_fkey(full_name)").eq("id", planId).maybeSingle(),
    supabase.from("meal_days").select("id, day_number, name, meals").eq("plan_id", planId).order("day_number"),
    loadFoods(),
  ]);
  if (!plan) return null;

  // všetko ostatné nezávisí jedno na druhom — súbežne (predtým 5 dopytov za sebou)
  const clientId = plan.client_id as string;
  const [locale, recipes, recipients, targets, chosen] = await Promise.all([
    getUserLocale(),
    (async (): Promise<RecipeCardData[] | null> => {
      // Recepty (0094) pre „Pridať recept“: len keď ich tarifa má; pred migráciou / pri chybe tlačidlo zmizne
      if (!(await getMyTrainerBilling(userId)).state.features.recipes) return null;
      const loaded = await loadTrainerRecipes(supabase, userId);
      return loaded.status === "ok" ? loaded.cards : null;
    })(),
    listPlanRecipients(supabase, "meal", planId),
    loadMacroTargets(supabase, [clientId]),
    // Klient vidí zvolený jedálniček (0067), inak najnovší zverejnený
    plan.published ? getActiveMealPlanIds(supabase, [clientId]).then((m) => m.get(clientId)) : Promise.resolve(null),
  ]);
  const library: LibraryFood[] = (foods ?? []).map((f) => ({
    id: f.id,
    name: foodNameForLocale(f, locale),
    source: f.source,
    kcal_100g: f.kcal_100g,
    protein_100g: f.protein_100g,
    carbs_100g: f.carbs_100g,
    fat_100g: f.fat_100g,
    serving_g: f.serving_g ?? null,
    unit_base: f.unit_base === "ml" ? ("ml" as const) : ("g" as const),
    piece_g: f.piece_g ?? null,
    package_g: f.package_g ?? null,
  }));

  const clientName = (plan.clients as unknown as { full_name: string } | null)?.full_name ?? "?";

  // Klient vidí zvolený jedálniček (0067), inak najnovší zverejnený — je to tento?
  let visibleToClient = false;
  if (plan.published && chosen) {
    visibleToClient = chosen === planId;
  } else if (plan.published) {
    const { data: newerPublished } = await supabase
      .from("meal_plans")
      .select("id")
      .eq("client_id", plan.client_id)
      .eq("published", true)
      .gt("created_at", plan.created_at)
      .limit(1);
    visibleToClient = (newerPublished ?? []).length === 0;
  }

  return {
    planId,
    name: plan.name as string,
    clientId: plan.client_id as string,
    clientName,
    published: plan.published as boolean,
    visibleToClient,
    days: (days ?? []).map((d) => ({ id: d.id as string, day_number: d.day_number as number, name: d.name as string, meals: (Array.isArray(d.meals) ? d.meals : []) as MealEntry[] })),
    library,
    recipes,
    recipients,
    target: toLite(targets.get(plan.client_id as string)),
  };
}

export interface JedalnickyHome {
  clients: { id: string; full_name: string; target: MacroTargetLite | null }[];
  plans: PlanListItem[];
  aiEnabled: boolean;
  recipesEnabled: boolean;
}

/** Zoznam klientov (s makro cieľom pre AI generátor) a ich jedálničkov. Pôvodne app/dashboard/jedalnicky/page.tsx. */
export async function loadJedalnickyHome(supabase: SupabaseClient, userId: string): Promise<JedalnickyHome> {
  const [{ data: clients }, billing] = await Promise.all([
    supabase.from("clients").select("id, full_name").eq("trainer_id", userId).order("full_name"),
    getMyTrainerBilling(userId),
  ]);
  const ids = (clients ?? []).map((c) => c.id as string);
  const targets = await loadMacroTargets(supabase, ids);
  const names = new Map((clients ?? []).map((c) => [c.id as string, c.full_name as string]));
  const { data: plans } = ids.length
    ? await supabase.from("meal_plans").select("id, name, client_id, published, created_at").in("client_id", ids).order("created_at", { ascending: false }).limit(300)
    : { data: [] as { id: string; name: string; client_id: string; published: boolean; created_at: string }[] };
  return {
    clients: (clients ?? []).map((c) => ({ id: c.id as string, full_name: c.full_name as string, target: toLite(targets.get(c.id as string)) })),
    plans: (plans ?? []).map((p) => ({ id: p.id, name: p.name, clientId: p.client_id, clientName: names.get(p.client_id) ?? "?", published: p.published, createdAt: p.created_at })),
    aiEnabled: billing.state.features.aiMealGenerator === true,
    recipesEnabled: billing.state.features.recipes === true,
  };
}
