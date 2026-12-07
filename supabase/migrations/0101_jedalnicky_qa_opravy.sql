-- FitPilot — 0101: opravy z QA jedálničkov (feature/jedalnicky-qa-opravy).
-- Spustiť v Supabase Dashboard → SQL Editor → New query → vložiť celý súbor → Run.
-- Predpokladá 0004 (nutrition_profiles), 0007 (food_logs), 0036 (RLS nutrition_profiles, stĺpcové granty),
-- 0044 (meal_plans.published), 0047 (clients.paired_at), 0089 (osirelé makrá po odpojení).
-- Idempotentné, bezpečné spustiť opakovane. Appka funguje aj pred spustením (len bez týchto opráv).
--
-- Čo robí:
--  a) nutrition_profiles: po odpojení klienta (remove_client_from_portfolio / leave_trainer / purge_trainer)
--     je v riadku trainer_id = null (0089) a politiky z 0036 (auth.uid() = trainer_id) ho nikomu
--     nedovolili čítať ani meniť → po opätovnom pridaní klienta nešlo makro cieľ uložiť (42501) a formulár
--     trénera bol prázdny. Teraz: AKTUÁLNY tréner klienta smie riadok čítať a meniť, ak má trainer_id
--     null alebo jeho vlastné; WITH CHECK vyžaduje trainer_id = auth.uid() (uloženie riadok „prevezme“).
--     Čítanie klienta (0004 nutrition_profiles_select_own_client) ostáva nedotknuté.
--  b) food_logs: tréner vidí denník jedla klienta len od začiatku aktuálnej spolupráce
--     (clients.paired_at, 0047) — jedlá z čias pred (opätovným) pridaním ho nevidia. paired_at null = bez
--     obmedzenia. Klientov prístup sa nemení.
--  c) meal_plans.published_at: čas zverejnenia (trigger; zverejnenie → now(), skrytie → null),
--     spätne vyplnené z created_at. Pre notifikácie.
--  d) meal_plans.content_updated_at: čas poslednej úpravy obsahu už zverejneného jedálnička
--     (nastavuje appka). Len stĺpec; meal_plans nemá stĺpcové granty, takže nič ďalšie netreba.

-- ============================================================
--  a) nutrition_profiles — aktuálny tréner vs. osirelý riadok
-- ============================================================
-- Definície z 0036 (najnovšie) — upravené SELECT a UPDATE (+ DELETE kvôli konzistencii).
drop policy if exists "nutrition_profiles_select_own_trainer" on public.nutrition_profiles;
create policy "nutrition_profiles_select_own_trainer" on public.nutrition_profiles for select
  using (
    (trainer_id is null or trainer_id = auth.uid())
    and exists (select 1 from public.clients c where c.id = nutrition_profiles.client_id and c.trainer_id = auth.uid())
  );

drop policy if exists "nutrition_profiles_update_own_trainer" on public.nutrition_profiles;
create policy "nutrition_profiles_update_own_trainer" on public.nutrition_profiles for update
  using (
    (trainer_id is null or trainer_id = auth.uid())
    and exists (select 1 from public.clients c where c.id = nutrition_profiles.client_id and c.trainer_id = auth.uid())
  )
  with check (
    trainer_id = auth.uid()
    and exists (select 1 from public.clients c where c.id = nutrition_profiles.client_id and c.trainer_id = auth.uid())
  );

drop policy if exists "nutrition_profiles_delete_own_trainer" on public.nutrition_profiles;
create policy "nutrition_profiles_delete_own_trainer" on public.nutrition_profiles for delete
  using (
    (trainer_id is null or trainer_id = auth.uid())
    and exists (select 1 from public.clients c where c.id = nutrition_profiles.client_id and c.trainer_id = auth.uid())
  );
-- INSERT (0036) ostáva: auth.uid() = trainer_id a klient je trénerov.

-- ============================================================
--  b) food_logs — tréner len od začiatku spolupráce
-- ============================================================
-- Definícia z 0007 (jediná) + obmedzenie na eaten_on >= deň spárovania (časová zóna appky).
drop policy if exists "food_logs_select_own_trainer" on public.food_logs;
create policy "food_logs_select_own_trainer"
  on public.food_logs for select
  using (exists (
    select 1 from public.clients c
    where c.id = food_logs.client_id
      and c.trainer_id = auth.uid()
      and (c.paired_at is null or food_logs.eaten_on >= (c.paired_at at time zone 'Europe/Bratislava')::date)
  ));

-- ============================================================
--  c) meal_plans.published_at
-- ============================================================
alter table public.meal_plans add column if not exists published_at timestamptz;

create or replace function public.meal_plans_set_published_at()
returns trigger
language plpgsql
as $$
begin
  if new.published is true then
    if tg_op = 'INSERT' or old.published is distinct from true then
      new.published_at := now();
    end if;
  else
    new.published_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists meal_plans_set_published_at on public.meal_plans;
create trigger meal_plans_set_published_at
  before insert or update on public.meal_plans
  for each row execute function public.meal_plans_set_published_at();

-- spätné vyplnenie: už zverejnené jedálničky
update public.meal_plans set published_at = created_at where published is true and published_at is null;

-- ============================================================
--  d) meal_plans.content_updated_at
-- ============================================================
alter table public.meal_plans add column if not exists content_updated_at timestamptz;
