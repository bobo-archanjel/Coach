-- FitPilot — 0103: opravy z QA klientov (feature/klienti-qa-opravy).
-- Spustiť v Supabase Dashboard → SQL Editor → New query → vložiť celý súbor → Run.
-- Predpokladá 0008/0069 (messages), 0023/0024/0042/0043 (body_metrics), 0036 (clients granty),
-- 0064 (request_client_deletion), 0100 (leave_trainer). Idempotentné, bezpečné spustiť opakovane.
-- Appka funguje aj pred spustením (len bez týchto poistiek).
--
-- Čo robí:
--  a) body_metrics: klient smie zmazať vlastné meranie (DELETE politika).
--  b) body_metrics: CHECK rozsahy (rovnaké ako server: váha 20–400, pás/hrudník/boky 20–250,
--     rameno 5–100, stehno 5–150, dátum najviac zajtra, poznámka <= 500). NOT VALID, potom sa
--     pokúsi VALIDATE (existujúce dáta boli pri kontrole v poriadku).
--  c) clients: CHECK full_name 1–120 znakov (po orezaní), goal null alebo <= 300.
--  d) clients: trigger — tréner nesmie meniť full_name ani goal klienta, ktorý má vlastný účet
--     (ten si ich spravuje sám). Služby/cron (auth.uid() null) a samotný klient nie sú dotknutí.
--  e) messages: klient bez trénera už nevloží správu (nikto by ju nevidel).
--  f) trainer_notifications: upozornenia trénerovi (klient odišiel / požiadal o zmazanie).
--     leave_trainer() a request_client_deletion() ich zapisujú.
--     Pozn.: nová FK na clients (client_id) — PostgREST embed z clients na trainer_notifications
--     by bol nejednoznačný, no nikto ho nepoužíva (tabuľka sa číta samostatne).

-- ============================================================
--  a) body_metrics — klient maže vlastné meranie
-- ============================================================
drop policy if exists "body_metrics_delete_own_client" on public.body_metrics;
create policy "body_metrics_delete_own_client"
  on public.body_metrics for delete
  using (
    exists (select 1 from public.clients c where c.id = body_metrics.client_id and c.user_id = auth.uid())
  );

-- ============================================================
--  b) body_metrics — CHECK rozsahy
-- ============================================================
alter table public.body_metrics drop constraint if exists body_metrics_ranges_chk;
alter table public.body_metrics add constraint body_metrics_ranges_chk check (
  (weight_kg is null or weight_kg between 20 and 400)
  and (waist_cm is null or waist_cm between 20 and 250)
  and (chest_cm is null or chest_cm between 20 and 250)
  and (hips_cm is null or hips_cm between 20 and 250)
  and (arm_cm is null or arm_cm between 5 and 100)
  and (thigh_cm is null or thigh_cm between 5 and 150)
  and (note is null or char_length(note) <= 500)
) not valid;

alter table public.body_metrics drop constraint if exists body_metrics_date_chk;
alter table public.body_metrics add constraint body_metrics_date_chk
  check (measured_on <= current_date + 1) not valid;

do $$
begin
  alter table public.body_metrics validate constraint body_metrics_ranges_chk;
  alter table public.body_metrics validate constraint body_metrics_date_chk;
exception when others then
  raise notice 'body_metrics: staré riadky porušujú rozsah, CHECK ostáva NOT VALID (platí len pre nové zápisy)';
end $$;

-- ============================================================
--  c) clients — CHECK full_name / goal
-- ============================================================
alter table public.clients drop constraint if exists clients_full_name_len_chk;
alter table public.clients add constraint clients_full_name_len_chk
  check (char_length(btrim(full_name)) between 1 and 120) not valid;

alter table public.clients drop constraint if exists clients_goal_len_chk;
alter table public.clients add constraint clients_goal_len_chk
  check (goal is null or char_length(goal) <= 300) not valid;

do $$
begin
  alter table public.clients validate constraint clients_full_name_len_chk;
  alter table public.clients validate constraint clients_goal_len_chk;
exception when others then
  raise notice 'clients: staré riadky porušujú dĺžku, CHECK ostáva NOT VALID (platí len pre nové zápisy)';
end $$;

-- ============================================================
--  d) clients — tréner nemení meno/cieľ klienta s účtom
-- ============================================================
create or replace function public.clients_protect_account_fields()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.uid() is not null
     and old.user_id is not null
     and auth.uid() = old.trainer_id
     and auth.uid() is distinct from old.user_id
     and (new.full_name is distinct from old.full_name or new.goal is distinct from old.goal) then
    raise exception 'client_has_account';
  end if;
  return new;
end;
$$;

drop trigger if exists clients_protect_account_fields_trg on public.clients;
create trigger clients_protect_account_fields_trg
  before update on public.clients
  for each row execute function public.clients_protect_account_fields();

-- ============================================================
--  e) messages — klient bez trénera nepíše
-- ============================================================
-- Definícia z 0008 (jediná INSERT politika) + podmienka c.trainer_id is not null pre klienta.
drop policy if exists "messages_insert" on public.messages;
create policy "messages_insert"
  on public.messages for insert
  with check (
    sender_id = auth.uid()
    and (
      (
        sender = 'client'
        and exists (
          select 1 from public.clients c
          where c.id = messages.client_id and c.user_id = auth.uid() and c.trainer_id is not null
        )
      )
      or (
        sender = 'trainer'
        and exists (select 1 from public.clients c where c.id = messages.client_id and c.trainer_id = auth.uid())
      )
    )
  );

-- ============================================================
--  f) trainer_notifications
-- ============================================================
create table if not exists public.trainer_notifications (
  id uuid primary key default gen_random_uuid(),
  trainer_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('client_left', 'client_deletion_requested')),
  client_id uuid references public.clients (id) on delete set null,
  client_name text not null,
  created_at timestamptz not null default now()
);

create index if not exists trainer_notifications_trainer_idx
  on public.trainer_notifications (trainer_id, created_at desc);

alter table public.trainer_notifications enable row level security;

drop policy if exists "trainer_notifications_select_own" on public.trainer_notifications;
create policy "trainer_notifications_select_own" on public.trainer_notifications for select
  using (trainer_id = auth.uid());
-- žiadna INSERT/UPDATE/DELETE politika: zapisujú len security definer funkcie

-- leave_trainer: definícia z 0100 + upozornenie trénerovi
create or replace function public.leave_trainer()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_client public.clients%rowtype;
  v_trainer uuid;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;

  select * into v_client from public.clients where user_id = v_uid order by created_at asc limit 1;
  if not found then raise exception 'no_client'; end if;
  if v_client.trainer_id is null then return; end if;
  v_trainer := v_client.trainer_id;

  insert into public.trainer_notifications (trainer_id, kind, client_id, client_name)
  values (v_trainer, 'client_left', v_client.id, v_client.full_name);

  update public.workout_plans set trainer_id = null
    where client_id = v_client.id and trainer_id = v_trainer and published and edit_of is null;
  update public.meal_plans set trainer_id = null
    where client_id = v_client.id and trainer_id = v_trainer and published;
  update public.body_metrics set trainer_id = null
    where client_id = v_client.id and trainer_id = v_trainer;

  delete from public.workout_plans where client_id = v_client.id and trainer_id = v_trainer;
  delete from public.meal_plans where client_id = v_client.id and trainer_id = v_trainer;

  delete from public.coach_notes where client_id = v_client.id and trainer_id = v_trainer;
  delete from public.trainer_private_notes where client_id = v_client.id and trainer_id = v_trainer;
  delete from public.appointments where client_id = v_client.id and trainer_id = v_trainer;
  delete from public.plan_recipients where client_id = v_client.id and trainer_id = v_trainer;
  delete from public.client_health_snapshots where client_id = v_client.id and trainer_id = v_trainer;

  update public.clients
    set trainer_id = null, ended_at = null, invite_code = public.gen_client_code()
    where id = v_client.id;

  update public.nutrition_profiles set trainer_id = null where client_id = v_client.id;
end;
$$;

revoke execute on function public.leave_trainer() from public, anon;
grant execute on function public.leave_trainer() to authenticated;

-- request_client_deletion: definícia z 0064 + upozornenie trénerovi pri žiadosti KLIENTA
create or replace function public.request_client_deletion(p_client_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_trainer uuid;
  v_name text;
begin
  select case
    when exists (select 1 from public.clients where id = p_client_id and trainer_id = auth.uid()) then 'trainer'
    when exists (select 1 from public.clients where id = p_client_id and user_id = auth.uid()) then 'client'
    else null
  end into v_role;

  if v_role is null then
    raise exception 'Nemáš prístup k tomuto klientovi.';
  end if;

  if v_role = 'trainer' and exists (select 1 from public.clients where id = p_client_id and user_id is not null) then
    raise exception 'client_has_account';
  end if;

  update public.clients
    set deletion_requested_at = now(), deletion_requested_by = v_role
    where id = p_client_id
      and deletion_requested_at is null
  returning trainer_id, full_name into v_trainer, v_name;

  if found then
    insert into public.messages (client_id, sender, sender_id, body)
    values (
      p_client_id,
      'system',
      null,
      case v_role
        when 'trainer' then 'Tréner ťa odstránil z portfólia. Tvoje tréningy, výživa, denník aj správy sa natrvalo vymažú o 30 dní, pokiaľ zmazanie nezruší.'
        else 'Požiadal/a si o zmazanie svojich dát. Vymažú sa o 30 dní, pokiaľ zmazanie nezrušíš v Profile.'
      end
    );

    if v_role = 'client' and v_trainer is not null then
      insert into public.trainer_notifications (trainer_id, kind, client_id, client_name)
      values (v_trainer, 'client_deletion_requested', p_client_id, v_name);
    end if;
  end if;
end;
$$;

revoke execute on function public.request_client_deletion(uuid) from public, anon;
grant execute on function public.request_client_deletion(uuid) to authenticated;
