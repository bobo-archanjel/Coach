// FitPilot — knižnica receptov FitPilot (migrácia 0095): čisté funkcie bez Next/Supabase. Globálne recepty
// (trainer_id IS NULL) majú slovenské texty a voliteľné české (*_cs; NULL = použi slovenský text, rovnako ako
// foods.name_cs). Testy: e2e/recipe-library.spec.ts.

import type { Locale } from "@/lib/i18n/locales";
import { splitSteps, joinSteps } from "@/lib/recipes";
import { staticImageUrl } from "@/lib/recipeImages";

/** Riadok globálneho receptu (stĺpce potrebné na zobrazenie a kopírovanie). */
export interface LibraryRecipeRow {
  id: string;
  external_id: string | null;
  name: string;
  name_cs: string | null;
  description: string | null;
  description_cs: string | null;
  instructions: string | null;
  instructions_cs: string | null;
  servings: number;
  prep_minutes: number | null;
  tags: string[] | null;
  tags_cs: string[] | null;
  meal_slots: string[] | null;
  ingredients: unknown;
  /** fotka knižnice (`static:recipes/library/<slug>.webp`, migrácia 0096) a jej zdroj; pred 0096 NULL / stĺpec chýba */
  image_path?: string | null;
  image_credit?: unknown;
}

export const LIBRARY_COLUMNS =
  "id, external_id, name, name_cs, description, description_cs, instructions, instructions_cs, servings, prep_minutes, tags, tags_cs, meal_slots, ingredients";

/** Postupnosť selectov od najúplnejšieho: so zdrojom fotky (0096), potom len s cestou fotky (0094), potom bez fotky. */
export const LIBRARY_SELECT_LADDER = [`${LIBRARY_COLUMNS}, image_path, image_credit`, `${LIBRARY_COLUMNS}, image_path`, LIBRARY_COLUMNS];

const text = (v: string | null | undefined): string | null => (v && v.trim() ? v : null);

/** Český text v češtine (ak existuje), inak slovenský. */
export function localized(sk: string | null | undefined, cs: string | null | undefined, locale: Locale): string | null {
  return (locale === "cs" ? text(cs) : null) ?? text(sk);
}

export interface LibraryTexts {
  name: string;
  description: string | null;
  steps: string[];
  tags: string[];
}

/** Texty receptu v jazyku používateľa (CS s návratom na SK po poliach). */
export function libraryTexts(row: LibraryRecipeRow, locale: Locale): LibraryTexts {
  const tags = locale === "cs" && row.tags_cs && row.tags_cs.length > 0 ? row.tags_cs : (row.tags ?? []);
  return {
    name: localized(row.name, row.name_cs, locale) ?? row.name,
    description: localized(row.description, row.description_cs, locale),
    steps: splitSteps(localized(row.instructions, row.instructions_cs, locale)),
    tags,
  };
}

/**
 * Polia nového (vlastného) receptu trénera skopírovaného z knižnice: texty v jazyku trénera, `copied_from` = id originálu.
 * Suroviny sa dopĺňajú zvlášť (server ich znova nasnímkuje z `foods`). external_id sa NEKOPÍRUJE (patrí globálnym receptom).
 */
export function libraryCopyFields(row: LibraryRecipeRow, locale: Locale) {
  const t = libraryTexts(row, locale);
  // fotka knižnice sa kopíruje tak, ako je (statická cesta + zdroj); neplatná cesta sa nepreberie
  const image = staticImageUrl(row.image_path)
    ? { image_path: row.image_path, ...(row.image_credit !== undefined ? { image_credit: row.image_credit } : {}) }
    : {};
  return {
    ...image,
    name: t.name,
    description: t.description,
    instructions: t.steps.length > 0 ? joinSteps(t.steps) : null,
    servings: row.servings,
    prep_minutes: row.prep_minutes,
    tags: t.tags,
    meal_slots: row.meal_slots ?? [],
    visible_to_clients: false,
    copied_from: row.id,
  };
}
