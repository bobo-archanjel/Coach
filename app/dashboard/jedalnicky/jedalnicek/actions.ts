"use server";

import { trainerBlock } from "@/lib/billing/server";
import { tErr } from "@/lib/i18n/serverErrors";
import { getTranslations } from "next-intl/server";
import { randomUUID } from "crypto";
import { addPlanRecipients, areTrainerClients, deliverPlanToRecipients, MAX_PLAN_CLIENTS, uniqueClientIds } from "@/lib/planRecipients";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { MEAL_SLOT_ORDER, type MealSlot } from "@/lib/meals";
import { dbErr } from "@/lib/dbError";
import { isMissingColumnError } from "@/lib/columnFallback";
import { isPortionUnit, portionGrams, type BaseUnit, type PortionFood, type PortionUnit } from "@/lib/portions";
import { buildRecipeSnapshot, isValidPlanServings, parseIngredients, parseRecipeSnapshot, recipePlanFields, type RecipeSnapshot } from "@/lib/recipes";
import { isMissingRecipesTable } from "@/lib/recipesServer";

export interface ActionState {
  error: string | null;
}

const ok: ActionState = { error: null };

export interface MealEntry {
  entry_id: string;
  /** null = položka z receptu (recipe_id) — názov a makrá nesie snapshot v položke */
  food_id: string | null;
  food_name: string;
  meal_slot: MealSlot;
  grams: number;
  /** ako tréner množstvo zadal (0066, ks/porcia/balenie/ml/g) — `grams` ostáva zdroj pravdy pre makrá */
  portion_unit?: PortionUnit;
  portion_qty?: number;
  /** základná jednotka potraviny v čase zápisu (g/ml) — pre zobrazenie „1 balenie (330 ml)“ */
  portion_base?: BaseUnit;
  kcal_100g: number;
  protein_100g: number;
  carbs_100g: number;
  fat_100g: number;
  /** recept (0094), z ktorého položka vznikla; makrá na 100 g sú spočítané z jeho surovín, `grams` = porcia × počet porcií */
  recipe_id?: string;
  recipe_servings?: number;
  /** obsah receptu zmrazený pri pridaní do jedálnička — karta receptu u klienta sa vykresľuje z neho (nie z živého receptu) */
  recipe_snapshot?: RecipeSnapshot;
}

export async function createMealPlanAction(_prevState: ActionState, formData: FormData): Promise<ActionState> {
  const blocked = await trainerBlock();
  if (blocked) return { error: blocked };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: await tErr("notSignedIn") };

  const clientIds = uniqueClientIds(formData.getAll("client_id"));
  const name = (formData.get("name") as string | null)?.trim() ?? "";

  if (clientIds.length === 0) return { error: await tErr("chooseClient") };
  if (clientIds.length > MAX_PLAN_CLIENTS) return { error: `Naraz najviac ${MAX_PLAN_CLIENTS} klientov.` };
  if (!name) return { error: await tErr("meals.nameRequired2") };

  // Viacerí klienti → JEDEN koncept pre prvého, ostatní sú jeho príjemcovia (0052) —
  // po odoslaní dostane každý vlastnú kópiu (lib/planRecipients), rovnako ako tréning.
  const [clientId, ...others] = clientIds;
  if (!(await areTrainerClients(supabase, user.id, others))) return { error: await tErr("plans.someSelectedNotYours") };

  const { data, error } = await supabase
    .from("meal_plans")
    // Koncept — klient ho uvidí až po "Potvrdiť a zverejniť" (0044).
    .insert({ client_id: clientId, trainer_id: user.id, name, published: false })
    .select("id")
    .single();

  if (error || !data) return { error: error?.message ?? await tErr("meals.createFailed") };

  // Nový jedálniček má hneď prvý deň („Deň 1“) — tréner môže rovno pridávať jedlá (ako pri
  // tréningu). Keby vloženie zlyhalo, ostane bez dní (deň sa dá pridať cez „+ deň“) — nie je fatálne.
  const tb = await getTranslations("mealPlans.builder");
  await supabase.from("meal_days").insert({ plan_id: data.id, day_number: 1, name: tb("defaultDayName", { n: 1 }), meals: [] });

  const recipientsError = await addPlanRecipients(supabase, user.id, "meal", data.id, others);
  if (recipientsError) {
    // bez príjemcov by koncept dostal len prvý klient — radšej nič a jasná chyba
    await supabase.from("meal_plans").delete().eq("id", data.id);
    return { error: await tErr("plans.recipientsFailed", { details: recipientsError }) };
  }

  revalidatePath("/dashboard/jedalnicky");
  revalidatePath(`/dashboard/klienti/${clientId}`);
  redirect(`/dashboard/jedalnicky/jedalnicek/${data.id}`);
}

/** Zverejnenie jedálnička — kým je koncept, klient ho v portáli nevidí (0044). */
export async function publishMealPlanAction(_prevState: ActionState, formData: FormData): Promise<ActionState> {
  const blocked = await trainerBlock();
  if (blocked) return { error: blocked };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: await tErr("notSignedIn") };

  const planId = formData.get("plan_id") as string | null;
  if (!planId) return { error: await tErr("meals.missingId") };

  const { data, error } = await supabase
    .from("meal_plans")
    .update({ published: true })
    .eq("id", planId)
    .eq("trainer_id", user.id)
    .select("client_id")
    .maybeSingle();
  if (error) return { error: await dbErr(error, "actions") };
  if (!data) return { error: await tErr("meals.notFound") };

  // šablóna pre viacerých klientov (0052): každý ďalší príjemca dostane vlastnú kópiu
  const delivery = await deliverPlanToRecipients(supabase, user.id, "meal", planId);

  revalidatePath(`/dashboard/jedalnicky/jedalnicek/${planId}`);
  revalidatePath("/dashboard/jedalnicky");
  revalidatePath(`/dashboard/klienti/${data.client_id}`);
  for (const clientId of delivery.delivered) revalidatePath(`/dashboard/klienti/${clientId}`);
  if (delivery.error) return { error: delivery.error };
  return ok;
}

/**
 * Zmazanie jedálnička (aj zverejneného — na rozdiel od tréningového plánu tu
 * nevisí história odcvičených tréningov; denník jedla je v food_logs, ten ostáva).
 * UI pýta dvojkrokové potvrdenie. meal_days zmaže kaskáda.
 */
export async function deleteMealPlanAction(planId: string): Promise<ActionState> {
  const blocked = await trainerBlock();
  if (blocked) return { error: blocked };
  if (!planId) return { error: await tErr("meals.missingId") };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: await tErr("notSignedIn") };

  const { data: plan } = await supabase
    .from("meal_plans")
    .select("client_id")
    .eq("id", planId)
    .eq("trainer_id", user.id)
    .maybeSingle();
  if (!plan) return { error: await tErr("meals.notFound") };

  const { error } = await supabase.from("meal_plans").delete().eq("id", planId).eq("trainer_id", user.id);
  if (error) return { error: await dbErr(error, "actions") };

  revalidatePath("/dashboard/jedalnicky");
  revalidatePath(`/dashboard/klienti/${plan.client_id}`);
  redirect("/dashboard/jedalnicky");
}

/** Rovnaký podpis ako tréningový renamePlanAction — volá ho zdieľaná ceruzka PlanTitle. */
export async function renameMealPlanAction(planId: string, rawName: string): Promise<ActionState> {
  const blocked = await trainerBlock();
  if (blocked) return { error: blocked };
  if (!planId) return { error: await tErr("meals.missingId") };
  const name = rawName.trim();
  if (!name) return { error: await tErr("meals.nameRequired") };
  if (name.length > 120) return { error: await tErr("meals.nameTooLong") };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: await tErr("notSignedIn") };

  const { data, error } = await supabase
    .from("meal_plans")
    .update({ name })
    .eq("id", planId)
    .eq("trainer_id", user.id)
    .select("client_id")
    .maybeSingle();
  if (error) return { error: await dbErr(error, "actions") };
  if (!data) return { error: await tErr("meals.notFound") };

  revalidatePath(`/dashboard/jedalnicky/jedalnicek/${planId}`);
  revalidatePath("/dashboard/jedalnicky");
  revalidatePath(`/dashboard/klienti/${data.client_id}`);
  return ok;
}

/** Deň jedálnička tak, ako ho posiela builder pri „Uložiť zmeny". */
export interface MealDayDraft {
  /** null = nový deň (ešte nie je v DB) */
  id: string | null;
  name: string;
  meals: {
    entry_id: string;
    /** pri receptovej položke null a vyplnené recipe_id + recipe_servings (makrá server prepočíta z DB) */
    food_id: string | null;
    meal_slot: MealSlot;
    grams: number;
    /** voliteľné — bez nich ide len gramáž (staré klienty / pred migráciou 0066) */
    portion_unit?: PortionUnit;
    portion_qty?: number;
    recipe_id?: string;
    recipe_servings?: number;
  }[];
}

const MAX_DAYS = 31;
const MAX_ENTRIES_PER_DAY = 100;
const ENTRY_ID_RE = /^[A-Za-z0-9-]{1,64}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type FoodRow = {
  id: string;
  name: string;
  kcal_100g: number;
  protein_100g: number;
  carbs_100g: number;
  fat_100g: number;
  serving_g?: number | null;
  unit_base?: string | null;
  piece_g?: number | null;
  package_g?: number | null;
};

/** Potraviny podľa id aj s údajmi o porciách; pred migráciou 0066 (chýbajúce stĺpce) bez nich. */
async function loadFoodsForSave(supabase: Awaited<ReturnType<typeof createClient>>, ids: string[]) {
  if (ids.length === 0) return { data: [] as FoodRow[], error: null };
  const base = "id, name, kcal_100g, protein_100g, carbs_100g, fat_100g, serving_g";
  const full = await supabase.from("foods").select(`${base}, unit_base, piece_g, package_g`).in("id", ids);
  const res = full.error ? await supabase.from("foods").select(base).in("id", ids) : full;
  return { data: (res.data ?? []) as unknown as FoodRow[], error: res.error };
}

const portionFood = (f: FoodRow): PortionFood => ({
  unitBase: f.unit_base === "ml" ? "ml" : "g",
  pieceGrams: f.piece_g == null ? null : Number(f.piece_g),
  servingGrams: f.serving_g == null ? null : Number(f.serving_g),
  packageGrams: f.package_g == null ? null : Number(f.package_g),
});

type RecipeForPlan = {
  id: string;
  name: string;
  servings: number;
  ingredients: unknown;
  description?: string | null;
  instructions?: string | null;
  prep_minutes?: number | null;
  image_path?: string | null;
  image_credit?: unknown;
};

/** Položka jedálnička z receptu: gramáž a makra na 100 g z DB (recipePlanFields); recept zmazaný → nezmenená položka ostane. */
async function recipeEntry(
  m: MealDayDraft["meals"][number],
  prev: MealEntry | undefined,
  recipe: RecipeForPlan | undefined,
): Promise<{ entry: MealEntry } | { error: string }> {
  const tr = await getTranslations("recipes.errors");
  const servings = m.recipe_servings as number;
  // nezmenená položka (rovnaký recept aj porcie) so snapshotom ostáva presne taká, aká bola — úprava receptu medzitým
  // sa do jedálnička neprenáša (gramáž, makrá aj karta receptu u klienta zostávajú konzistentné)
  const prevSnapshot = prev && prev.recipe_id === m.recipe_id && prev.recipe_servings === servings ? parseRecipeSnapshot(prev.recipe_snapshot) : null;
  if (prev && prevSnapshot) return { entry: { ...prev, meal_slot: m.meal_slot, recipe_snapshot: prevSnapshot } };
  if (recipe) {
    const f = recipePlanFields(parseIngredients(recipe.ingredients), recipe.servings, servings);
    if (!f) return { error: tr("recipeTooHeavy", { name: recipe.name }) };
    return {
      entry: {
        entry_id: ENTRY_ID_RE.test(m.entry_id) ? m.entry_id : randomUUID(),
        food_id: null,
        food_name: recipe.name,
        meal_slot: m.meal_slot,
        grams: f.grams,
        kcal_100g: f.kcal_100g,
        protein_100g: f.protein_100g,
        carbs_100g: f.carbs_100g,
        fat_100g: f.fat_100g,
        recipe_id: recipe.id,
        recipe_servings: servings,
        recipe_snapshot: buildRecipeSnapshot(recipe),
      },
    };
  }
  if (prev && prev.recipe_id === m.recipe_id && prev.recipe_servings === servings) return { entry: { ...prev, meal_slot: m.meal_slot } };
  return { error: tr("recipeMissing", { name: prev?.food_name ?? "" }) };
}

/**
 * Uloží celý jedálniček naraz — builder drží úpravy lokálne a posiela ich až po
 * kliknutí na „Uložiť zmeny" (predtým sa každý klik hneď zapísal a zverejnený
 * jedálniček sa klientovi menil priebežne). Dni chýbajúce v `days` sa zmažú, nové
 * (id null) vložia, poradie = index. Názov a makrá potraviny sa berú z DB podľa
 * food_id (snapshot ako pri pôvodnom pridaní), nie z prehliadača.
 */
export async function saveMealPlanDaysAction(planId: string, days: MealDayDraft[]): Promise<ActionState> {
  const blocked = await trainerBlock();
  if (blocked) return { error: blocked };
  if (!planId) return { error: await tErr("meals.missingId") };
  if (!Array.isArray(days) || days.length > MAX_DAYS) return { error: await tErr("meals.maxDays", { max: MAX_DAYS }) };

  for (const day of days) {
    const name = typeof day.name === "string" ? day.name.trim() : "";
    if (!name) return { error: await tErr("meals.dayNameRequired") };
    if (name.length > 120) return { error: await tErr("meals.dayNameTooLong") };
    if (!Array.isArray(day.meals) || day.meals.length > MAX_ENTRIES_PER_DAY) {
      return { error: await tErr("meals.tooManyItems", { name }) };
    }
    for (const m of day.meals) {
      if (!MEAL_SLOT_ORDER.includes(m.meal_slot)) return { error: await tErr("meals.invalidSlot") };
      if (m.recipe_id !== undefined) {
        // receptová položka: gramáž aj makrá sa prepočítajú zo servera, tu sa overí len tvar
        const tr = await getTranslations("recipes.errors");
        if (typeof m.recipe_id !== "string" || !UUID_RE.test(m.recipe_id)) return { error: tr("notFound") };
        if (!isValidPlanServings(m.recipe_servings)) return { error: tr("recipeServings") };
        continue;
      }
      if (typeof m.food_id !== "string" || !m.food_id) return { error: await tErr("meals.foodMissing") };
      if (!Number.isFinite(m.grams) || m.grams <= 0 || m.grams > 5000) {
        return { error: await tErr("meals.invalidGrams", { name }) };
      }
    }
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: await tErr("notSignedIn") };

  const foodIds = [...new Set(days.flatMap((d) => d.meals.flatMap((m) => (m.recipe_id === undefined && m.food_id ? [m.food_id] : []))))];
  const recipeIds = [...new Set(days.flatMap((d) => d.meals.flatMap((m) => (m.recipe_id ? [m.recipe_id] : []))))];
  const [{ data: plan }, { data: existing }, { data: foods, error: foodsError }] = await Promise.all([
    supabase.from("meal_plans").select("client_id, published").eq("id", planId).eq("trainer_id", user.id).maybeSingle(),
    supabase.from("meal_days").select("id, meals").eq("plan_id", planId),
    loadFoodsForSave(supabase, foodIds),
  ]);
  if (!plan) return { error: await tErr("meals.notFound") };
  if (foodsError) return { error: await dbErr(foodsError, "actions") };

  const foodById = new Map((foods ?? []).map((f) => [f.id, f]));
  // Potravina medzitým zmazaná z knižnice → nechaj snapshot, ktorý už v dni bol.
  const savedEntries = new Map(
    (existing ?? []).flatMap((d) => ((Array.isArray(d.meals) ? d.meals : []) as MealEntry[]).map((e) => [e.entry_id, e])),
  );

  // Receptové položky (0094): recept patrí trénerovi (filter + RLS), makrá sa prepočítajú z jeho surovín v DB, nie
  // z prehliadača. Nová alebo zmenená položka vyžaduje funkciu tarify; nezmenenú (rovnaký recept a porcie) tarifa
  // po poklese nerozbije — ostáva so snapshotom.
  const recipeById = new Map<string, RecipeForPlan>();
  if (recipeIds.length > 0) {
    // image_credit (0096) — pred migráciou stĺpec neexistuje, vtedy sa načíta bez neho
    const recBase: string = "id, name, servings, ingredients, description, instructions, prep_minutes, image_path";
    let recRes = await supabase.from("recipes").select(`${recBase}, image_credit` as string).in("id", recipeIds).eq("trainer_id", user.id);
    if (recRes.error && isMissingColumnError(recRes.error)) recRes = await supabase.from("recipes").select(recBase).in("id", recipeIds).eq("trainer_id", user.id);
    const { data: recs, error: recErr } = recRes;
    if (recErr && !isMissingRecipesTable(recErr)) return { error: await dbErr(recErr, "actions") };
    for (const rec of (recs ?? []) as unknown as RecipeForPlan[]) recipeById.set(rec.id, rec);
    const changed = days.some((d) =>
      d.meals.some((m) => {
        const prev = savedEntries.get(m.entry_id);
        return m.recipe_id && !(prev && prev.recipe_id === m.recipe_id && prev.recipe_servings === m.recipe_servings);
      }),
    );
    if (changed) {
      const gate = await trainerBlock({ feature: "recipes" });
      if (gate) return { error: gate };
    }
  }

  const rows: { id: string | null; day_number: number; name: string; meals: MealEntry[] }[] = [];
  for (const [i, day] of days.entries()) {
    const meals: MealEntry[] = [];
    for (const m of day.meals) {
      const prev = savedEntries.get(m.entry_id);
      if (m.recipe_id) {
        const rm = await recipeEntry(m, prev, recipeById.get(m.recipe_id));
        if ("error" in rm) return { error: rm.error };
        meals.push(rm.entry);
        continue;
      }
      const food = m.food_id ? foodById.get(m.food_id) : undefined;
      const snapshot = food
        ? { food_name: food.name, kcal_100g: food.kcal_100g, protein_100g: food.protein_100g, carbs_100g: food.carbs_100g, fat_100g: food.fat_100g }
        : prev && prev.food_id === m.food_id
          ? { food_name: prev.food_name, kcal_100g: prev.kcal_100g, protein_100g: prev.protein_100g, carbs_100g: prev.carbs_100g, fat_100g: prev.fat_100g }
          : null;
      if (!snapshot || !m.food_id) return { error: await tErr("meals.foodMissing") };
      // Gramáž z množstva × jednotky prepočítame z hodnôt potraviny v DB, nie z prehliadača.
      // Jednotka, ktorú potravina nemá (alebo chýbajú stĺpce pred 0066), portion zahodí a ostane
      // klientova gramáž — uloženie jedálnička sa nesmie kvôli porciám pokaziť.
      let grams = Math.round(m.grams * 10) / 10;
      let portion: { portion_unit: PortionUnit; portion_qty: number; portion_base: BaseUnit } | null = null;
      if (isPortionUnit(m.portion_unit) && Number.isFinite(m.portion_qty) && (m.portion_qty as number) > 0) {
        const qty = Math.round((m.portion_qty as number) * 100) / 100;
        const g = food ? portionGrams(m.portion_unit, qty, portionFood(food)) : null;
        if (g !== null && g <= 5000) {
          grams = g;
          portion = { portion_unit: m.portion_unit, portion_qty: qty, portion_base: food?.unit_base === "ml" ? "ml" : "g" };
        } else if (!food && prev && prev.food_id === m.food_id && prev.portion_unit === m.portion_unit && prev.portion_qty === qty) {
          // potravina zmazaná z knižnice, položka nezmenená — zachovaj zadanie
          portion = { portion_unit: m.portion_unit, portion_qty: qty, portion_base: prev.portion_base === "ml" ? "ml" : "g" };
        }
      }
      meals.push({
        entry_id: ENTRY_ID_RE.test(m.entry_id) ? m.entry_id : randomUUID(),
        food_id: m.food_id,
        meal_slot: m.meal_slot,
        grams,
        ...(portion ?? {}),
        ...snapshot,
      });
    }
    rows.push({ id: day.id, day_number: i + 1, name: day.name.trim(), meals });
  }

  const existingIds = new Set((existing ?? []).map((d) => d.id));
  if (rows.some((r) => r.id && !existingIds.has(r.id))) {
    return { error: await tErr("meals.changed") };
  }
  const keptIds = new Set(rows.flatMap((r) => (r.id ? [r.id] : [])));
  const toDelete = [...existingIds].filter((id) => !keptIds.has(id));

  if (toDelete.length > 0) {
    const { error } = await supabase.from("meal_days").delete().in("id", toDelete).eq("plan_id", planId);
    if (error) return { error: await dbErr(error, "actions") };
  }
  const updates = await Promise.all(
    rows
      .filter((r) => r.id)
      .map((r) =>
        supabase
          .from("meal_days")
          .update({ day_number: r.day_number, name: r.name, meals: r.meals })
          .eq("id", r.id as string)
          .eq("plan_id", planId),
      ),
  );
  const updateError = updates.find((u) => u.error)?.error;
  if (updateError) return { error: await dbErr(updateError, "actions") };

  const inserts = rows.filter((r) => !r.id).map(({ day_number, name, meals }) => ({ plan_id: planId, day_number, name, meals }));
  if (inserts.length > 0) {
    const { error } = await supabase.from("meal_days").insert(inserts);
    if (error) return { error: await dbErr(error, "actions") };
  }

  // Úprava už zverejneného jedálnička → zvonček klienta („Tréner upravil jedálniček“, 0101 content_updated_at).
  // Koncept ani prvé zverejnenie sa nenotifikujú. Pred migráciou stĺpec chýba — chyba sa ticho ignoruje.
  if (plan.published) {
    const { error: stampErr } = await supabase
      .from("meal_plans")
      .update({ content_updated_at: new Date().toISOString() })
      .eq("id", planId)
      .eq("trainer_id", user.id);
    if (stampErr && !isMissingColumnError(stampErr)) console.error("saveMealPlanAction content_updated_at:", stampErr.message);
  }

  revalidatePath(`/dashboard/jedalnicky/jedalnicek/${planId}`);
  revalidatePath("/dashboard/jedalnicky");
  revalidatePath(`/dashboard/klienti/${plan.client_id}`);
  return ok;
}
