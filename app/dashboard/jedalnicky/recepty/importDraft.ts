// Odovzdanie konceptu importovaného receptu medzi dialógom a editorom (len sessionStorage prehliadača — nič sa
// neukladá do DB, kým tréner recept sám neuloží). Koncept sa prečíta a zmaže hneď po otvorení editora; starší než
// 30 minút sa ignoruje. Údaje sú len pomôcka na predvyplnenie: pri uložení server všetko overí znova (suroviny, makrá z DB).

import { MEAL_SLOT_ORDER } from "@/lib/meals";
import { RECIPE_MAX_INGREDIENTS } from "@/lib/recipes";
import type { ImportDraft } from "@/lib/recipeImportCore";

export const IMPORT_DRAFT_KEY = "fitpilot.recipeImportDraft";
export const IMPORT_DRAFT_PARAM = "import";
export const IMPORT_DRAFT_TTL_MS = 30 * 60_000;

const isStr = (v: unknown): v is string => typeof v === "string";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Overí tvar konceptu z sessionStorage (nedôveruje mu; zlý tvar = null). */
export function readImportDraft(raw: string | null, now = Date.now()): ImportDraft | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { at?: unknown; draft?: unknown };
    if (!isNum(parsed.at) || now - parsed.at > IMPORT_DRAFT_TTL_MS || now < parsed.at - 60_000) return null;
    const d = parsed.draft as Partial<ImportDraft> | undefined;
    if (!d || !isStr(d.name) || !isStr(d.description) || !Array.isArray(d.steps) || !d.steps.every(isStr)) return null;
    if (!isNum(d.servings) || !Array.isArray(d.ingredients) || !Array.isArray(d.unmatched) || !isNum(d.totalLines)) return null;
    if (d.ingredients.length + d.unmatched.length > RECIPE_MAX_INGREDIENTS) return null;
    for (const i of d.ingredients) {
      if (!i || !isStr(i.entry_id) || !isStr(i.food_id) || !isStr(i.food_name) || !isNum(i.grams)) return null;
    }
    for (const u of d.unmatched) {
      if (!u || !isStr(u.entry_id) || !isStr(u.original)) return null;
    }
    return {
      name: d.name,
      description: d.description,
      steps: d.steps,
      servings: d.servings,
      prepMinutes: isNum(d.prepMinutes) ? d.prepMinutes : null,
      mealSlots: (Array.isArray(d.mealSlots) ? d.mealSlots : []).filter((s) => (MEAL_SLOT_ORDER as readonly string[]).includes(s)),
      tags: Array.isArray(d.tags) ? d.tags.filter(isStr) : [],
      sourceUrl: isStr(d.sourceUrl) ? d.sourceUrl : null,
      ingredients: d.ingredients,
      unmatched: d.unmatched.map((u) => ({ entry_id: u.entry_id, original: u.original, grams: isNum(u.grams) ? u.grams : null })),
      totalLines: d.totalLines,
    };
  } catch {
    return null;
  }
}
