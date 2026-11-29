// FitPilot — generátor SQL knižnice receptov: SEED pre migráciu 0095 (supabase/migrations/0095_recipe_library.sql)
// a fotky pre migráciu 0096 (supabase/migrations/0096_recipe_library_images.sql).
// Číta data/recipe-library/*.json, overí ich (potraviny musia existovať v scripts/staples-ciqual.json, makrá musia
// byť rozumné, fotka musí mať súbor v public/ a údaje o autorovi) a prepíše bloky medzi značkami v migráciách.
// NESIAHA do DB ani do siete — výsledné .sql spúšťa majiteľ ručne v Supabase SQL Editore.
//
// Použitie:
//   node scripts/build-recipe-library.mjs           # prepíše SEED (0095) a IMAGES (0096) v migráciách
//   node scripts/build-recipe-library.mjs --check   # nič nezapíše; zlyhá, ak niektorá migrácia nie je aktuálna
//
// SQL: jeden príkaz — CTE s hlavičkami receptov (hdr) a riadkami surovín (lines); suroviny sa priraďujú k
// foods podľa external_id (globálne riadky, trainer_id IS NULL) a snapshot názvu a makier na 100 g sa vloží do
// JSONB rovnako ako v aplikácii (entry_id, food_id, food_name, grams, portion_*, kcal_100g, …). Recept, ktorému
// v DB chýba čo i len jedna potravina, sa nevloží (join … where n = found) a zhrnie sa v NOTICE na konci.

import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { REPO_ROOT, loadRecipeLibrary, loadStaples, perServing, resolveIngredients } from "./recipe-library-core.mjs";

const MIGRATION = path.join(REPO_ROOT, "supabase", "migrations", "0095_recipe_library.sql");
const MIGRATION_IMAGES = path.join(REPO_ROOT, "supabase", "migrations", "0096_recipe_library_images.sql");
const BEGIN = "-- >>> SEED (generované, neupravuj ručne) >>>";
const END = "-- <<< SEED <<<";
const BEGIN_IMAGES = "-- >>> IMAGES (generované, neupravuj ručne) >>>";
const END_IMAGES = "-- <<< IMAGES <<<";
const MAX_IMAGE_BYTES = 200 * 1024;
const UNSPLASH_RE = /^https:\/\/unsplash\.com\/[A-Za-z0-9@._~\-/]+\?utm_source=fitpilot&utm_medium=referral$/;
const SLOTS = ["ranajky", "desiata", "obed", "olovrant", "vecera", "ine"];

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const arr = (a) => (a.length ? `array[${a.map(q).join(", ")}]::text[]` : "'{}'::text[]");

export function buildSeedSql() {
  const { tags, recipes } = loadRecipeLibrary();
  const staples = loadStaples();

  const ids = new Set();
  for (const r of recipes) {
    if (!/^[a-z0-9-]{3,60}$/.test(r.id)) throw new Error(`neplatné id receptu: ${r.id}`);
    if (ids.has(r.id)) throw new Error(`duplicitné id receptu: ${r.id}`);
    ids.add(r.id);
    if (!r.slots?.length || !r.slots.every((s) => SLOTS.includes(s))) throw new Error(`${r.id}: neplatné jedlo dňa`);
    if (!Number.isInteger(r.servings) || r.servings < 1 || r.servings > 50) throw new Error(`${r.id}: porcie`);
    if (!Number.isInteger(r.min) || r.min < 1 || r.min > 1440) throw new Error(`${r.id}: čas prípravy`);
    for (const t of r.tags) if (!tags[t]) throw new Error(`${r.id}: neznámy štítok ${t}`);
    for (const lang of ["sk", "cs"]) {
      const x = r[lang];
      if (!x?.name || !x.desc || !x.steps?.length) throw new Error(`${r.id}: chýba text ${lang}`);
    }
    resolveIngredients(r, staples); // vyhodí chybu pri neznámej potravine / neplatnom množstve
    const ps = perServing(r, staples);
    if (!(ps.kcal >= 80 && ps.kcal <= 900)) throw new Error(`${r.id}: nepravdepodobné kcal na porciu (${Math.round(ps.kcal)})`);
  }

  const hdr = recipes.map((r) => {
    const instr = (lang) => `array_to_string(${arr(r[lang].steps)}, chr(10))`;
    return `    (${[
      q(`fitpilot:${r.id}`),
      q(r.sk.name),
      q(r.cs.name),
      q(r.sk.desc),
      q(r.cs.desc),
      instr("sk"),
      instr("cs"),
      r.servings,
      r.min,
      arr(r.tags.map((t) => tags[t].sk)),
      arr(r.tags.map((t) => tags[t].cs)),
      arr(r.slots),
    ].join(", ")})`;
  });

  const lines = recipes.flatMap((r) =>
    resolveIngredients(r, staples).map((i, idx) => `    (${[q(`fitpilot:${r.id}`), idx + 1, q(i.ext), i.grams, i.pieces ?? "null"].join(", ")})`),
  );

  const keep = recipes.map((r) => q(`fitpilot:${r.id}`)).join(", ");

  return `with
  hdr (ext_id, name, name_cs, description, description_cs, instructions, instructions_cs, servings, prep_minutes, tags, tags_cs, meal_slots) as (
    values
${hdr.join(",\n")}
  ),
  lines (ext_id, ord, food_ext, grams, pieces) as (
    values
${lines.join(",\n")}
  ),
  resolved as (
    select
      l.ext_id,
      count(*) as n,
      count(f.id) as found,
      jsonb_agg(
        jsonb_build_object(
          'entry_id', 'l' || l.ord,
          'food_id', f.id::text,
          'food_name', f.name,
          'grams', l.grams,
          'kcal_100g', f.kcal_100g,
          'protein_100g', f.protein_100g,
          'carbs_100g', f.carbs_100g,
          'fat_100g', f.fat_100g
        )
        || case
             when l.pieces is not null
               then jsonb_build_object('portion_unit', 'piece', 'portion_qty', l.pieces, 'portion_base', 'g')
             else '{}'::jsonb
           end
        order by l.ord
      ) as ingredients
    from lines l
    left join public.foods f on f.external_id = l.food_ext and f.trainer_id is null
    group by l.ext_id
  )
insert into public.recipes (
  trainer_id, external_id, name, name_cs, description, description_cs, instructions, instructions_cs,
  servings, prep_minutes, tags, tags_cs, meal_slots, ingredients, visible_to_clients
)
select
  null, h.ext_id, h.name, h.name_cs, h.description, h.description_cs, h.instructions, h.instructions_cs,
  h.servings, h.prep_minutes, h.tags, h.tags_cs, h.meal_slots, r.ingredients, false
from hdr h
join resolved r on r.ext_id = h.ext_id
where r.n = r.found
on conflict (external_id) do update
  set name = excluded.name,
      name_cs = excluded.name_cs,
      description = excluded.description,
      description_cs = excluded.description_cs,
      instructions = excluded.instructions,
      instructions_cs = excluded.instructions_cs,
      servings = excluded.servings,
      prep_minutes = excluded.prep_minutes,
      tags = excluded.tags,
      tags_cs = excluded.tags_cs,
      meal_slots = excluded.meal_slots,
      ingredients = excluded.ingredients,
      updated_at = now()
  where recipes.trainer_id is null;

-- recepty, ktoré zo zdroja vypadli, sa zo SEEDu odstránia (kópie trénerov ostanú, copied_from sa vynuluje)
delete from public.recipes
where trainer_id is null and external_id like 'fitpilot:%' and external_id not in (${keep});

-- zhrnutie: koľko receptov knižnice je v DB a koľko sa preskočilo (chýbajúca potravina)
do $$
declare
  v_total integer := ${recipes.length};
  v_in_db integer;
begin
  select count(*) into v_in_db from public.recipes where trainer_id is null and external_id like 'fitpilot:%';
  if v_in_db < v_total then
    raise notice 'Knižnica FitPilot: v DB % z % receptov; % preskočených (v foods chýba aspoň jedna potravina — spusti scripts/import-staples.mjs --apply a túto migráciu znova).', v_in_db, v_total, v_total - v_in_db;
  else
    raise notice 'Knižnica FitPilot: v DB všetkých % receptov.', v_total;
  end if;
end $$;`;
}

/**
 * Overí údaje o fotke receptu (`image` v zdrojovom JSON): súbor public/recipes/library/<id>.webp existuje a je
 * rozumne veľký, autor a odkazy smerujú na unsplash.com (s utm parametrami). Vráti riadok { id, file, credit }.
 */
export function validateImage(r) {
  const im = r.image;
  const file = `recipes/library/${r.id}.webp`;
  if (!im || typeof im !== "object") throw new Error(`${r.id}: neplatný objekt image`);
  if (im.file !== file) throw new Error(`${r.id}: image.file musí byť ${file}`);
  const abs = path.join(REPO_ROOT, "public", ...file.split("/"));
  if (!existsSync(abs)) throw new Error(`${r.id}: chýba súbor public/${file}`);
  if (statSync(abs).size > MAX_IMAGE_BYTES) throw new Error(`${r.id}: fotka je väčšia ako ${MAX_IMAGE_BYTES / 1024} kB`);
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(String(im.unsplash_id ?? ""))) throw new Error(`${r.id}: neplatné unsplash_id`);
  if (typeof im.author_name !== "string" || !im.author_name.trim() || im.author_name.length > 120) throw new Error(`${r.id}: chýba author_name`);
  if (!UNSPLASH_RE.test(String(im.author_url ?? ""))) throw new Error(`${r.id}: author_url musí byť unsplash.com s utm_source=fitpilot`);
  if (!UNSPLASH_RE.test(String(im.photo_url ?? "")) || !String(im.photo_url).includes(`/photos/${im.unsplash_id}`)) throw new Error(`${r.id}: photo_url musí byť unsplash.com/photos/<id> s utm_source=fitpilot`);
  return {
    id: r.id,
    file,
    credit: { author_name: im.author_name.trim(), author_url: im.author_url, photo_url: im.photo_url, unsplash_id: im.unsplash_id },
  };
}

/** Generovaná časť migrácie 0096: pre každý recept s fotkou jeden `update` globálneho riadku (trainer_id is null). */
export function buildImagesSql() {
  const { recipes } = loadRecipeLibrary();
  const withImage = recipes.filter((r) => r.image).map(validateImage);
  const stmts = withImage.map(
    (x) =>
      `update public.recipes set image_path = ${q(`static:${x.file}`)}, image_credit = ${q(JSON.stringify(x.credit))}::jsonb where external_id = ${q(`fitpilot:${x.id}`)} and trainer_id is null;`,
  );
  return `-- fotky ${withImage.length} z ${recipes.length} receptov (zvyšné ostávajú bez fotky); súbory: public/recipes/library/<id>.webp
${stmts.join("\n")}`;
}

function sync(file, begin, end, body, label, check) {
  const raw = readFileSync(file, "utf8");
  const crlf = raw.includes(String.fromCharCode(13, 10)); // zachová pôvodné zakončenia riadkov súboru
  const src = raw.split(String.fromCharCode(13, 10)).join(String.fromCharCode(10));
  const a = src.indexOf(begin);
  const b = src.indexOf(end);
  if (a === -1 || b === -1 || b < a) throw new Error(`V migrácii ${label} chýbajú značky.`);
  const next = `${src.slice(0, a + begin.length)}\n${body}\n${src.slice(b)}`;
  if (check) {
    if (next !== src) {
      console.error(`Migrácia ${label} nie je aktuálna — spusti: node scripts/build-recipe-library.mjs`);
      return false;
    }
    console.log(`Migrácia ${label} je aktuálna.`);
    return true;
  }
  writeFileSync(file, crlf ? next.split(String.fromCharCode(10)).join(String.fromCharCode(13, 10)) : next);
  console.log(`Zapísané: ${path.relative(REPO_ROOT, file)}`);
  return true;
}

function main() {
  const check = process.argv.includes("--check");
  const ok1 = sync(MIGRATION, BEGIN, END, buildSeedSql(), "0095", check);
  const ok2 = sync(MIGRATION_IMAGES, BEGIN_IMAGES, END_IMAGES, buildImagesSql(), "0096", check);
  if (!ok1 || !ok2) process.exit(1);
}

import { fileURLToPath } from "node:url";
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
