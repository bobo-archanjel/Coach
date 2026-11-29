import "server-only";
import { randomUUID } from "crypto";
import sharp from "sharp";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sniffImageType } from "@/lib/branding/image";
import { tryCreateAdminClient } from "@/lib/supabase/admin";
import { isPortionUnit, MAX_PORTION_GRAMS, portionGrams, type BaseUnit, type PortionFood, type PortionUnit } from "@/lib/portions";
import type { Locale } from "@/lib/i18n/locales";
import { foodNameForLocale } from "@/lib/foodStaples";
import { isStaticImagePath, staticImageUrl } from "@/lib/recipeImages";
import { isOwnRecipeImagePath, RECIPE_ENTRY_ID_RE, recipeImagePath, type RecipeIngredient } from "@/lib/recipes";

// Serverové pomocné funkcie receptov (migrácia 0094): fotky v súkromnom buckete `recipes` (zápis a podpisovanie
// len cez service role po tom, čo server overil session + vlastníctvo), dotiahnutie surovín z `foods`.

export const RECIPES_BUCKET = "recipes";
/** Vstupný limit nahrávanej fotky (prehliadač ju pred odoslaním zmenší; server action má celkový strop 3 MB). */
export const RECIPE_MAX_UPLOAD_BYTES = 2_500_000;
/** Výstup (webp) — bucket povoľuje najviac 1 MB. */
const MAX_OUTPUT_BYTES = 1_000_000;
const MAX_INPUT_PIXELS = 24_000_000;
const MAX_SIDE = 1280;
/** Platnosť podpísaných URL (s) — stránka sa renderuje znova pri každej návšteve. */
const SIGNED_TTL_S = 3600;

export type RecipeImageError = "tooLarge" | "badType" | "decodeFailed";

/** Chýba tabuľka `recipes` (migrácia 0094 ešte nebehla)? PostgREST: PGRST205, Postgres: 42P01. */
export function isMissingRecipesTable(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "PGRST205" || error.code === "42P01" || /relation .*recipes.* does not exist|Could not find the table .*recipes/i.test(error.message ?? "");
}

/**
 * Overí a znovu zakóduje fotku receptu: veľkosť → magic bytes → dekódovanie sharpom (limit pixelov) → otočenie
 * podľa EXIF → zmenšenie → WebP bez metadát; kvalita sa znižuje, kým sa výstup nezmestí do 1 MB.
 */
export async function processRecipeImage(bytes: Uint8Array): Promise<{ ok: true; webp: Buffer } | { ok: false; error: RecipeImageError }> {
  if (bytes.byteLength === 0 || bytes.byteLength > RECIPE_MAX_UPLOAD_BYTES) return { ok: false, error: "tooLarge" };
  if (!sniffImageType(bytes)) return { ok: false, error: "badType" };
  try {
    const base = sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error", animated: false })
      .rotate()
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true });
    for (const quality of [84, 72, 60, 48]) {
      const webp = await base.clone().webp({ quality }).toBuffer();
      if (webp.byteLength <= MAX_OUTPUT_BYTES) return { ok: true, webp };
    }
    return { ok: false, error: "tooLarge" };
  } catch {
    return { ok: false, error: "decodeFailed" };
  }
}

/** Nahrá spracovanú fotku (service role) pod serverom vygenerovaným názvom. */
export async function storeRecipeImage(admin: SupabaseClient, trainerId: string, webp: Buffer): Promise<{ path: string } | { error: string }> {
  const path = recipeImagePath(trainerId, randomUUID());
  const { error } = await admin.storage.from(RECIPES_BUCKET).upload(path, webp, {
    contentType: "image/webp",
    cacheControl: "31536000", // názov obsahuje UUID → obsah sa nikdy nemení
    upsert: false,
  });
  return error ? { error: error.message } : { path };
}

/** Zmaže fotku — len ak cesta patrí tomuto trénerovi a má očakávaný tvar (best effort). */
export async function removeRecipeImage(admin: SupabaseClient, trainerId: string, path: string | null | undefined): Promise<void> {
  // `static:` = súbor v repozitári (fotka knižnice FitPilot) — v Storage nie je, nikdy sa nemaže
  if (!path || isStaticImagePath(path) || !isOwnRecipeImagePath(trainerId, path)) return;
  const { error } = await admin.storage.from(RECIPES_BUCKET).remove([path]);
  if (error) console.error("recipes.removeRecipeImage:", error.message);
}

/**
 * URL fotiek (path → url): súkromné fotky podpísané, `static:` fotky ako verejná cesta. Volať LEN s cestami z riadkov, ktoré používateľ prečítal pod svojou RLS —
 * podpisuje service role. Bez service role alebo pri chybe sa fotky jednoducho nezobrazia.
 */
export async function signRecipeImages(paths: (string | null | undefined)[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const all = [...new Set(paths.filter((p): p is string => typeof p === "string" && p.length > 0))];
  // statické fotky (`static:recipes/library/<slug>.webp`) sú verejné súbory — bez podpisovania; neplatný tvar sa ignoruje
  const unique: string[] = [];
  for (const p of all) {
    if (isStaticImagePath(p)) {
      const url = staticImageUrl(p);
      if (url) out.set(p, url);
    } else unique.push(p);
  }
  if (unique.length === 0) return out;
  const admin = tryCreateAdminClient();
  if (!admin) return out;
  const { data, error } = await admin.storage.from(RECIPES_BUCKET).createSignedUrls(unique, SIGNED_TTL_S);
  if (error || !data) {
    if (error) console.error("recipes.signRecipeImages:", error.message);
    return out;
  }
  for (const row of data) if (row.path && row.signedUrl) out.set(row.path, row.signedUrl);
  return out;
}

// ---------- suroviny: snapshot z DB ----------

export type FoodRow = {
  id: string;
  name: string;
  name_cs?: string | null;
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
export async function loadFoods(supabase: SupabaseClient, ids: string[]): Promise<Map<string, FoodRow>> {
  if (ids.length === 0) return new Map();
  const base = "id, name, kcal_100g, protein_100g, carbs_100g, fat_100g, serving_g";
  // name_cs (0064) a porcie (0066) — kým nie sú spustené, select zlyhá, preto sa postupne zopakuje bez nich
  let rows: FoodRow[] = [];
  for (const cols of [`${base}, name_cs, unit_base, piece_g, package_g`, `${base}, unit_base, piece_g, package_g`, `${base}, name_cs`, base]) {
    const res = await supabase.from("foods").select(cols).in("id", ids);
    if (!res.error) {
      rows = (res.data ?? []) as unknown as FoodRow[];
      break;
    }
  }
  return new Map(rows.map((f) => [f.id, f]));
}

const portionFood = (f: FoodRow): PortionFood => ({
  unitBase: f.unit_base === "ml" ? "ml" : "g",
  pieceGrams: f.piece_g == null ? null : Number(f.piece_g),
  servingGrams: f.serving_g == null ? null : Number(f.serving_g),
  packageGrams: f.package_g == null ? null : Number(f.package_g),
});

/** Surovina tak, ako ju posiela editor (len id potraviny a množstvo — makrá server berie z DB). */
export interface IngredientDraft {
  entry_id?: unknown;
  food_id?: unknown;
  grams?: unknown;
  portion_unit?: unknown;
  portion_qty?: unknown;
}

/**
 * Zloží uložené suroviny z konceptu: názov a makrá z `foods` (snapshot v čase uloženia), gramy z množstva × jednotky
 * podľa údajov potraviny v DB. Potravina medzitým zmazaná z knižnice → ostane snapshot predchádzajúcej verzie
 * (rovnaký entry_id + food_id), inak chyba. null = neplatná surovina.
 */
export async function buildIngredients(
  supabase: SupabaseClient,
  drafts: IngredientDraft[],
  previous: RecipeIngredient[],
  /** jazyk, v ktorom sa uloží názov potraviny do snapshotu (čeština = foods.name_cs, inak name) */
  locale: Locale = "sk",
): Promise<{ ok: true; ingredients: RecipeIngredient[] } | { ok: false; code: "invalid" | "foodMissing" | "db"; name?: string }> {
  const ids = [...new Set(drafts.map((d) => d.food_id).filter((id): id is string => typeof id === "string" && id.length > 0))];
  const foods = await loadFoods(supabase, ids);
  const prevById = new Map(previous.map((p) => [p.entry_id, p]));
  const out: RecipeIngredient[] = [];

  for (const d of drafts) {
    if (!d || typeof d.food_id !== "string" || !d.food_id) return { ok: false, code: "invalid" };
    const rawGrams = typeof d.grams === "number" ? d.grams : Number(d.grams);
    let grams = Math.round(rawGrams * 10) / 10;
    if (!Number.isFinite(grams) || grams <= 0 || grams > MAX_PORTION_GRAMS) return { ok: false, code: "invalid" };

    const entryId = typeof d.entry_id === "string" && RECIPE_ENTRY_ID_RE.test(d.entry_id) ? d.entry_id : randomUUID();
    const food = foods.get(d.food_id);
    const prev = prevById.get(entryId);
    const snapshot = food
      ? { food_name: foodNameForLocale(food, locale), kcal_100g: Number(food.kcal_100g), protein_100g: Number(food.protein_100g), carbs_100g: Number(food.carbs_100g), fat_100g: Number(food.fat_100g) }
      : prev && prev.food_id === d.food_id
        ? { food_name: prev.food_name, kcal_100g: prev.kcal_100g, protein_100g: prev.protein_100g, carbs_100g: prev.carbs_100g, fat_100g: prev.fat_100g }
        : null;
    if (!snapshot) return { ok: false, code: "foodMissing" };

    // množstvo × jednotka sa prepočíta z hodnôt potraviny v DB (rovnako ako builder jedálnička)
    let portion: { portion_unit: PortionUnit; portion_qty: number; portion_base: BaseUnit } | null = null;
    const qty = Math.round((typeof d.portion_qty === "number" ? d.portion_qty : Number(d.portion_qty)) * 100) / 100;
    if (isPortionUnit(d.portion_unit) && Number.isFinite(qty) && qty > 0) {
      const g = food ? portionGrams(d.portion_unit, qty, portionFood(food)) : null;
      if (g !== null && g <= MAX_PORTION_GRAMS) {
        grams = g;
        portion = { portion_unit: d.portion_unit, portion_qty: qty, portion_base: food?.unit_base === "ml" ? "ml" : "g" };
      } else if (!food && prev && prev.food_id === d.food_id && prev.portion_unit === d.portion_unit && prev.portion_qty === qty) {
        portion = { portion_unit: d.portion_unit, portion_qty: qty, portion_base: prev.portion_base === "ml" ? "ml" : "g" };
      }
    }
    out.push({ entry_id: entryId, food_id: d.food_id, grams, ...(portion ?? {}), ...snapshot });
  }
  return { ok: true, ingredients: out };
}
