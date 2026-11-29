// FitPilot — knižnica receptov (migrácia 0095): načítanie zdrojových dát a prepočet surovín.
// Spoločné pre generátor SQL (scripts/build-recipe-library.mjs) a test (e2e/recipe-library.spec.ts).
// Čisté funkcie, žiadny prístup k DB ani k sieti.
//
// Zdroj: data/recipe-library/*.json (súbory začínajúce "_" sú pomocné: _tags.json = preklad štítkov).
// Suroviny: [external_id potraviny, množstvo] — množstvo je číslo (gramy / ml) alebo reťazec "<n>ks"
// (kusy; gramy = n × piece_g potraviny podľa scripts/staples-ciqual.json).
// Makrá potravín (kontrolný snapshot zo scripts/import-staples.mjs, dry-run): scripts/staples-macros.json.

import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(here, "..");

const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));

/** Načíta všetky recepty (poradie podľa názvu súboru, potom podľa poradia v súbore) a preklad štítkov. */
export function loadRecipeLibrary(root = REPO_ROOT) {
  const dir = path.join(root, "data", "recipe-library");
  const tags = readJson(path.join(dir, "_tags.json"));
  const recipes = [];
  for (const f of readdirSync(dir).sort()) {
    if (f.startsWith("_") || !f.endsWith(".json")) continue;
    for (const r of readJson(path.join(dir, f))) recipes.push({ ...r, file: f });
  }
  return { tags, recipes };
}

/** Potraviny, ktoré importuje scripts/import-staples.mjs: external_id → { name, nameCs, kcal, protein, carbs, fat, unit, pieceG }. */
export function loadStaples(root = REPO_ROOT) {
  const list = readJson(path.join(root, "scripts", "staples-ciqual.json"));
  const macros = readJson(path.join(root, "scripts", "staples-macros.json"));
  const out = new Map();
  for (const e of list) {
    const ext = e.manual ? `fitpilot:${e.id}` : `ciqual:${e.ciqualCode}`;
    const m = macros[ext];
    if (!m) continue;
    out.set(ext, { name: e.nameSk, nameCs: e.nameCs, kcal: m.kcal, protein: m.protein, carbs: m.carbs, fat: m.fat, unit: e.unit === "ml" ? "ml" : "g", pieceG: e.pieceG ?? null });
  }
  return out;
}

const PIECES_RE = /^(\d+(?:\.\d+)?)ks$/;

/**
 * Suroviny receptu → [{ ext, grams, pieces }] (pieces = počet kusov alebo null). Neznáma potravina, kusy
 * pri potravine bez piece_g alebo neplatné množstvo = chyba.
 */
export function resolveIngredients(recipe, staples) {
  return recipe.ing.map(([ext, qty]) => {
    const food = staples.get(ext);
    if (!food) throw new Error(`${recipe.id}: neznáma potravina ${ext}`);
    if (typeof qty === "number") {
      if (!(qty > 0 && qty <= 5000)) throw new Error(`${recipe.id}: neplatné množstvo ${qty} (${ext})`);
      return { ext, grams: qty, pieces: null };
    }
    const m = typeof qty === "string" ? PIECES_RE.exec(qty) : null;
    if (!m || !food.pieceG) throw new Error(`${recipe.id}: neplatné množstvo ${JSON.stringify(qty)} (${ext})`);
    const pieces = Number(m[1]);
    return { ext, grams: Math.round(pieces * food.pieceG * 10) / 10, pieces };
  });
}

/** Súčty a makrá na porciu (rovnaký výpočet ako lib/recipes.ts → recipePerServing, len nad staples-macros). */
export function perServing(recipe, staples) {
  let grams = 0;
  let kcal = 0;
  let protein = 0;
  let carbs = 0;
  let fat = 0;
  for (const i of resolveIngredients(recipe, staples)) {
    const f = staples.get(i.ext);
    const k = i.grams / 100;
    grams += i.grams;
    kcal += f.kcal * k;
    protein += f.protein * k;
    carbs += f.carbs * k;
    fat += f.fat * k;
  }
  const s = recipe.servings;
  return { grams: grams / s, kcal: kcal / s, protein: protein / s, carbs: carbs / s, fat: fat / s };
}
