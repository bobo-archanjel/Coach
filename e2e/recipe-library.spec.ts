// i18n-ignore-file: testovacie vety (SK) pre knižnicu receptov FitPilot
import { test, expect } from "@playwright/test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import type { LibraryRecipe, StapleFood } from "../scripts/recipe-library-core.mjs";
import { pathToFileURL } from "node:url";
import { libraryCopyFields, libraryTexts, localized, type LibraryRecipeRow } from "../lib/recipeLibrary";
import { recipePerServing, isOwnRecipeImagePath, type RecipeIngredient } from "../lib/recipes";
import { isStaticImagePath, parseImageCredit, staticImageUrl } from "../lib/recipeImages";
import { MEAL_SLOT_ORDER } from "../lib/meals";

/**
 * Knižnica receptov FitPilot (migrácia 0095): zdrojové dáta (data/recipe-library/*.json) sa overujú proti zoznamu
 * základných potravín (scripts/staples-ciqual.json + scripts/staples-macros.json), SK a CS texty, rozumné makrá,
 * pravdivosť štítkov, aktuálnosť vygenerovaného SQL a statické vlastnosti migrácie. Žiadna DB ani sieť.
 */

// skripty sú natívne ES moduly (.mjs, import.meta) — Playwright ich nevie transformovať, preto sa načítajú natívnym import()
const REPO_ROOT = path.resolve(__dirname, "..");
const nativeImport = new Function("p", "return import(p)") as (p: string) => Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const scriptUrl = (name: string) => pathToFileURL(path.join(REPO_ROOT, "scripts", name)).href;

let TAGS: Record<string, { sk: string; cs: string }> = {};
let RECIPES: LibraryRecipe[] = [];
let STAPLES = new Map<string, StapleFood>();
let migrationSql = "";
let buildSeedSql: () => string = () => "";
let resolveIngredients: (r: LibraryRecipe, s: Map<string, StapleFood>) => { ext: string; grams: number; pieces: number | null }[] = () => [];
let perServing: (r: LibraryRecipe, s: Map<string, StapleFood>) => { kcal: number } = () => ({ kcal: 0 });

test.beforeAll(async () => {
  const core = await nativeImport(scriptUrl("recipe-library-core.mjs"));
  const builder = await nativeImport(scriptUrl("build-recipe-library.mjs"));
  const lib = core.loadRecipeLibrary();
  TAGS = lib.tags;
  RECIPES = lib.recipes;
  STAPLES = core.loadStaples();
  resolveIngredients = core.resolveIngredients;
  perServing = core.perServing;
  buildSeedSql = builder.buildSeedSql;
  migrationSql = readFileSync(path.join(REPO_ROOT, "supabase", "migrations", "0095_recipe_library.sql"), "utf8").split(String.fromCharCode(13, 10)).join(String.fromCharCode(10));
});

const MEAT_FISH = new Set([
  "ciqual:36017", "ciqual:36024", "ciqual:36304", "ciqual:6206", "ciqual:6116", "ciqual:6250", "ciqual:6252", "ciqual:28204", "ciqual:28302", "ciqual:6521",
  "ciqual:34001", "ciqual:28900", "ciqual:28964", "ciqual:26036", "ciqual:26037", "ciqual:26064", "ciqual:26039", "ciqual:26043", "ciqual:26044",
  "ciqual:26134", "ciqual:27009", "ciqual:26051", "ciqual:26065", "ciqual:26040", "ciqual:10059",
]);
const isAnimalProduct = (ext: string) => /^ciqual:(19|12|22)\d+$/.test(ext) || ext === "ciqual:16400" || ext === "ciqual:31008" || ext.startsWith("fitpilot:tvaroh");

const toIngredients = (r: LibraryRecipe): RecipeIngredient[] =>
  resolveIngredients(r, STAPLES).map((i, idx) => {
    const f = STAPLES.get(i.ext)!;
    return { entry_id: `l${idx + 1}`, food_id: i.ext, food_name: f.name, grams: i.grams, kcal_100g: f.kcal, protein_100g: f.protein, carbs_100g: f.carbs, fat_100g: f.fat };
  });

test.describe("zdrojové dáta knižnice", () => {
  test("rozsah: aspoň 60 receptov a pokrytie jedál dňa", () => {
    expect(RECIPES.length).toBeGreaterThanOrEqual(60);
    const count = (slot: string) => RECIPES.filter((r) => r.slots.includes(slot)).length;
    expect(count("ranajky")).toBeGreaterThanOrEqual(15);
    expect(count("desiata") + count("olovrant")).toBeGreaterThanOrEqual(12);
    expect(count("obed")).toBeGreaterThanOrEqual(15);
    expect(count("vecera")).toBeGreaterThanOrEqual(15);
    expect(RECIPES.filter((r) => r.tags.includes("smoothie") || r.tags.includes("sweet")).length).toBeGreaterThanOrEqual(5);
    expect(RECIPES.filter((r) => r.tags.includes("veg") || r.tags.includes("vegan")).length).toBeGreaterThanOrEqual(15);
  });

  test("id sú jedinečné a bezpečné pre external_id; názvy sa neopakujú", () => {
    const ids = RECIPES.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id, id).toMatch(/^[a-z0-9-]{3,60}$/);
    expect(new Set(RECIPES.map((r) => r.sk.name.toLowerCase())).size).toBe(RECIPES.length);
    expect(new Set(RECIPES.map((r) => r.cs.name.toLowerCase())).size).toBe(RECIPES.length);
  });

  test("každý recept má slovenské aj české texty v povolených dĺžkach", () => {
    for (const r of RECIPES) {
      for (const lang of ["sk", "cs"] as const) {
        const x = r[lang];
        expect(x.name.trim().length, `${r.id} ${lang} názov`).toBeGreaterThan(2);
        expect([...x.name].length, `${r.id} ${lang} názov`).toBeLessThanOrEqual(120);
        expect(x.desc.trim().length, `${r.id} ${lang} popis`).toBeGreaterThan(10);
        expect(x.desc.length, `${r.id} ${lang} popis`).toBeLessThanOrEqual(2000);
        expect(x.steps.length, `${r.id} ${lang} kroky`).toBeGreaterThanOrEqual(2);
        expect(x.steps.length, `${r.id} ${lang} kroky`).toBeLessThanOrEqual(40);
        for (const s of x.steps) {
          expect(s.trim().length, `${r.id} ${lang} krok`).toBeGreaterThan(5);
          expect([...s].length, `${r.id} ${lang} krok`).toBeLessThanOrEqual(1000);
          expect(s, `${r.id} ${lang} krok bez nového riadku`).not.toMatch(/[\r\n]/);
        }
        expect(x.steps.join("\n").length).toBeLessThanOrEqual(10000);
      }
      // CS verzia je preklad, nie kópia SK textu
      expect(JSON.stringify(r.cs), `${r.id} cs text`).not.toBe(JSON.stringify(r.sk));
      expect(r.cs.steps.join(" "), `${r.id} cs postup`).not.toBe(r.sk.steps.join(" "));
      expect(r.sk.name + r.sk.desc + r.sk.steps.join("")).not.toMatch(/[ěřůŘŮĚ]/); // žiadna čeština v slovenskom texte
    }
  });

  test("polia receptu zodpovedajú obmedzeniam tabuľky recipes", () => {
    for (const r of RECIPES) {
      expect(Number.isInteger(r.servings) && r.servings >= 1 && r.servings <= 50, `${r.id} porcie`).toBe(true);
      expect(Number.isInteger(r.min) && r.min >= 1 && r.min <= 1440, `${r.id} čas`).toBe(true);
      expect(r.slots.length, `${r.id} jedlá dňa`).toBeGreaterThan(0);
      for (const s of r.slots) expect((MEAL_SLOT_ORDER as readonly string[]).includes(s), `${r.id} ${s}`).toBe(true);
      expect(r.tags.length, `${r.id} štítky`).toBeLessThanOrEqual(10);
      for (const t of r.tags) {
        expect(TAGS[t], `${r.id} neznámy štítok ${t}`).toBeTruthy();
        expect([...TAGS[t].sk].length).toBeLessThanOrEqual(30);
        expect([...TAGS[t].cs].length).toBeLessThanOrEqual(30);
      }
      expect(new Set(r.tags).size).toBe(r.tags.length);
      expect(r.ing.length, `${r.id} suroviny`).toBeGreaterThanOrEqual(2);
      expect(r.ing.length, `${r.id} suroviny`).toBeLessThanOrEqual(60);
    }
  });
});

test.describe("suroviny a makrá", () => {
  test("každá surovina je existujúca základná potravina (external_id zo import-staples), bez duplicít", () => {
    for (const r of RECIPES) {
      const exts = r.ing.map(([ext]) => ext);
      expect(new Set(exts).size, `${r.id} duplicitná surovina`).toBe(exts.length);
      for (const ext of exts) expect(STAPLES.has(ext), `${r.id}: ${ext} nie je v scripts/staples-ciqual.json`).toBe(true);
      // resolveIngredients vyhodí chybu pri neplatnom množstve / kusoch bez piece_g
      const resolved = resolveIngredients(r, STAPLES);
      for (const i of resolved) {
        expect(i.grams, `${r.id} ${i.ext}`).toBeGreaterThan(0);
        expect(i.grams, `${r.id} ${i.ext}`).toBeLessThanOrEqual(5000);
      }
    }
  });

  test("kusy sa prepočítajú podľa piece_g potraviny", () => {
    const egg = RECIPES.find((r) => r.id === "omeleta-spenat-feta")!;
    expect(resolveIngredients(egg, STAPLES)[0]).toEqual({ ext: "ciqual:22000", grams: 165, pieces: 3 });
    expect(() => resolveIngredients({ ...egg, ing: [["ciqual:36017", "2ks"]] }, STAPLES)).toThrow(); // kuracie nemá piece_g
    expect(() => resolveIngredients({ ...egg, ing: [["ciqual:99999999", 10]] }, STAPLES)).toThrow();
    expect(() => resolveIngredients({ ...egg, ing: [["ciqual:22000", 0]] }, STAPLES)).toThrow();
    expect(() => resolveIngredients({ ...egg, ing: [["ciqual:22000", 6000]] }, STAPLES)).toThrow();
  });

  test("makrá na porciu sú rozumné (rovnaký výpočet ako recipePerServing v appke)", () => {
    for (const r of RECIPES) {
      const ps = recipePerServing(toIngredients(r), r.servings);
      expect(ps.kcal, `${r.id} kcal`).toBeGreaterThanOrEqual(100);
      expect(ps.kcal, `${r.id} kcal`).toBeLessThanOrEqual(850);
      expect(ps.proteinG, `${r.id} bielkoviny`).toBeGreaterThanOrEqual(3);
      expect(ps.proteinG, `${r.id} bielkoviny`).toBeLessThanOrEqual(70);
      expect(ps.fatG, `${r.id} tuky`).toBeLessThanOrEqual(60);
      expect(ps.carbsG, `${r.id} sacharidy`).toBeLessThanOrEqual(110);
      expect(ps.grams, `${r.id} hmotnosť porcie`).toBeGreaterThanOrEqual(25);
      expect(ps.grams, `${r.id} hmotnosť porcie`).toBeLessThanOrEqual(900);
      // energia z makier (4B + 4S + 9T) sa nesmie výrazne rozchádzať s kcal (CIQUAL energia, vláknina a rôzne zaokrúhlenia)
      const fromMacros = 4 * ps.proteinG + 4 * ps.carbsG + 9 * ps.fatG;
      expect(Math.abs(fromMacros - ps.kcal) / ps.kcal, `${r.id} kcal vs makrá`).toBeLessThan(0.3);
      // zhoda s generátorovým prepočtom nad snapshotom makier
      expect(perServing(r, STAPLES).kcal).toBeCloseTo(ps.kcal, -1);
    }
  });

  test("štítky hovoria pravdu o makrách a surovinách", () => {
    for (const r of RECIPES) {
      const ps = recipePerServing(toIngredients(r), r.servings);
      const exts = r.ing.map(([e]) => e);
      if (r.tags.includes("vp")) expect(ps.proteinG, `${r.id} „vysoký proteín“`).toBeGreaterThanOrEqual(20);
      if (r.tags.includes("lowcarb")) expect(ps.carbsG, `${r.id} „nízke sacharidy“`).toBeLessThanOrEqual(20);
      if (r.tags.includes("veg") || r.tags.includes("vegan")) expect(exts.filter((e) => MEAT_FISH.has(e)), `${r.id} vegetariánske`).toEqual([]);
      if (r.tags.includes("vegan")) expect(exts.filter(isAnimalProduct), `${r.id} vegánske`).toEqual([]);
      if (r.tags.includes("quick")) expect(r.min, `${r.id} rýchle`).toBeLessThanOrEqual(30);
    }
  });
});

test.describe("vygenerovaná migrácia 0095", () => {
  test("SEED v migrácii je aktuálny voči zdrojovým dátam (node scripts/build-recipe-library.mjs)", () => {
    const begin = migrationSql.indexOf("-- >>> SEED (generované, neupravuj ručne) >>>");
    const end = migrationSql.indexOf("-- <<< SEED <<<");
    expect(begin).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(begin);
    const seed = migrationSql.slice(begin, end).split("\n").slice(1).join("\n").trim();
    expect(seed).toBe(buildSeedSql().trim());
  });

  test("seed obsahuje všetky recepty a suroviny sa hľadajú podľa external_id; chýbajúca potravina = recept sa preskočí", () => {
    const seed = buildSeedSql();
    expect((seed.match(/^ {4}\('fitpilot:/gm) ?? []).length).toBe(RECIPES.length + RECIPES.reduce((a, r) => a + r.ing.length, 0));
    for (const r of RECIPES) expect(seed).toContain(`'fitpilot:${r.id}'`);
    expect(seed).toMatch(/left join public\.foods f on f\.external_id = l\.food_ext and f\.trainer_id is null/);
    expect(seed).toMatch(/where r\.n = r\.found/);
    expect(seed).toMatch(/on conflict \(external_id\) do update/);
    expect(seed).toMatch(/where recipes\.trainer_id is null;/);
    // snapshot do ingredients rovnako ako v aplikácii
    for (const k of ["entry_id", "food_id", "food_name", "grams", "kcal_100g", "protein_100g", "carbs_100g", "fat_100g", "portion_unit", "portion_qty", "portion_base"]) expect(seed).toContain(`'${k}'`);
  });

  test("migrácia nikdy nezapisuje do foods ani nemení cudzie dáta", () => {
    expect(migrationSql).not.toMatch(/\b(insert\s+into|update|delete\s+from|truncate)\s+(table\s+)?public\.foods\b/i);
    expect(migrationSql).not.toMatch(/drop\s+table|drop\s+column/i);
    // upratanie seedu maže len globálne riadky knižnice
    expect(migrationSql).toMatch(/delete from public\.recipes\s+where trainer_id is null and external_id like 'fitpilot:%'/);
  });

  test("RLS: globálne riadky číta len tréner s funkciou Recepty, zápis cez API ostáva viazaný na vlastného trénera", () => {
    expect(migrationSql).toContain("alter column trainer_id drop not null");
    expect(migrationSql).toMatch(/create policy "recipes_select_library"[\s\S]*?using \(trainer_id is null and public\.my_trainer_has_recipes\(\)\)/);
    // insert/update: auth.uid() = trainer_id (NULL → neprejde) + external_id musí byť NULL
    expect(migrationSql).toMatch(/recipes_insert_own_trainer[\s\S]*?with check \(auth\.uid\(\) = trainer_id and external_id is null/);
    expect(migrationSql).toMatch(/recipes_update_own_trainer[\s\S]*?with check \(auth\.uid\(\) = trainer_id and external_id is null/);
    // žiadna politika nedovoľuje zápis do riadkov s trainer_id IS NULL
    for (const m of migrationSql.matchAll(/create policy "([^"]+)"\s+on public\.recipes for (insert|update|delete|all)([\s\S]*?);/g)) {
      expect(m[3], `politika ${m[1]}`).toContain("auth.uid() = trainer_id");
    }
    // globálny riadok musí mať external_id; external_id je jedinečný
    expect(migrationSql).toContain("check (trainer_id is not null or external_id is not null)");
    expect(migrationSql).toContain("create unique index if not exists recipes_external_id_key on public.recipes (external_id)");
    // knižnica pre klienta sa nezverejňuje: politika klienta z 0094 spája c.trainer_id = recipes.trainer_id (NULL sa nikdy nerovná)
    expect(readFileSync(path.join(REPO_ROOT, "supabase", "migrations", "0094_recipes.sql"), "utf8")).toContain("c.trainer_id = recipes.trainer_id");
  });

  test("stĺpce a druh AI záznamu pre import", () => {
    for (const col of ["name_cs", "description_cs", "instructions_cs", "tags_cs", "external_id", "source_url", "copied_from"]) {
      expect(migrationSql, col).toMatch(new RegExp(`add column if not exists ${col}\\b`));
    }
    expect(migrationSql).toContain("'recipe_import'");
    expect(migrationSql).toMatch(/migráciu 0094/i);
  });
});

test.describe("texty v jazyku používateľa", () => {
  const row: LibraryRecipeRow = {
    id: "00000000-0000-4000-8000-000000000001",
    external_id: "fitpilot:x",
    name: "Ovsená kaša",
    name_cs: "Ovesná kaše",
    description: "Sýta kaša.",
    description_cs: "Sytá kaše.",
    instructions: "Uvar.\nPodávaj.",
    instructions_cs: "Uvař.\nPodávej.",
    servings: 2,
    prep_minutes: 10,
    tags: ["rýchle", "vegetariánske"],
    tags_cs: ["rychlé", "vegetariánské"],
    meal_slots: ["ranajky"],
    ingredients: [],
  };

  test("CS používateľ vidí české texty, SK slovenské", () => {
    expect(libraryTexts(row, "cs")).toEqual({ name: "Ovesná kaše", description: "Sytá kaše.", steps: ["Uvař.", "Podávej."], tags: ["rychlé", "vegetariánské"] });
    expect(libraryTexts(row, "sk")).toEqual({ name: "Ovsená kaša", description: "Sýta kaša.", steps: ["Uvar.", "Podávaj."], tags: ["rýchle", "vegetariánske"] });
  });

  test("chýbajúci český text → slovenský (po poliach)", () => {
    const partial = { ...row, name_cs: null, description_cs: "  ", instructions_cs: null, tags_cs: null };
    expect(libraryTexts(partial, "cs")).toEqual({ name: "Ovsená kaša", description: "Sýta kaša.", steps: ["Uvar.", "Podávaj."], tags: ["rýchle", "vegetariánske"] });
    expect(localized("a", null, "cs")).toBe("a");
    expect(localized("a", "b", "sk")).toBe("a");
    expect(localized(null, null, "cs")).toBeNull();
  });

  test("kópia do receptov trénera: texty v jeho jazyku, copied_from = originál, bez external_id a viditeľnosti", () => {
    const sk = libraryCopyFields(row, "sk");
    expect(sk).toMatchObject({ name: "Ovsená kaša", instructions: "Uvar.\nPodávaj.", servings: 2, prep_minutes: 10, meal_slots: ["ranajky"], visible_to_clients: false, copied_from: row.id });
    const cs = libraryCopyFields(row, "cs");
    expect(cs).toMatchObject({ name: "Ovesná kaše", description: "Sytá kaše.", instructions: "Uvař.\nPodávej.", tags: ["rychlé", "vegetariánské"] });
    expect(Object.keys(cs)).not.toContain("external_id");
    expect(Object.keys(cs)).not.toContain("trainer_id");
  });
});

// ---------------------------------------------------------------- fotky knižnice (migrácia 0096)

test.describe("fotky knižnice (Unsplash, migrácia 0096)", () => {
  test("každý recept s fotkou: súbor v public/ existuje (≤ 200 kB, webp), údaje o autorovi sú úplné a smerujú na unsplash.com", () => {
    const withImage = RECIPES.filter((r) => r.image);
    expect(withImage.length).toBeGreaterThanOrEqual(50); // kvalita pred pokrytím, ale väčšina knižnice fotku má
    for (const r of withImage) {
      const im = r.image!;
      expect(im.file, `${r.id} file`).toBe(`recipes/library/${r.id}.webp`);
      const abs = path.join(REPO_ROOT, "public", ...im.file.split("/"));
      expect(existsSync(abs), `${r.id}: chýba ${im.file}`).toBe(true);
      const size = statSync(abs).size;
      expect(size, `${r.id} veľkosť`).toBeGreaterThan(1_000);
      expect(size, `${r.id} veľkosť`).toBeLessThanOrEqual(200 * 1024);
      const head = readFileSync(abs).subarray(0, 12);
      expect(head.subarray(0, 4).toString("ascii"), `${r.id} RIFF`).toBe("RIFF");
      expect(head.subarray(8, 12).toString("ascii"), `${r.id} WEBP`).toBe("WEBP");
      expect(im.unsplash_id, `${r.id} unsplash_id`).toMatch(/^[A-Za-z0-9_-]{6,20}$/);
      expect(im.author_name.trim().length, `${r.id} author_name`).toBeGreaterThan(0);
      expect(im.author_url, `${r.id} author_url`).toMatch(/^https:\/\/unsplash\.com\/@[\w.-]+\?utm_source=fitpilot&utm_medium=referral$/);
      expect(im.photo_url, `${r.id} photo_url`).toBe(`https://unsplash.com/photos/${im.unsplash_id}?utm_source=fitpilot&utm_medium=referral`);
    }
    // tá istá fotka sa nepoužíva pre dva recepty
    expect(new Set(withImage.map((r) => r.image!.unsplash_id)).size).toBe(withImage.length);
  });

  test("v public/recipes/library nie sú osirelé súbory (každý súbor patrí receptu s fotkou)", () => {
    const files = readdirSync(path.join(REPO_ROOT, "public", "recipes", "library")).sort();
    expect(files).toEqual(
      RECIPES.filter((r) => r.image)
        .map((r) => `${r.id}.webp`)
        .sort(),
    );
  });

  test("migrácia 0096 je aktuálna voči zdrojovým dátam (node scripts/build-recipe-library.mjs)", async () => {
    const builder = await nativeImport(scriptUrl("build-recipe-library.mjs"));
    const sql = readFileSync(path.join(REPO_ROOT, "supabase", "migrations", "0096_recipe_library_images.sql"), "utf8").split(String.fromCharCode(13, 10)).join("\n");
    const begin = sql.indexOf("-- >>> IMAGES (generované, neupravuj ručne) >>>");
    const end = sql.indexOf("-- <<< IMAGES <<<");
    expect(begin).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(begin);
    expect(sql.slice(begin, end).split("\n").slice(1).join("\n").trim()).toBe(builder.buildImagesSql().trim());
  });

  test("0096: idempotentná, upravuje len globálne riadky a nič nemaže", async () => {
    const builder = await nativeImport(scriptUrl("build-recipe-library.mjs"));
    const sql = readFileSync(path.join(REPO_ROOT, "supabase", "migrations", "0096_recipe_library_images.sql"), "utf8");
    const generated = builder.buildImagesSql() as string;
    expect(sql).toMatch(/add column if not exists image_credit jsonb/);
    expect(sql).toMatch(/recipes_image_path_static_check/);
    expect(sql).toContain("static:recipes/library/[a-z0-9-]{1,80}\\.webp$");
    const updates = generated.split("\n").filter((l) => l.startsWith("update "));
    expect(updates.length).toBe(RECIPES.filter((r) => r.image).length);
    for (const u of updates) {
      expect(u).toMatch(/^update public\.recipes set image_path = 'static:recipes\/library\/[a-z0-9-]+\.webp', image_credit = '\{.*\}'::jsonb where external_id = 'fitpilot:[a-z0-9-]+' and trainer_id is null;$/);
    }
    expect(sql).not.toMatch(/drop\s+(table|column)|delete\s+from|truncate/i);
    expect(sql).not.toMatch(/\b(insert\s+into|update|delete\s+from)\s+public\.foods\b/i);
  });

  test("generátor odmietne fotku s nesprávnym súborom / cudzím odkazom / bez autora", async () => {
    const builder = await nativeImport(scriptUrl("build-recipe-library.mjs"));
    const base = RECIPES.find((r) => r.image)!;
    expect(() => builder.validateImage(base)).not.toThrow();
    expect(() => builder.validateImage({ ...base, image: { ...base.image, file: "recipes/library/ina.webp" } })).toThrow(/image\.file/);
    expect(() => builder.validateImage({ ...base, image: { ...base.image, author_url: "https://evil.example/@x?utm_source=fitpilot&utm_medium=referral" } })).toThrow(/author_url/);
    expect(() => builder.validateImage({ ...base, image: { ...base.image, photo_url: "https://unsplash.com/photos/ineid?utm_source=fitpilot&utm_medium=referral" } })).toThrow(/photo_url/);
    expect(() => builder.validateImage({ ...base, image: { ...base.image, author_name: " " } })).toThrow(/author_name/);
  });
});

test.describe("statická cesta fotky receptu (lib/recipeImages)", () => {
  test("staticImageUrl: len presný tvar static:recipes/library/<slug>.webp → verejná cesta", () => {
    expect(staticImageUrl("static:recipes/library/ovsena-kasa-banan-arasidy.webp")).toBe("/recipes/library/ovsena-kasa-banan-arasidy.webp");
    for (const bad of [
      null,
      undefined,
      "",
      "recipes/library/x.webp",
      "static:",
      "static:recipes/library/.webp",
      "static:recipes/library/x.png",
      "static:recipes/library/X.webp", // veľké písmená
      "static:recipes/library/a_b.webp",
      "static:recipes/library/../../etc/passwd.webp",
      "static:recipes/library/a/b.webp",
      "static:/recipes/library/x.webp",
      "static:recipes/other/x.webp",
      "static:https://evil.example/x.webp",
      "static://evil.example/x.webp",
      "static:recipes/library/x.webp?x=1",
      "static:recipes/library/x.webp\n",
      " static:recipes/library/x.webp",
      `static:recipes/library/${"a".repeat(81)}.webp`,
      "00000000-0000-0000-0000-000000000000/00000000-0000-0000-0000-000000000000.webp", // súkromná fotka nie je statická
    ]) {
      expect(staticImageUrl(bad as string | null | undefined), String(bad)).toBeNull();
    }
  });

  test("isStaticImagePath rozpoznáva predponu aj pri neplatnej hodnote (taká sa nikdy nepodpisuje ani nemaže)", () => {
    expect(isStaticImagePath("static:recipes/library/x.webp")).toBe(true);
    expect(isStaticImagePath("static:../x")).toBe(true);
    expect(isStaticImagePath("a/b.webp")).toBe(false);
    expect(isStaticImagePath(null)).toBe(false);
    // stráž mazania: statická cesta nikdy nie je „vlastná fotka trénera“
    expect(isOwnRecipeImagePath("00000000-0000-0000-0000-000000000000", "static:recipes/library/x.webp")).toBe(false);
  });

  test("parseImageCredit: len autor + unsplash.com odkazy, inak null", () => {
    const ok = {
      author_name: "Jana Nováková",
      author_url: "https://unsplash.com/@jana?utm_source=fitpilot&utm_medium=referral",
      photo_url: "https://unsplash.com/photos/abc123XYZ_-?utm_source=fitpilot&utm_medium=referral",
    };
    expect(parseImageCredit(ok)).toEqual({ authorName: "Jana Nováková", authorUrl: ok.author_url, photoUrl: ok.photo_url });
    for (const bad of [
      null,
      undefined,
      "x",
      5,
      {},
      { ...ok, author_name: "" },
      { ...ok, author_url: "https://evil.example/@jana" },
      { ...ok, photo_url: "javascript:alert(1)" },
      { ...ok, photo_url: "http://unsplash.com/photos/x" },
      { ...ok, author_url: "https://unsplash.com.evil.example/@x" },
      { ...ok, author_url: 'https://unsplash.com/@x"onmouseover="y' },
    ]) {
      expect(parseImageCredit(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  test("kópia z knižnice preberie fotku a zdroj tak, ako sú; neplatná cesta sa nepreberie; pred 0096 sa image_credit neposiela", () => {
    const row: LibraryRecipeRow = {
      id: "11111111-1111-1111-1111-111111111111",
      external_id: "fitpilot:x",
      name: "X",
      name_cs: null,
      description: null,
      description_cs: null,
      instructions: "Uvar.",
      instructions_cs: null,
      servings: 1,
      prep_minutes: 5,
      tags: [],
      tags_cs: null,
      meal_slots: [],
      ingredients: [],
      image_path: "static:recipes/library/x.webp",
      image_credit: { author_name: "A", author_url: "https://unsplash.com/@a", photo_url: "https://unsplash.com/photos/q" },
    };
    expect(libraryCopyFields(row, "sk")).toMatchObject({ image_path: "static:recipes/library/x.webp", image_credit: row.image_credit });
    // image_credit chýba (stĺpec ešte neexistuje) → kľúč sa vôbec neposiela
    const noCredit: LibraryRecipeRow = { ...row };
    delete noCredit.image_credit;
    const noCol = libraryCopyFields(noCredit, "sk");
    expect(noCol).toMatchObject({ image_path: "static:recipes/library/x.webp" });
    expect(Object.keys(noCol)).not.toContain("image_credit");
    // neplatná / cudzia cesta sa nekopíruje
    for (const bad of ["static:../../x.webp", "https://evil.example/x.webp", "uuid/uuid.webp", null]) {
      const f = libraryCopyFields({ ...row, image_path: bad }, "sk");
      expect(Object.keys(f)).not.toContain("image_path");
      expect(Object.keys(f)).not.toContain("image_credit");
    }
  });
});
