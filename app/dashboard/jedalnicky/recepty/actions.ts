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
import { getUserLocale } from "@/lib/i18n/server";
import { isMissingRecipeLibraryColumns } from "@/lib/recipesData";
import { LIBRARY_SELECT_LADDER, libraryCopyFields, type LibraryRecipeRow } from "@/lib/recipeLibrary";
import { isStaticImagePath } from "@/lib/recipeImages";
import { normalizeSourceUrl } from "@/lib/recipeImportCore";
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
  /** odkaz na zdroj (len pri importe z odkazu; uloží sa len pri vytvorení receptu) */
  sourceUrl?: unknown;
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

  const locale = await getUserLocale();
  const built = await buildIngredients(supabase, drafts as never[], previousIngredients, locale);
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
  // image_path nikdy nepríde z prehliadača: buď nový vlastný súbor (storeRecipeImage), alebo hodnota už uložená v DB
  // (vrátane `static:` fotky skopírovanej z knižnice). Trénerovi sa tak `static:` cesta nedá nastaviť.
  const imagePath = newPath ?? (removeImage ? null : previousPath);
  // nová / odstránená fotka nahrádza statickú → zdroj fotky (image_credit, 0096) sa zruší; stĺpec sa posiela len vtedy
  // (pred migráciou 0096 statická fotka neexistuje, takže update bez neho nikdy nezlyhá)
  const dropCredit = isStaticImagePath(previousPath) && imagePath !== previousPath;
  const row = {
    name: v.name,
    description: v.description,
    instructions: v.steps.length > 0 ? joinSteps(v.steps) : null,
    servings: v.servings,
    prep_minutes: v.prepMinutes,
    image_path: imagePath,
    ...(dropCredit ? { image_credit: null } : {}),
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
    // source_url (0095) sa posiela len pri importovanom recepte — pred migráciou stĺpec neexistuje
    const sourceUrl = normalizeSourceUrl(payload.sourceUrl);
    const { data, error } = await supabase
      .from("recipes")
      .insert({ ...row, trainer_id: user.id, ...(sourceUrl ? { source_url: sourceUrl } : {}) })
      .select("id")
      .single();
    dbError = error;
    savedId = (data?.id as string | undefined) ?? null;
  }
  if (dbError || !savedId) {
    // nezapísané → vrátiť práve nahratú fotku
    if (admin && newPath) await removeRecipeImage(admin, user.id, newPath);
    if (dbError && (isMissingRecipesTable(dbError) || isMissingRecipeLibraryColumns(dbError))) return { error: t("notReady") };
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

/**
 * „Pridať k mojim“: skopíruje globálny recept z knižnice FitPilot medzi vlastné recepty trénera. Texty podľa jazyka
 * trénera (CS s návratom na SK), suroviny sa znova nasnímkujú z `foods` (názvy v jazyku trénera, aktuálne makrá) —
 * jedálničky tak odkazujú len na vlastné recepty. Ak už kópiu má, vráti ju (žiadny duplikát). Vyžaduje migráciu 0095.
 */
export async function copyLibraryRecipeAction(libraryRecipeId: string): Promise<RecipeActionState> {
  const t = await getTranslations("recipes.errors");
  const blocked = await trainerBlock({ feature: "recipes" });
  if (blocked) return { error: blocked };
  if (typeof libraryRecipeId !== "string" || !ID_RE.test(libraryRecipeId)) return { error: t("notFound") };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: t("notSignedIn") };
  if (!allowWithinWindow(`recipe-copy:${user.id}`, 30, 10 * 60_000)) return { error: t("tooManyRequests") };

  // originál (RLS: globálne riadky číta len tréner s funkciou Recepty)
  // (pred migráciou 0096 sa fotka a jej zdroj načítajú postupne — chýbajúci stĺpec nesmie kopírovanie zrušiť)
  let libRes = await supabase.from("recipes").select(LIBRARY_SELECT_LADDER[0]).eq("id", libraryRecipeId).is("trainer_id", null).maybeSingle();
  for (const cols of LIBRARY_SELECT_LADDER.slice(1)) {
    if (!(libRes.error && isMissingRecipeLibraryColumns(libRes.error))) break;
    libRes = await supabase.from("recipes").select(cols).eq("id", libraryRecipeId).is("trainer_id", null).maybeSingle();
  }
  const { data: lib, error: libErr } = libRes;
  if (libErr) return { error: isMissingRecipesTable(libErr) || isMissingRecipeLibraryColumns(libErr) ? t("notReady") : await dbErr(libErr, "actions") };
  if (!lib) return { error: t("notFound") };
  const row = lib as unknown as LibraryRecipeRow;

  // už skopírované → vráť existujúcu kópiu
  const { data: existing, error: exErr } = await supabase
    .from("recipes")
    .select("id")
    .eq("trainer_id", user.id)
    .eq("copied_from", row.id)
    .order("created_at", { ascending: true })
    .limit(1);
  if (exErr) return { error: isMissingRecipeLibraryColumns(exErr) ? t("notReady") : await dbErr(exErr, "actions") };
  if (existing && existing.length > 0) return { error: null, recipeId: existing[0].id as string };

  const locale = await getUserLocale();
  const source = parseIngredients(row.ingredients);
  const drafts = source.map((i) => ({ entry_id: i.entry_id, food_id: i.food_id, grams: i.grams, portion_unit: i.portion_unit, portion_qty: i.portion_qty }));
  const built = await buildIngredients(supabase, drafts, source, locale);
  if (!built.ok) return { error: built.code === "foodMissing" ? t("foodMissing") : t("ingredientInvalid") };

  const { data, error } = await supabase
    .from("recipes")
    .insert({ ...libraryCopyFields(row, locale), trainer_id: user.id, ingredients: built.ingredients })
    .select("id")
    .single();
  if (error || !data) {
    if (error && (isMissingRecipesTable(error) || isMissingRecipeLibraryColumns(error))) return { error: t("notReady") };
    return { error: error ? await dbErr(error, "actions") : t("saveFailed") };
  }

  revalidatePath("/dashboard/jedalnicky/recepty");
  revalidatePath("/dashboard/jedalnicky/recepty/kniznica");
  return { error: null, recipeId: data.id as string };
}
