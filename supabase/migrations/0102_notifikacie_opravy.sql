-- FitPilot — 0102: opravy upozornení a komunikácie z QA (feature/Fix).
-- Spustiť v Supabase Dashboard → SQL Editor → New query → vložiť celý súbor → Run.
-- Predpokladá 0036 (insert_ai_escalation_message), 0046/0069 (messages.audience, trainer_id), 0071 (edit_of),
-- 0078 (high_fives), 0092 (workout_log_comments), 0101 (meal_plans.published_at). Idempotentné.
-- Appka funguje aj pred spustením (len bez týchto opráv).
--
-- Čo robí:
--  a) workout_plans.published_at: čas zverejnenia (trigger ako pri jedálničkoch v 0101) — koncept zverejnený
--     po viac než 14 dňoch klienta doteraz neupozornil, lebo zvonček rátal s created_at.
--  b) workout_plans.content_updated_at: čas uloženia úprav zverejneného plánu (nastavuje appka).
--  c) notify_appointment_change(): tréner presunul / zrušil termín → systémová správa klientovi do chatu
--     (a tým aj do zvončeka). Text skladá DB, nie volajúci.
--  d) insert_ai_escalation_message(): limit 10 za hodinu ráta len upozornenia AI pre trénera. Doteraz rátal
--     všetky systémové správy — presun viacerých termínov by vedel zablokovať upozornenie na krízu.
--  e) client_attention_signal: jeden riadok na klienta s časom poslednej zmeny. Zvonček klienta ho počúva cez
--     Realtime a hneď si načíta upozornenia. Neobsahuje žiadny obsah; jedna malá tabuľka namiesto šiestich.

-- ============================================================
--  a) + b) workout_plans: čas zverejnenia a poslednej úpravy
-- ============================================================
alter table public.workout_plans add column if not exists published_at timestamptz;
alter table public.workout_plans add column if not exists content_updated_at timestamptz;

create or replace function public.workout_plans_set_published_at()
returns trigger
language plpgsql
set search_path = public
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

drop trigger if exists workout_plans_set_published_at on public.workout_plans;
create trigger workout_plans_set_published_at
  before insert or update on public.workout_plans
  for each row execute function public.workout_plans_set_published_at();

update public.workout_plans set published_at = created_at where published is true and published_at is null;

-- ============================================================
--  c) presunutý / zrušený termín → správa klientovi
-- ============================================================
-- Volá appka po úspešnom zápise (nie trigger: termíny sa mažú aj kaskádou pri odpojení / zmazaní klienta).
-- Texty musia sedieť s messages/sk/system.json (appointmentMoved, appointmentCancelled) — preklad pri čítaní.
create or replace function public.notify_appointment_change(
  p_client_id uuid, p_kind text, p_title text, p_starts_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_title text := left(btrim(regexp_replace(coalesce(p_title, ''), '\s+', ' ', 'g')), 200);
  v_when text := to_char(p_starts_at at time zone 'Europe/Bratislava', 'FMDD. FMMM. YYYY, HH24:MI');
begin
  if not exists (select 1 from public.clients where id = p_client_id and trainer_id = auth.uid()) then
    raise exception 'notify_appointment_change: not your client';
  end if;
  if p_kind not in ('moved', 'cancelled') or p_starts_at is null then
    raise exception 'notify_appointment_change: invalid arguments';
  end if;
  if v_title = '' then
    v_title := 'Termín';
  end if;

  insert into public.messages (client_id, sender, sender_id, audience, body)
  values (
    p_client_id, 'system', null, 'client',
    case p_kind
      when 'moved' then 'Tréner presunul termín „' || v_title || '“ na ' || v_when || '.'
      else 'Tréner zrušil termín „' || v_title || '“ (' || v_when || ').'
    end
  );
end;
$$;

revoke execute on function public.notify_appointment_change(uuid, text, text, timestamptz) from public, anon;
grant execute on function public.notify_appointment_change(uuid, text, text, timestamptz) to authenticated;

-- ============================================================
--  d) insert_ai_escalation_message — limit len na AI upozornenia
-- ============================================================
-- Definícia z 0036; zmena len v počítaní v_recent (audience = 'trainer').
create or replace function public.insert_ai_escalation_message(p_client_id uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_recent int;
begin
  if not exists (select 1 from public.clients where id = p_client_id and user_id = auth.uid()) then
    raise exception 'insert_ai_escalation_message: caller is not the owning client';
  end if;

  if p_body is null or char_length(p_body) > 700
     or not (p_body ~ '^\S{1,4} AI asistent upozorňuje: ' or p_body ~ '^\S{1,4} AI Kouč: ') then
    raise exception 'insert_ai_escalation_message: invalid body';
  end if;

  select count(*) into v_recent from public.messages
    where client_id = p_client_id and sender = 'system' and audience = 'trainer'
      and created_at > now() - interval '1 hour';
  if v_recent >= 10 then
    raise exception 'insert_ai_escalation_message: rate limited';
  end if;

  insert into public.messages (client_id, sender, sender_id, body)
  values (p_client_id, 'system', null, p_body);
end;
$$;

revoke execute on function public.insert_ai_escalation_message(uuid, text) from public, anon;
grant execute on function public.insert_ai_escalation_message(uuid, text) to authenticated;

-- ============================================================
--  e) signál pre zvonček klienta
-- ============================================================
create table if not exists public.client_attention_signal (
  client_id uuid primary key references public.clients (id) on delete cascade,
  changed_at timestamptz not null default now()
);
alter table public.client_attention_signal enable row level security;
revoke all on public.client_attention_signal from anon, authenticated;
grant select on public.client_attention_signal to authenticated;

drop policy if exists "client_attention_signal_select_own" on public.client_attention_signal;
create policy "client_attention_signal_select_own" on public.client_attention_signal for select
  using (exists (
    select 1 from public.clients c
    where c.id = client_attention_signal.client_id and c.user_id = (select auth.uid())
  ));
-- zapisuje len trigger nižšie (security definer), žiadna INSERT/UPDATE politika

create or replace function public.touch_client_attention()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.client_id is not null then
    insert into public.client_attention_signal (client_id, changed_at) values (new.client_id, now())
    on conflict (client_id) do update set changed_at = excluded.changed_at;
  end if;
  return null;
exception when others then
  return null; -- signál nikdy nesmie zhodiť samotný zápis (plán, termín, komentár…)
end;
$$;
revoke execute on function public.touch_client_attention() from public, anon, authenticated;

-- Len zmeny, ktoré sa klientovi naozaj ukážu vo zvončeku (koncepty a „videné“ signál neposielajú).
drop trigger if exists attention_plan_ins on public.workout_plans;
create trigger attention_plan_ins after insert on public.workout_plans
  for each row when (new.published) execute function public.touch_client_attention();
drop trigger if exists attention_plan_upd on public.workout_plans;
create trigger attention_plan_upd after update on public.workout_plans
  for each row when (new.published and (
    new.published_at is distinct from old.published_at or new.content_updated_at is distinct from old.content_updated_at
  )) execute function public.touch_client_attention();

drop trigger if exists attention_meal_ins on public.meal_plans;
create trigger attention_meal_ins after insert on public.meal_plans
  for each row when (new.published) execute function public.touch_client_attention();
drop trigger if exists attention_meal_upd on public.meal_plans;
create trigger attention_meal_upd after update on public.meal_plans
  for each row when (new.published and (
    new.published_at is distinct from old.published_at or new.content_updated_at is distinct from old.content_updated_at
  )) execute function public.touch_client_attention();

drop trigger if exists attention_appointment on public.appointments;
create trigger attention_appointment after insert or update on public.appointments
  for each row execute function public.touch_client_attention();

drop trigger if exists attention_high_five on public.high_fives;
create trigger attention_high_five after insert on public.high_fives
  for each row execute function public.touch_client_attention();

drop trigger if exists attention_comment_ins on public.workout_log_comments;
create trigger attention_comment_ins after insert on public.workout_log_comments
  for each row execute function public.touch_client_attention();
drop trigger if exists attention_comment_upd on public.workout_log_comments;
create trigger attention_comment_upd after update on public.workout_log_comments
  for each row when (new.updated_at is distinct from old.updated_at) execute function public.touch_client_attention();

drop trigger if exists attention_macro on public.nutrition_profiles;
create trigger attention_macro after insert or update on public.nutrition_profiles
  for each row execute function public.touch_client_attention();

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'client_attention_signal'
  ) then
    alter publication supabase_realtime add table public.client_attention_signal;
  end if;
end $$;
