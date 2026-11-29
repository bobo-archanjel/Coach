"use server";

// Recepty trénera (tarifa Pro a Business, migrácia 0094) — uloženie a zmazanie. Server action je verejný endpoint,
// takže TU sa overuje všetko: session, rola tréner, read-only + tarifa (trainerBlock feature "recipes"), validácia
// polí, suroviny z DB (nie z prehliadača), fotka (veľkosť, magic bytes, sharp re-encode → webp ≤ 1 MB, zápis len
// cez service role). RLS v DB to zrkadlí (my_trainer_can_write + my_trainer_has_recipes).

import { getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { tryCreateAdminClient } from "@/lib/supabase/admin";
import { trainerBlock } from "@/lib/billing/server";
import { allowWithinWindow } from "@/lib/rateLimitMemory";
import { dbErr } from "@/lib/dbError";
import { joinSteps, parseIngredients, validateRecipeInput, RECIPE_MAX_INGREDIENTS } from "@/lib/recipes";
import { buildIngredients, isMissingRecipesTable, processRecipeImage, removeRecipeImage, storeRecipeImage, RECIPE_MAX_UPLOAD_BYTES } from "@/lib/recipesServer";

export interface RecipeActionState {
  error: string | null;
  recipeId?: string;
}

const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

interface RecipePayload {
  name?: unknown;
  description?: unknown;
  steps?: unknown;
  servings?: unknown;
  prepMinutes?: unknown;
  tags?: unknown;
  mealSlots?: unknown;
  visibleToClients?: unknown;
  ingredients?: unknown;
}

/**
 * Uloží recept (nový = bez `recipe_id`, inak úprava vlastného). FormData: `recipe_id?`, `payload` (JSON s poľami
 * receptu a surovinami {entry_id, food_id, grams, portion_unit?, portion_qty?}), `image?` (súbor), `remove_image=1`.
 */
export async function saveRecipeAction(_prev: RecipeActionState, formData: FormData): Promise<RecipeActionState> {
  const t = await getTranslations("recipes.errors");
  const blocked = await trainerBlock({ feature: "recipes" });
  if (blocked) return { error: blocked };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: t("notSignedIn") };

  const recipeIdRaw = formData.get("recipe_id");
  const recipeId = typeof recipeIdRaw === "string" && recipeIdRaw ? recipeIdRaw : null;
  if (recipeId && !ID_RE.test(recipeId)) return { error: t("notFound") };

  let payload: RecipePayload;
  try {
    payload = JSON.parse(String(formData.get("payload") ?? "")) as RecipePayload;
  } catch {
    return { error: t("invalidData") };
  }
  if (!payload || typeof payload !== "object") return { error: t("invalidData") };

  const drafts = Array.isArray(payload.ingredients) ? payload.ingredients : [];
  const parsed = validateRecipeInput({
    name: payload.name,
    description: payload.description,
    steps: payload.steps,
    servings: payload.servings,
    prepMinutes: payload.prepMinutes,
    tags: payload.tags,
    mealSlots: payload.mealSlots,
    visibleToClients: payload.visibleToClients,
    ingredientCount: drafts.length,
  });
  if (!parsed.ok) return { error: t(parsed.code, { max: RECIPE_MAX_INGREDIENTS }) };

  const file = formData.get("image");
  const image = file instanceof File && file.size > 0 ? file : null;
  const removeImage = formData.get("remove_image") === "1";
  if (image) {
    if (image.size > RECIPE_MAX_UPLOAD_BYTES) return { error: t("imageTooLarge") };
    // dekódovanie obrázka je drahé — limit na trénera
    if (!allowWithinWindow(`recipe-upload:${user.id}`, 20, 10 * 60_000)) return { error: t("tooManyUploads") };
  }

  // existujúci recept (vlastník; RLS tiež) — predošlé suroviny a fotka
  let previousPath: string | null = null;
  let previousIngredients = parseIngredients([]);
  if (recipeId) {
    const { data: existing, error: readErr } = await supabase
      .from("recipes")
      .select("id, image_path, ingredients")
      .eq("id", recipeId)
      .eq("trainer_id", user.id)
      .maybeSingle();
    if (readErr) return { error: isMissingRecipesTable(readErr) ? t("notReady") : await dbErr(readErr, "actions") };
    if (!existing) return { error: t("notFound") };
    previousPath = (existing.image_path as string | null) ?? null;
    previousIngredients = parseIngredients(existing.ingredients);
  }

  const built = await buildIngredients(supabase, drafts as never[], previousIngredients);
  if (!built.ok) return { error: built.code === "foodMissing" ? t("foodMissing") : t("ingredientInvalid") };

  // fotka: najprv overiť a znovu zakódovať, až potom zapisovať
  const admin = tryCreateAdminClient();
  let newPath: string | null = null;
  if (image) {
    if (!admin) return { error: t("storageUnavailable") };
    const res = await processRecipeImage(new Uint8Array(await image.arrayBuffer()));
    if (!res.ok) return { error: t(res.error === "tooLarge" ? "imageTooLarge" : res.error === "badType" ? "imageBadType" : "imageDecode") };
    const stored = await storeRecipeImage(admin, user.id, res.webp);
    if ("error" in stored) {
      console.error("recipes.save upload:", stored.error);
      return { error: t("storageUnavailable") };
    }
    newPath = stored.path;
  }

  const v = parsed.value;
  const imagePath = newPath ?? (removeImage ? null : previousPath);
  const row = {
    name: v.name,
    description: v.description,
    instructions: v.steps.length > 0 ? joinSteps(v.steps) : null,
    servings: v.servings,
    prep_minutes: v.prepMinutes,
    image_path: imagePath,
    tags: v.tags,
    meal_slots: v.mealSlots,
    ingredients: built.ingredients,
    visible_to_clients: v.visibleToClients,
    updated_at: new Date().toISOString(),
  };

  let savedId = recipeId;
  let dbError: { code?: string; message?: string } | null = null;
  if (recipeId) {
    const { error } = await supabase.from("recipes").update(row).eq("id", recipeId).eq("trainer_id", user.id);
    dbError = error;
  } else {
    const { data, error } = await supabase.from("recipes").insert({ ...row, trainer_id: user.id }).select("id").single();
    dbError = error;
    savedId = (data?.id as string | undefined) ?? null;
  }
  if (dbError || !savedId) {
    // nezapísané → vrátiť práve nahratú fotku
    if (admin && newPath) await removeRecipeImage(admin, user.id, newPath);
    if (dbError && isMissingRecipesTable(dbError)) return { error: t("notReady") };
    return { error: dbError ? await dbErr(dbError, "actions") : t("saveFailed") };
  }

  // po úspešnom zápise zmazať nahradenú / odstránenú fotku
  if (admin && previousPath && previousPath !== imagePath) await removeRecipeImage(admin, user.id, previousPath);

  revalidatePath("/dashboard/jedalnicky/recepty");
  revalidatePath(`/dashboard/jedalnicky/recepty/${savedId}`);
  revalidatePath("/dashboard/jedalnicky/jedalnicek/[planId]", "page");
  return { error: null, recipeId: savedId };
}

/**
 * Zmaže recept (aj fotku). Povolené aj po poklese tarify (upratanie knižnice) — nie v read-only stave.
 * Jedálničky, ktoré recept už obsahujú, ostávajú bez zmeny (položka nesie snapshot makier).
 */
export async function deleteRecipeAction(recipeId: string): Promise<RecipeActionState> {
  const t = await getTranslations("recipes.errors");
  const blocked = await trainerBlock();
  if (blocked) return { error: blocked };
  if (typeof recipeId !== "string" || !ID_RE.test(recipeId)) return { error: t("notFound") };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: t("notSignedIn") };

  const { data: existing, error: readErr } = await supabase
    .from("recipes")
    .select("id, image_path")
    .eq("id", recipeId)
    .eq("trainer_id", user.id)
    .maybeSingle();
  if (readErr) return { error: isMissingRecipesTable(readErr) ? t("notReady") : await dbErr(readErr, "actions") };
  if (!existing) return { error: t("notFound") };

  const { error } = await supabase.from("recipes").delete().eq("id", recipeId).eq("trainer_id", user.id);
  if (error) return { error: await dbErr(error, "actions") };

  const admin = tryCreateAdminClient();
  if (admin) await removeRecipeImage(admin, user.id, existing.image_path as string | null);

  revalidatePath("/dashboard/jedalnicky/recepty");
  revalidatePath("/dashboard/jedalnicky/jedalnicek/[planId]", "page");
  return { error: null };
}
