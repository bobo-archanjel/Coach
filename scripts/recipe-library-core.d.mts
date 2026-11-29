// Typy pre scripts/recipe-library-core.mjs (používa ich e2e/recipe-library.spec.ts).
export const REPO_ROOT: string;

export interface LibraryRecipeText {
  name: string;
  desc: string;
  steps: string[];
}

export interface LibraryRecipe {
  id: string;
  file: string;
  slots: string[];
  servings: number;
  min: number;
  tags: string[];
  sk: LibraryRecipeText;
  cs: LibraryRecipeText;
  ing: [string, number | string][];
}

export interface StapleFood {
  name: string;
  nameCs: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  unit: "g" | "ml";
  pieceG: number | null;
}

export function loadRecipeLibrary(root?: string): { tags: Record<string, { sk: string; cs: string }>; recipes: LibraryRecipe[] };
export function loadStaples(root?: string): Map<string, StapleFood>;
export function resolveIngredients(recipe: LibraryRecipe, staples: Map<string, StapleFood>): { ext: string; grams: number; pieces: number | null }[];
export function perServing(
  recipe: LibraryRecipe,
  staples: Map<string, StapleFood>,
): { grams: number; kcal: number; protein: number; carbs: number; fat: number };
