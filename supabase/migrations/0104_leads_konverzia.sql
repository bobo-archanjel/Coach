-- FitPilot — 0104: záujemcovia → klienti (pozvánka viazaná na záujemcu, konverzia), doplnenie správy,
-- mäkký/tvrdý limit na trénera (feature/zaujemcovia-konverzia).
-- Spustiť v Supabase Dashboard → SQL Editor → New query → vložiť celý súbor → Run.
-- Predpokladá 0083 (trainer_leads, reserve_lead_submit), 0077 (claim_invite vzor), 0029 (invite_claim_attempts),
-- 0032 (ensure_self_client, gen_client_code), 0047 (clients.paired_at), 0073/0074 (billing_*), 0062 (profiles.deletion_requested_at).
-- Idempotentná: dá sa spustiť opakovane (add column if not exists, drop constraint if exists, create or replace).
-- Appka funguje aj PRED spustením (pozvánka záujemcovi ide po starom, bez „Pridať ako klienta“, bez doplnenia správy
-- a s pôvodnými limitmi); po spustení sa nové funkcie zapnú samy.
--
-- Čo robí:
--  a) trainer_leads: invite_token_hash (sha256 hex tajného tokenu pozvánky — token sa nikdy neukladá čitateľne,
--     unikátny index kde nie je null), invite_expires_at (platnosť 30 dní nastavuje server), client_id (FK na
--     clients, on delete set null — klient sa môže zmazať, záujemca ostane), converted_at.
--     Nová FK trainer_leads.client_id → clients: PostgREST embedy medzi týmito tabuľkami by boli nejednoznačné;
--     nikto trainer_leads s clients neembeduje (tabuľky sa čítajú samostatne), takže nič sa nerozbíja.
--  b) status záujemcu: pribúda 'client' (nastavuje ho LEN spárovanie claim_lead_invite, nie ručné nastavenie).
--     CHECK sa pridá ako NOT VALID a hneď sa validuje.
--  c) message záujemcu: limit z 1000 na 4000 znakov (spojený text s doplneniami; nový vstup z formulára ostáva 1000).
--  d) claim_lead_invite(p_token) — SECURITY DEFINER, ako claim_invite (0077): len prihlásený KLIENT, páruje len SÁM
--     SEBA, rate limit v invite_claim_attempts (8 / 15 min, zdieľaný), generická chyba 'invalid_invite' bez enumerácie
--     (neexistujúci / expirovaný / už použitý token), kontrola tarify, limitu klientov a žiadosti o zmazanie trénera pod
--     rovnakým advisory lockom, 'already_paired' (už je u tohto trénera), 'already_has_trainer', systémová správa.
--     Po spárovaní: lead.status = 'client', client_id, converted_at, token sa zneplatní (hash = null).
--     Ak má záujemca client_id na trénerom vytvoreného klienta BEZ účtu (tlačidlo „Pridať ako klienta“), použije sa
--     TENTO riadok (user_id = klient) — žiadne dva riadky klienta u trénera. Vlastný, čerstvo založený riadok klienta
--     (bez trénera a bez akýchkoľvek dát) sa vtedy zmaže. Ak klient už má vlastné dáta (tréningy, strava, merania…),
--     nič z jeho dát sa nemaže: spáruje sa jeho vlastný riadok a trénerov riadok sa zmaže len ak je prázdny (súkromná
--     poznámka trénera sa presunie), inak ostane (tréner ho zlúči ručne).
--  e) reserve_lead_submit (nová verzia, iná sada parametrov — stará verzia ostáva pre starší kód):
--     - tá istá adresa tomu istému trénerovi do 24 h = 'followup' (doplnenie správy) namiesto 'duplicate',
--       najviac p_max_followups doplnení, potom 'duplicate'; doplnenie sa započíta do limitov (vloží sa pokus);
--     - mäkký limit na trénera (p_trainer_*_quiet): záujemca sa uloží, ale bez e-mailu ('ok_quiet' / 'followup_quiet');
--       tvrdý strop (p_trainer_*_hard): až nad ním 'trainer_hour' / 'trainer_day'.
--     Zrkadlo v TS: lib/publicPage/leads.ts (decideLeadSubmit, LEAD_SUBMIT_LIMITS) — pri zmene upraviť OBE miesta.

-- ============================================================
--  a) stĺpce
-- ============================================================
alter table public.trainer_leads add column if not exists invite_token_hash text;
alter table public.trainer_leads add column if not exists invite_expires_at timestamptz;
alter table public.trainer_leads add column if not exists client_id uuid references public.clients (id) on delete set null;
alter table public.trainer_leads add column if not exists converted_at timestamptz;

create unique index if not exists trainer_leads_invite_token_hash_uidx
  on public.trainer_leads (invite_token_hash) where invite_token_hash is not null;
create index if not exists trainer_leads_client_idx on public.trainer_leads (client_id) where client_id is not null;

-- ============================================================
--  b) + c) CHECK stavu a dĺžky správy
-- ============================================================
alter table public.trainer_leads drop constraint if exists trainer_leads_status_check;
alter table public.trainer_leads drop constraint if exists trainer_leads_status_chk;
alter table public.trainer_leads add constraint trainer_leads_status_chk
  check (status in ('new', 'contacted', 'invited', 'client', 'closed')) not valid;
alter table public.trainer_leads validate constraint trainer_leads_status_chk;

alter table public.trainer_leads drop constraint if exists trainer_leads_message_check;
alter table public.trainer_leads drop constraint if exists trainer_leads_message_len_chk;
alter table public.trainer_leads add constraint trainer_leads_message_len_chk
  check (char_length(message) <= 4000) not valid;
alter table public.trainer_leads validate constraint trainer_leads_message_len_chk;

-- ============================================================
--  d) claim_lead_invite
-- ============================================================
create or replace function public.claim_lead_invite(p_token text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_recent int;
  v_hash text;
  v_lead public.trainer_leads%rowtype;
  v_trainer_name text;
  v_trainer_deleting timestamptz;
  v_client public.clients%rowtype;
  v_manual public.clients%rowtype;
  v_has_manual boolean := false;
  v_fresh boolean;
  v_target uuid;
  v_limit integer;
  v_active integer;
  v_msg text;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;

  select role into v_role from public.profiles where id = v_uid;
  if v_role is distinct from 'client' then raise exception 'not_a_client'; end if;

  -- rate limit (zdieľané počítadlo s claim_invite / add_client_by_code / claim_client_by_invite)
  select count(*) into v_recent from public.invite_claim_attempts
  where user_id = v_uid and created_at > now() - interval '15 minutes';
  if v_recent >= 8 then raise exception 'too_many_attempts'; end if;

  -- záujemca podľa tajného tokenu (uložený len hash); zamknutý proti súbehu (dvojklik, dve karty)
  if p_token ~ '^[A-Za-z0-9_-]{43}$' then
    v_hash := encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
    select l.* into v_lead
    from public.trainer_leads l
    where l.invite_token_hash = v_hash
      and l.invite_expires_at is not null and l.invite_expires_at > now()
      and l.status <> 'client'
    for update;
  end if;

  if v_lead.id is null then
    insert into public.invite_claim_attempts (user_id) values (v_uid);
    delete from public.invite_claim_attempts where created_at < now() - interval '1 day';
    return 'invalid_invite';
  end if;

  select p.full_name, p.deletion_requested_at into v_trainer_name, v_trainer_deleting
  from public.profiles p where p.id = v_lead.trainer_id and p.role = 'trainer';
  if not found then
    insert into public.invite_claim_attempts (user_id) values (v_uid);
    return 'invalid_invite';
  end if;

  -- vlastný riadok klienta (zamknutý)
  select * into v_client from public.clients where user_id = v_uid order by created_at asc limit 1 for update;
  if not found then
    perform public.ensure_self_client();
    select * into v_client from public.clients where user_id = v_uid order by created_at asc limit 1 for update;
    if not found then raise exception 'no_client'; end if;
  end if;

  if v_client.trainer_id is not null then
    if v_client.trainer_id = v_lead.trainer_id then
      -- už je u tohto trénera: záujemca sa len označí ako klient (idempotentné)
      update public.trainer_leads
        set status = 'client', client_id = v_client.id, converted_at = coalesce(converted_at, now()),
            status_changed_at = now(), invite_token_hash = null, invite_expires_at = null
        where id = v_lead.id;
      return 'already_paired';
    end if;
    raise exception 'already_has_trainer';
  end if;

  perform pg_advisory_xact_lock(hashtext('billing_clients:' || v_lead.trainer_id::text));

  if v_trainer_deleting is not null or public.billing_effective_tier(v_lead.trainer_id) is null then
    raise exception 'trainer_unavailable';
  end if;

  -- trénerom vytvorený klient bez účtu (tlačidlo „Pridať ako klienta“)?
  if v_lead.client_id is not null then
    select * into v_manual from public.clients
    where id = v_lead.client_id and trainer_id = v_lead.trainer_id and user_id is null
      and ended_at is null and deletion_requested_at is null
    for update;
    v_has_manual := found;
  end if;

  v_target := v_client.id;
  if v_has_manual then
    -- čerstvý vlastný riadok = bez trénera a bez akýchkoľvek dát (správy len systémové)
    -- + vlastný riadok musí byť čerstvý (do 7 dní): zmazanie ide kaskádou, starší účet bez trénera by prišiel o dáta
    v_fresh := v_client.created_at > now() - interval '7 days' and not (
      exists (select 1 from public.workout_logs where client_id = v_client.id)
      or exists (select 1 from public.food_logs where client_id = v_client.id)
      or exists (select 1 from public.body_metrics where client_id = v_client.id)
      or exists (select 1 from public.messages where client_id = v_client.id and sender <> 'system')
      or exists (select 1 from public.meal_plans where client_id = v_client.id)
      or exists (select 1 from public.workout_plans where client_id = v_client.id)
      or exists (select 1 from public.nutrition_profiles where client_id = v_client.id)
      or exists (select 1 from public.appointments where client_id = v_client.id)
      or exists (select 1 from public.plan_recipients where client_id = v_client.id)
      or exists (select 1 from public.client_macro_goals where client_id = v_client.id)
      or exists (select 1 from public.ai_conversations where client_id = v_client.id)
      or exists (select 1 from public.client_health_snapshots where client_id = v_client.id)
      or exists (select 1 from public.client_rest_days where client_id = v_client.id)
      or exists (select 1 from public.client_events where client_id = v_client.id)
      or exists (select 1 from public.workout_log_comments where client_id = v_client.id)
      or exists (select 1 from public.coach_notes where client_id = v_client.id)
      or exists (select 1 from public.client_achievements where client_id = v_client.id)
      or exists (select 1 from public.streak_freezes where client_id = v_client.id)
    );
    if v_fresh then
      begin
        delete from public.clients where id = v_client.id;
        -- riadok trénera preberie účet klienta; paired_at sa nastaví ručne (trigger reaguje len na zmenu trainer_id)
        -- a zároveň ide „nový klient“ do zvončeka trénera
        update public.clients
          set user_id = v_uid, invite_code = public.gen_client_code(), paired_at = now()
          where id = v_manual.id;
        v_target := v_manual.id;
      exception when others then
        -- nepodarilo sa zlúčiť (napr. cudzia väzba) → bezpečná cesta: spáruje sa vlastný riadok klienta
        v_target := v_client.id;
        v_has_manual := false;
      end;
    else
      v_has_manual := false;
      -- starší účet / vlastné dáta: spáruje sa vlastný riadok klienta. Trénerov riadok z „Pridať ako klienta“ by
      -- u trénera ostal ako prázdna duplicita — ak na ňom tréner ešte nič nemá (plány, termíny, správy, merania…),
      -- súkromná poznámka trénera sa presunie na vlastný riadok klienta a prázdny riadok sa zmaže. Inak ostane
      -- (tréner ho zlúči/zmaže ručne). Pred kontrolou limitu, aby prázdny riadok nebral miesto v tarife.
      begin
        if not (
          exists (select 1 from public.workout_plans where client_id = v_manual.id)
          or exists (select 1 from public.meal_plans where client_id = v_manual.id)
          or exists (select 1 from public.plan_recipients where client_id = v_manual.id)
          or exists (select 1 from public.appointments where client_id = v_manual.id)
          or exists (select 1 from public.messages where client_id = v_manual.id and sender <> 'system')
          or exists (select 1 from public.body_metrics where client_id = v_manual.id)
          or exists (select 1 from public.nutrition_profiles where client_id = v_manual.id)
          or exists (select 1 from public.client_macro_goals where client_id = v_manual.id)
          or exists (select 1 from public.coach_notes where client_id = v_manual.id)
          or exists (select 1 from public.workout_logs where client_id = v_manual.id)
          or exists (select 1 from public.food_logs where client_id = v_manual.id)
        ) then
          update public.trainer_private_notes n
            set client_id = v_client.id
            where n.client_id = v_manual.id
              and not exists (select 1 from public.trainer_private_notes x where x.client_id = v_client.id and x.scope = n.scope);
          delete from public.clients where id = v_manual.id;
        end if;
      exception when others then
        null; -- nepodarilo sa upratať → trénerov riadok ostane, spárovanie pokračuje
      end;
    end if;
  end if;

  if not v_has_manual then
    v_limit := public.billing_client_limit(v_lead.trainer_id);
    if v_limit is not null then
      select count(*) into v_active
      from public.clients c
      where c.trainer_id = v_lead.trainer_id and c.ended_at is null and c.deletion_requested_at is null;
      if v_active >= v_limit then raise exception 'trainer_unavailable'; end if;
    end if;
    update public.clients
      set trainer_id = v_lead.trainer_id, ended_at = null, invite_code = public.gen_client_code()
      where id = v_client.id;
    v_target := v_client.id;
  end if;

  v_msg := coalesce(nullif(btrim(v_trainer_name), ''), 'Tréner')
    || ' ťa pridal/-a ako svojho klienta. Ak si to neželáš, prepojenie zrušíš v Profile.';
  insert into public.messages (client_id, sender, sender_id, body) values (v_target, 'system', null, v_msg);

  update public.trainer_leads
    set status = 'client', client_id = v_target, converted_at = now(), status_changed_at = now(),
        invite_token_hash = null, invite_expires_at = null
    where id = v_lead.id;

  return 'paired';
end;
$$;

revoke execute on function public.claim_lead_invite(text) from public, anon;
grant execute on function public.claim_lead_invite(text) to authenticated;

-- ============================================================
--  e) reserve_lead_submit — doplnenie správy, mäkký/tvrdý limit
-- ============================================================
create or replace function public.reserve_lead_submit(
  p_trainer uuid,
  p_ip_hash text,
  p_email_hash text,
  p_email text,
  p_ip_hour_limit int,
  p_ip_day_limit int,
  p_trainer_hour_quiet int,
  p_trainer_day_quiet int,
  p_trainer_hour_hard int,
  p_trainer_day_hard int,
  p_email_cooldown_hours int,
  p_max_followups int
)
returns table (status text, attempt_id uuid, lead_id uuid)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ip_hour int;
  v_ip_day int;
  v_tr_hour int;
  v_tr_day int;
  v_email int;
  v_id uuid;
  v_lead uuid;
  v_followup boolean;
  v_quiet boolean;
begin
  perform pg_advisory_xact_lock(hashtext('lead_submit:' || p_trainer::text));

  delete from public.trainer_lead_attempts where created_at < now() - interval '2 days';

  select count(*) filter (where created_at > now() - interval '1 hour'),
         count(*)
    into v_ip_hour, v_ip_day
  from public.trainer_lead_attempts
  where ip_hash = p_ip_hash and created_at > now() - interval '24 hours';

  select count(*) filter (where created_at > now() - interval '1 hour'),
         count(*),
         count(*) filter (where email_hash = p_email_hash and created_at > now() - make_interval(hours => greatest(p_email_cooldown_hours, 1)))
    into v_tr_hour, v_tr_day, v_email
  from public.trainer_lead_attempts
  where trainer_id = p_trainer and created_at > now() - interval '24 hours';

  v_followup := v_email > 0;
  if v_followup then
    -- pôvodný záujemca z tohto okna; chýba (zmazaný) alebo už je doplnení dosť → duplicate (bez zápisu pokusu)
    select l.id into v_lead
    from public.trainer_leads l
    where l.trainer_id = p_trainer and lower(l.email) = lower(p_email)
      and l.created_at > now() - make_interval(hours => greatest(p_email_cooldown_hours, 1))
    order by l.created_at desc
    limit 1;
    if v_lead is null or (v_email - 1) >= p_max_followups then
      return query select 'duplicate'::text, null::uuid, null::uuid; return;
    end if;
  end if;

  if v_ip_hour >= p_ip_hour_limit then return query select 'ip_hour'::text, null::uuid, null::uuid; return; end if;
  if v_ip_day >= p_ip_day_limit then return query select 'ip_day'::text, null::uuid, null::uuid; return; end if;
  if v_tr_hour >= p_trainer_hour_hard then return query select 'trainer_hour'::text, null::uuid, null::uuid; return; end if;
  if v_tr_day >= p_trainer_day_hard then return query select 'trainer_day'::text, null::uuid, null::uuid; return; end if;

  v_quiet := v_tr_hour >= p_trainer_hour_quiet or v_tr_day >= p_trainer_day_quiet;

  insert into public.trainer_lead_attempts (trainer_id, ip_hash, email_hash)
  values (p_trainer, p_ip_hash, p_email_hash)
  returning id into v_id;

  return query select
    (case when v_followup then (case when v_quiet then 'followup_quiet' else 'followup' end)
          else (case when v_quiet then 'ok_quiet' else 'ok' end) end)::text,
    v_id,
    v_lead;
end;
$$;

revoke execute on function public.reserve_lead_submit(uuid, text, text, text, int, int, int, int, int, int, int, int) from public, anon, authenticated;
grant execute on function public.reserve_lead_submit(uuid, text, text, text, int, int, int, int, int, int, int, int) to service_role;
