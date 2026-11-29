"use server";

// Import receptu z vloženého textu alebo z odkazu (tarifa Pro a Business, migrácia 0095). NIČ sa neukladá: server vráti
// koncept (ImportDraft), ktorý sa otvorí v editore ako neuložený a tréner ho po kontrole uloží bežným tlačidlom.
//
// Tok: tarifa → session → limity (pamäť + atomická rezervácia AI) → zdroj (text, alebo stiahnutie stránky cez
// lib/safeFetch.ts: SSRF ochrana, JSON-LD → inak text stránky) → AI extrakcia s hľadaním potravín
// (lib/ai/recipeImport.ts) → prísna validácia výstupu → overenie food_id v DB pod session trénera + snapshot makier
// z DB (nikdy z modelu) → koncept. Obrázok z JSON-LD sa v tejto fáze nesťahuje (autorské práva).

import { randomUUID } from "crypto";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { trainerBlock } from "@/lib/billing/server";
import { getUserLocale } from "@/lib/i18n/server";
import { allowWithinWindow } from "@/lib/rateLimitMemory";
import { AI_MODEL, isAiConfigured } from "@/lib/ai/client";
import { logAiUsage } from "@/lib/ai/logUsage";
import { AI_RECIPE_IMPORT_DAILY_LIMIT_PER_TRAINER, reserveAiSlot } from "@/lib/ai/rateLimit";
import { runRecipeImport } from "@/lib/ai/recipeImport";
import { foodNameForLocale } from "@/lib/foodStaples";
import { safeFetchText, validateImportUrl } from "@/lib/safeFetch";
import { extractRecipeFromBody } from "@/lib/recipeJsonLd";
import {
  IMPORT_TEXT_MIN,
  IMPORT_TEXT_RAW_MAX,
  buildImportDraft,
  jsonLdToSourceText,
  normalizeSourceUrl,
  sanitizeSourceText,
  type FoodSnapshotRow,
  type ImportDraft,
  type ImportErrorCode,
} from "@/lib/recipeImportCore";
import { isMissingRecipeLibraryColumns } from "@/lib/recipesData";
import { isMissingRecipesTable, loadFoods } from "@/lib/recipesServer";

export interface RecipeImportState {
  error: string | null;
  draft?: ImportDraft;
}

export async function importRecipeAction(_prev: RecipeImportState, formData: FormData): Promise<RecipeImportState> {
  const t = await getTranslations("recipes.import.errors");
  const fail = (code: ImportErrorCode, values?: Record<string, string | number>): RecipeImportState => ({ error: t(code, values) });

  const blocked = await trainerBlock({ feature: "recipes" });
  if (blocked) return { error: blocked };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("notSignedIn");

  // rýchla pamäťová brzda (sťahovanie cudzích stránok a AI sú drahé); atomický denný limit je až pri rezervácii AI nižšie
  if (!allowWithinWindow(`recipe-import:${user.id}`, 8, 10 * 60_000)) return fail("tooManyRequests");

  // migrácia 0095 (source_url, ai_usage.kind = recipe_import) — bez nej import nespúšťať (nezbytočne by sa platila AI)
  const probe = await supabase.from("recipes").select("source_url").eq("trainer_id", user.id).limit(1);
  if (probe.error) {
    if (isMissingRecipesTable(probe.error) || isMissingRecipeLibraryColumns(probe.error)) return fail("notReady");
    console.error("recipes.import probe:", probe.error.message);
    return fail("aiFailed");
  }

  const mode = formData.get("mode") === "url" ? "url" : "text";
  let sourceText = "";
  let sourceUrl: string | null = null;

  if (mode === "text") {
    const raw = formData.get("text");
    const text = typeof raw === "string" ? raw : "";
    if (text.trim().length < IMPORT_TEXT_MIN) return fail("textTooShort");
    if (text.length > IMPORT_TEXT_RAW_MAX) return fail("textTooLong", { max: IMPORT_TEXT_RAW_MAX });
    sourceText = sanitizeSourceText(text);
  } else {
    const rawUrl = formData.get("url");
    const checked = validateImportUrl(typeof rawUrl === "string" ? rawUrl : "");
    if (!checked.ok) return fail(checked.code === "invalid" ? "invalidUrl" : "urlBlocked");
    const page = await safeFetchText(checked.url.toString());
    if (!page.ok) {
      if (page.code === "timeout") return fail("fetchTimeout");
      if (page.code === "tooLarge") return fail("fetchTooLarge");
      if (page.code === "contentType") return fail("fetchNotHtml");
      if (page.code === "invalid" || page.code === "protocol" || page.code === "credentials") return fail("invalidUrl");
      if (page.code === "host" || page.code === "port" || page.code === "dns") return fail("urlBlocked");
      return fail("fetchFailed");
    }
    const extracted = extractRecipeFromBody(page.text, page.contentType);
    sourceText = extracted.kind === "jsonld" ? jsonLdToSourceText(extracted.recipe) : sanitizeSourceText(extracted.text);
    if (sourceText.length < IMPORT_TEXT_MIN) return fail("noRecipe");
    sourceUrl = normalizeSourceUrl(page.finalUrl);
  }

  if (!isAiConfigured()) return fail("aiNotConfigured");

  // atomická rezervácia PRED volaním modelu (nulové náklady pri zamietnutí), per tréner — lib/ai/rateLimit.ts
  const slot = await reserveAiSlot({
    supabase,
    kind: "recipe_import",
    trainerId: user.id,
    model: AI_MODEL.RECIPE_IMPORT,
    subject: "trainer",
    subjectLimit: AI_RECIPE_IMPORT_DAILY_LIMIT_PER_TRAINER(),
  });
  if (!slot.allowed) return slot.globallyLimited ? fail("aiBusy") : fail("aiLimit", { limit: AI_RECIPE_IMPORT_DAILY_LIMIT_PER_TRAINER() });

  const locale = await getUserLocale();
  const result = await runRecipeImport({ supabase, trainerId: user.id, locale, sourceText });

  // spotreba sa zapíše vždy (aj pri zlyhaní) a dokončí rezerváciu
  await logAiUsage({
    trainerId: user.id,
    kind: "recipe_import",
    model: AI_MODEL.RECIPE_IMPORT,
    inputTokens: result.usage.inputTokens,
    outputTokens: result.usage.outputTokens,
    reservationId: slot.reservationId,
  });

  if (!result.ok) {
    if (result.reason === "no_recipe") return fail("noRecipe");
    if (result.reason === "too_many_ingredients") return fail("tooManyIngredients");
    return fail("aiFailed");
  }

  // overenie food_id v DB pod session trénera (RLS: globálne + vlastné potraviny) a snapshot makier z `foods` — nie z modelu
  const wanted = [...new Set(result.recipe.lines.flatMap((l) => (l.foodId ? [l.foodId] : [])))];
  const rows = await loadFoods(supabase, wanted);
  const foods = new Map<string, FoodSnapshotRow>();
  for (const [id, f] of rows) {
    foods.set(id, {
      id,
      name: foodNameForLocale(f, locale),
      kcal_100g: Number(f.kcal_100g),
      protein_100g: Number(f.protein_100g),
      carbs_100g: Number(f.carbs_100g),
      fat_100g: Number(f.fat_100g),
      unit_base: f.unit_base === "ml" ? "ml" : "g",
    });
  }
  const draft = buildImportDraft(result.recipe, foods, sourceUrl, () => randomUUID());
  return { error: null, draft };
}
