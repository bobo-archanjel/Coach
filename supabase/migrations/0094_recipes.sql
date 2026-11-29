-- FitPilot — Recepty (fáza 1): knižnica receptov trénera + recept ako položka jedálnička. Idempotentné.
-- Spustiť v Supabase Dashboard → SQL Editor → New query → vložiť celý súbor → Run.
-- Predpokladá 0001 (profiles, clients), 0005 (meal_plans, meal_days), 0073/0074 (trainer_subscriptions,
-- billing_effective_tier, my_trainer_can_write).
-- Appka funguje aj PRED spustením: kým tabuľka `recipes` neexistuje, sekcia Recepty ukáže prázdny stav / hlášku
-- „ešte nie je pripravené“ a tlačidlá „Pridať recept“ v jedálničku nič neponúknu; nič iné sa nezmení.
--
-- Čo to je: tréner (tarifa Pro alebo Business) si vedie knižnicu receptov — názov, fotka, porcie, čas, jedlá dňa,
-- štítky, popis, postup a SUROVINY (rovnaký tvar ako položka jedálnička: potravina z knižnice + gramáž / jednotka).
-- Recept sa do jedálnička vkladá ako JEDNA položka (meal_days.meals[]): food_id = null, food_name = názov receptu,
-- grams = gramáž porcie × počet porcií, makrá na 100 g spočítané zo surovín + nové voliteľné polia
-- `recipe_id` a `recipe_servings`. Všetko (súčty dňa, PDF, AI, prstence, portál klienta) tak ďalej počíta z
-- kcal_100g × grams bez zmeny — makrá sú snapshot v jedálničku.
--
-- Rozhodnutia:
--  * postup (instructions) = TEXT, jeden krok na riadok (oddelené \n); aplikácia ho zobrazí ako číslovaný zoznam.
--  * suroviny (ingredients) = JSONB pole položiek { entry_id, food_id, food_name, grams, portion_unit?, portion_qty?,
--    portion_base?, kcal_100g, protein_100g, carbs_100g, fat_100g } (ako MealEntry bez meal_slot) — snapshot z `foods`
--    v čase uloženia (server ho berie z DB, nie z prehliadača).
--  * tarifa: zápis (insert/update) vyžaduje Pro alebo Business — zrkadlo PLANS[..].features.recipes v lib/billing/plans.ts
--    (pri zmene upraviť OBE miesta). Kontrola ide cez verejný wrapper my_trainer_has_recipes() (billing_effective_tier
--    je zámerne neprístupná pre authenticated, rovnako ako pri my_trainer_can_write()). Zmazanie recept povolí aj po
--    poklese tarify (tréner si vie knižnicu upratať), stačí my_trainer_can_write().
--  * čítanie klientom (rozhodnutie majiteľa): klient svojho AKTUÁLNEHO trénera (clients.ended_at is null) číta recept,
--    ak je `visible_to_clients` ALEBO ho má v zverejnenom jedálničku (meal_days.meals obsahuje { recipe_id: <id> }).
--    Obe podmienky sú priamo v politike (bez SECURITY DEFINER): vnorené dotazy bežia pod RLS klienta, ktorý svoje
--    zverejnené jedálničky a svoj riadok clients vidieť smie. Tarifa trénera sa pri čítaní NEKONTROLUJE — klient
--    o recept neprichádza, keď tréner tarifu stratí (položka jedálnička aj tak nesie snapshot makier).
--    Knižnica receptov pre klienta (prehliadanie) príde vo fáze 2; politika ju už dovoľuje.
--  * bucket `recipes` je SÚKROMNÝ (public = false): fotky sa čítajú len cez podpísané URL vytvorené na serveri
--    (service role) po tom, čo si server prečítal riadok receptu pod RLS používateľa. Žiadna politika na storage.objects
--    → priamy upload/čítanie z prehliadača je zamietnuté; zápis výhradne cez service role v server action
--    (veľkosť, magic bytes, sharp re-encode → image/webp ≤ 1 MB, cesta <trainer uuid>/<uuid>.webp).

-- ============================================================
--  1) tabuľka recipes
-- ============================================================
create table if not exists public.recipes (
  id uuid primary key default gen_random_uuid(),
  trainer_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text check (description is null or char_length(description) <= 2000),
  -- postup: jeden krok na riadok
  instructions text check (instructions is null or char_length(instructions) <= 10000),
  servings integer not null default 1 check (servings between 1 and 50),
  prep_minutes integer check (prep_minutes is null or prep_minutes between 1 and 1440),
  image_path text,
  tags text[] not null default '{}' check (coalesce(array_length(tags, 1), 0) <= 10),
  -- jedlá dňa (hodnoty MealSlot: ranajky, desiata, obed, olovrant, vecera, ine)
  meal_slots text[] not null default '{}'
    check (meal_slots <@ array['ranajky', 'desiata', 'obed', 'olovrant', 'vecera', 'ine']::text[]),
  ingredients jsonb not null default '[]'::jsonb
    check (jsonb_typeof(ingredients) = 'array' and jsonb_array_length(ingredients) <= 60),
  visible_to_clients boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists recipes_trainer_id_idx on public.recipes (trainer_id);
create index if not exists recipes_trainer_name_idx on public.recipes (trainer_id, lower(name));

alter table public.recipes enable row level security;

-- ============================================================
--  2) pomocná funkcia: má prihlásený tréner funkciu Recepty? (Pro / Business)
-- ============================================================
-- Vracia len boolean o VLASTNEJ tarife volajúceho — nedá sa cez ňu zisťovať tarifa cudzích trénerov.
create or replace function public.my_trainer_has_recipes()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and public.billing_effective_tier(auth.uid()) in ('pro', 'business');
$$;

revoke execute on function public.my_trainer_has_recipes() from public, anon;
grant execute on function public.my_trainer_has_recipes() to authenticated;

-- ============================================================
--  3) RLS politiky
-- ============================================================
revoke all on public.recipes from public, anon, authenticated;
grant select, insert, update, delete on public.recipes to authenticated;

-- tréner: čítanie vlastných receptov (aj po poklese tarify — knižnica ostáva viditeľná)
drop policy if exists "recipes_select_own_trainer" on public.recipes;
create policy "recipes_select_own_trainer"
  on public.recipes for select
  to authenticated
  using (auth.uid() = trainer_id);

-- tréner: zápis len do vlastných receptov, s aktívnym prístupom a tarifou Pro/Business
drop policy if exists "recipes_insert_own_trainer" on public.recipes;
create policy "recipes_insert_own_trainer"
  on public.recipes for insert
  to authenticated
  with check (auth.uid() = trainer_id and public.my_trainer_can_write() and public.my_trainer_has_recipes());

drop policy if exists "recipes_update_own_trainer" on public.recipes;
create policy "recipes_update_own_trainer"
  on public.recipes for update
  to authenticated
  using (auth.uid() = trainer_id)
  with check (auth.uid() = trainer_id and public.my_trainer_can_write() and public.my_trainer_has_recipes());

-- zmazanie: aj po poklese tarify (upratanie knižnice), no nie v read-only stave
drop policy if exists "recipes_delete_own_trainer" on public.recipes;
create policy "recipes_delete_own_trainer"
  on public.recipes for delete
  to authenticated
  using (auth.uid() = trainer_id and public.my_trainer_can_write());

-- klient: recepty svojho aktuálneho trénera, ktoré sú zdieľané (visible_to_clients) alebo sú v jeho zverejnenom jedálničku
drop policy if exists "recipes_select_my_client" on public.recipes;
create policy "recipes_select_my_client"
  on public.recipes for select
  to authenticated
  using (
    exists (
      select 1 from public.clients c
      where c.user_id = auth.uid()
        and c.trainer_id = recipes.trainer_id
        and c.ended_at is null
        and (
          recipes.visible_to_clients
          or exists (
            select 1
            from public.meal_plans mp
            join public.meal_days md on md.plan_id = mp.id
            where mp.client_id = c.id
              and mp.published
              and md.meals @> jsonb_build_array(jsonb_build_object('recipe_id', recipes.id::text))
          )
        )
    )
  );

-- ============================================================
--  4) storage bucket (súkromný, len image/webp ≤ 1 MB)
-- ============================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recipes', 'recipes', false, 1048576, array['image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = 1048576,
      allowed_mime_types = array['image/webp'];
-- Zámerne žiadne politiky na storage.objects: zápis aj čítanie ide cez service role na serveri (podpísané URL).
