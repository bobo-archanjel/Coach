-- FitPilot — 0092: komentáre trénera k dokončenému tréningu klienta (feature/fixy-merania-nastavenia).
-- Spustiť v Supabase Dashboard → SQL Editor → New query → vložiť celý súbor → Run.
-- Predpokladá 0001 (clients, profiles), 0003 (workout_logs), 0036 (hardening), 0048/0049/0061 (zámok
-- dokončeného tréningu), 0073 (billing_write_guard — voliteľné). Idempotentné, bezpečné spustiť opakovane.
--
-- Čo: tréner môže kedykoľvek neskôr pridať komentár k DOKONČENÉMU tréningu klienta — k celému tréningu
-- alebo k jednému cviku. Komentár vidí klient (nie je to súkromná poznámka trénera).
--
-- Prečo samostatná tabuľka: zámok dokončeného tréningu (trigger workout_log_guard_completed, 0048/0049/0061)
-- porovnáva celé riadky workout_logs, takže akýkoľvek nový stĺpec tam by tréner nemohol zapísať. Komentáre
-- hodnoty klienta (série, váhy, RPE, poznámka) nijako nemenia — zámok ostáva presne taký, aký bol.
--
-- Bez migrácie appka funguje ďalej: dopyty na komentáre pri chýbajúcej tabuľke (42P01 / PGRST205) vrátia
-- „žiadne komentáre“ a komentárové UI sa skryje.
--
-- Mazanie dát: komentár zmizne s tréningom (workout_logs), klientom (0018 purge_deleted_clients maže riadok
-- clients → kaskáda) aj trénerom (0062 purge_trainer maže auth.users → profiles → kaskáda cez trainer_id).
-- Funkcie z 0018/0062 sa preto NEMENIA. Tabuľka nie je v zozname 0073 zámerne: tréner v režime „len na čítanie“
-- (skončené predplatné) ju stráži vlastný trigger nižšie (krok 5), nie úprava tohto zoznamu.

-- ============================================================
--  1) Tabuľka
-- ============================================================
create table if not exists public.workout_log_comments (
  id uuid primary key default gen_random_uuid(),
  workout_log_id uuid not null references public.workout_logs (id) on delete cascade,
  trainer_id uuid not null references public.profiles (id) on delete cascade,
  client_id uuid not null references public.clients (id) on delete cascade,
  -- NULL = komentár k celému tréningu, inak kľúč cviku (CompareExercise.key: entryId alebo p<i>/x<i>)
  exercise_key text,
  body text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- kedy si klient komentár zobrazil (upozornenie v zvončeku); NULL = ešte nevidel / upravený
  seen_at timestamptz,
  constraint workout_log_comments_key_len check (exercise_key is null or char_length(exercise_key) between 1 and 80),
  constraint workout_log_comments_body_len check (
    char_length(btrim(body)) > 0
    and char_length(body) <= case when exercise_key is null then 1000 else 300 end
  )
);

-- jeden komentár na celý tréning a jeden na každý cvik
create unique index if not exists workout_log_comments_unique_idx
  on public.workout_log_comments (workout_log_id, coalesce(exercise_key, ''));
-- zoznam komentárov klienta (portál, zvonček) a FK stĺpce (kaskádové mazanie bez sekvenčného skenu, ako 0085)
create index if not exists workout_log_comments_client_idx
  on public.workout_log_comments (client_id, created_at desc);
create index if not exists workout_log_comments_trainer_idx
  on public.workout_log_comments (trainer_id);

-- ============================================================
--  2) Práva a RLS (vzor 0036: anon nič, authenticated len to, čo treba)
-- ============================================================
alter table public.workout_log_comments enable row level security;

revoke all on public.workout_log_comments from anon, authenticated;
grant select on public.workout_log_comments to authenticated;
-- stĺpcové práva: tréner zapíše len obsah; seen_at nastavuje len RPC nižšie, kľúče sa po vložení nemenia
grant insert (workout_log_id, trainer_id, client_id, exercise_key, body) on public.workout_log_comments to authenticated;
grant update (body) on public.workout_log_comments to authenticated;
grant delete on public.workout_log_comments to authenticated;

drop policy if exists "workout_log_comments_select_trainer" on public.workout_log_comments;
drop policy if exists "workout_log_comments_select_client" on public.workout_log_comments;
drop policy if exists "workout_log_comments_insert_trainer" on public.workout_log_comments;
drop policy if exists "workout_log_comments_update_trainer" on public.workout_log_comments;
drop policy if exists "workout_log_comments_delete_trainer" on public.workout_log_comments;

create policy "workout_log_comments_select_trainer" on public.workout_log_comments for select
  using (trainer_id = auth.uid());

create policy "workout_log_comments_select_client" on public.workout_log_comments for select
  using (exists (select 1 from public.clients c where c.id = workout_log_comments.client_id and c.user_id = auth.uid()));

-- vložiť smie len tréner, ktorému klient patrí; záznam musí patriť tomu klientovi a byť dokončený
create policy "workout_log_comments_insert_trainer" on public.workout_log_comments for insert
  with check (
    trainer_id = auth.uid()
    and exists (
      select 1
      from public.clients c
      join public.workout_logs l on l.client_id = c.id
      where c.id = workout_log_comments.client_id
        and c.trainer_id = auth.uid()
        and l.id = workout_log_comments.workout_log_id
        and l.status = 'completed'
    )
  );

-- upraviť / zmazať: len aktuálny tréner klienta (po odpojení klienta už nie)
create policy "workout_log_comments_update_trainer" on public.workout_log_comments for update
  using (
    trainer_id = auth.uid()
    and exists (select 1 from public.clients c where c.id = workout_log_comments.client_id and c.trainer_id = auth.uid())
  )
  with check (trainer_id = auth.uid());

create policy "workout_log_comments_delete_trainer" on public.workout_log_comments for delete
  using (
    trainer_id = auth.uid()
    and exists (select 1 from public.clients c where c.id = workout_log_comments.client_id and c.trainer_id = auth.uid())
  );

-- ============================================================
--  3) Trigger: updated_at a „nové pre klienta“ po úprave textu
-- ============================================================
create or replace function public.workout_log_comments_touch()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and new.body is distinct from old.body then
    new.updated_at := now();
    new.seen_at := null; -- upravený komentár sa klientovi ukáže v zvončeku znova
  end if;
  return new;
end;
$$;

revoke execute on function public.workout_log_comments_touch() from public, anon, authenticated;

drop trigger if exists workout_log_comments_touch on public.workout_log_comments;
create trigger workout_log_comments_touch
  before update on public.workout_log_comments
  for each row execute function public.workout_log_comments_touch();

-- ============================================================
--  4) Klient: „videl som“ — RPC namiesto UPDATE práva (klient nesmie meniť nič iné)
-- ============================================================
create or replace function public.mark_workout_comments_seen(p_log_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.workout_log_comments w
  set seen_at = now()
  where w.workout_log_id = p_log_id
    and w.seen_at is null
    and exists (select 1 from public.clients c where c.id = w.client_id and c.user_id = auth.uid());
$$;

revoke execute on function public.mark_workout_comments_seen(uuid) from public, anon;
grant execute on function public.mark_workout_comments_seen(uuid) to authenticated;

-- ============================================================
--  5) Predplatné (0073): tréner bez aktívnej tarify je len na čítanie — rovnako ako ostatné trénerove dáta
-- ============================================================
do $$
begin
  if to_regprocedure('public.billing_write_guard()') is not null then
    drop trigger if exists billing_write_guard on public.workout_log_comments;
    create trigger billing_write_guard before insert or update or delete on public.workout_log_comments
      for each row execute function public.billing_write_guard();
  end if;
end $$;
