// Typy pre scripts/build-recipe-library.mjs (používa ich e2e/recipe-library.spec.ts).
export function buildSeedSql(): string;
export function buildImagesSql(): string;
export function validateImage(r: import("./recipe-library-core.mjs").LibraryRecipe): {
  id: string;
  file: string;
  credit: { author_name: string; author_url: string; photo_url: string; unsplash_id: string };
};
