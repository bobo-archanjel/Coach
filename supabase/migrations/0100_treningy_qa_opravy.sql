-- FitPilot — 0100: opravy z QA tréningov (feature/treningy-qa-opravy).
-- Spustiť v Supabase Dashboard → SQL Editor → New query → vložiť celý súbor → Run.
-- Predpokladá 0010/0022 (set_active_plan), 0033 (proaktívny check-in), 0048/0049 (zámok dokončeného
-- tréningu), 0062/0064 (odpojenie klienta), 0071 (edit_of), 0089 (leave_trainer), 0092 (komentáre).
-- Idempotentné, bezpečné spustiť opakovane. Appka funguje aj pred spustením (len bez týchto opráv).
--
-- Čo robí:
--  a) leave_trainer(): keď klient odíde od trénera sám, jeho zverejnené plány (tréningy aj
--     jedálničky) sa stanú jeho vlastnými (trainer_id = null) a trénerove koncepty (vrátane
--     skrytých kópií úprav, edit_of) sa zmažú — rovnako ako remove_client_from_portfolio (0064).
--     Zmaže sa aj trénerova súkromná agenda k nemu (plan_recipients, termíny, poznámky, health
--     snapshoty), nie však správy: vlákno chráni 0069 (tréner vidí len správy svojej spolupráce).
--     Jednorazová oprava dát: klienti, ktorí už odišli, majú plány bývalého trénera opravené rovnako.
--  b) set_active_plan(): klient si smie nastaviť len plán, ktorý vidí (zverejnený trénerov alebo
--     vlastný) a nie skrytú kópiu úprav (edit_of is null).
--  c) send_proactive_ai_checkins(): „meškanie“ sa počíta len zo zverejnených plánov — klient, ktorému
--     tréner len rozpracoval koncept, nemešká (zhodné s lib/dashboard/lateStatus.ts).
--  d) workout_days: zmazanie dňa s dokončeným tréningom (priamo cez API) sa odmietne
--     ('day_has_completed_log'); kaskáda zo zmazania plánu / klienta / trénera prejde.
--  e) workout_log_comments: tréner čaká komentáre len kým je klient jeho; po zmazaní účtu trénera
--     komentáre klientovi ostanú (trainer_id on delete set null).

-- ============================================================
--  a) leave_trainer
-- ============================================================
-- Definícia z 0089 (najnovšia) + prevod plánov ako v 0064.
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

  -- zverejnené plány a jedálničky → klientovi ako vlastné (ako 0064 / 0062)
  update public.workout_plans set trainer_id = null
    where client_id = v_client.id and trainer_id = v_trainer and published and edit_of is null;
  update public.meal_plans set trainer_id = null
    where client_id = v_client.id and trainer_id = v_trainer and published;
  update public.body_metrics set trainer_id = null
    where client_id = v_client.id and trainer_id = v_trainer;

  -- trénerove koncepty (aj skryté kópie úprav) — klient ich nevidel a nový tréner by ich zdedil.
  -- Dokončené záznamy tréningov ostanú (FK workout_day_id = on delete set null, zámok to povoľuje).
  delete from public.workout_plans where client_id = v_client.id and trainer_id = v_trainer;
  delete from public.meal_plans where client_id = v_client.id and trainer_id = v_trainer;

  -- trénerova súkromná agenda k tomuto klientovi (ako 0064)
  delete from public.coach_notes where client_id = v_client.id and trainer_id = v_trainer;
  delete from public.trainer_private_notes where client_id = v_client.id and trainer_id = v_trainer;
  delete from public.appointments where client_id = v_client.id and trainer_id = v_trainer;
  delete from public.plan_recipients where client_id = v_client.id and trainer_id = v_trainer;
  delete from public.client_health_snapshots where client_id = v_client.id and trainer_id = v_trainer;

  update public.clients
    set trainer_id = null, ended_at = null, invite_code = public.gen_client_code()
    where id = v_client.id;

  -- makro cieľ ostáva klientovi, ale už nepatrí odchádzajúcemu trénerovi (nový tréner ho môže prepísať)
  update public.nutrition_profiles set trainer_id = null where client_id = v_client.id;
end;
$$;

revoke execute on function public.leave_trainer() from public, anon;
grant execute on function public.leave_trainer() to authenticated;

-- ---------- jednorazová oprava starých dát ----------
-- Klienti s účtom, ktorí od trénera odišli pred touto migráciou: plány bývalého trénera (iného než
-- ich aktuálny) sa stanú ich vlastnými, koncepty sa zmažú.
update public.workout_plans wp set trainer_id = null
  from public.clients c
  where c.id = wp.client_id and c.user_id is not null
    and wp.trainer_id is not null and wp.trainer_id is distinct from c.trainer_id
    and wp.published and wp.edit_of is null;

delete from public.workout_plans wp
  using public.clients c
  where c.id = wp.client_id and c.user_id is not null
    and wp.trainer_id is not null and wp.trainer_id is distinct from c.trainer_id
    and not wp.published;

update public.meal_plans mp set trainer_id = null
  from public.clients c
  where c.id = mp.client_id and c.user_id is not null
    and mp.trainer_id is not null and mp.trainer_id is distinct from c.trainer_id
    and mp.published;

delete from public.meal_plans mp
  using public.clients c
  where c.id = mp.client_id and c.user_id is not null
    and mp.trainer_id is not null and mp.trainer_id is distinct from c.trainer_id
    and not mp.published;

-- ============================================================
--  b) set_active_plan
-- ============================================================
-- Definícia z 0022 + plán musí byť taký, aký klient vidí: vlastný (trainer_id null) alebo zverejnený
-- trénerov; skrytá kópia úprav (edit_of, 0071) nikdy.
create or replace function public.set_active_plan(p_plan_id uuid, p_day_id uuid default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  if p_plan_id is not null then
    if not exists (
      select 1 from public.workout_plans wp
      join public.clients c on c.id = wp.client_id
      where wp.id = p_plan_id and c.user_id = v_uid
        and wp.edit_of is null
        and (wp.trainer_id is null or wp.published)
    ) then
      raise exception 'plan_not_found';
    end if;
  end if;

  if p_day_id is not null then
    if not exists (
      select 1 from public.workout_days wd
      where wd.id = p_day_id and wd.plan_id = p_plan_id
    ) then
      raise exception 'day_not_found';
    end if;
  end if;

  update public.clients
  set active_plan_id = p_plan_id,
      active_day_id = p_day_id
  where user_id = v_uid;
end;
$$;

revoke execute on function public.set_active_plan(uuid, uuid) from public, anon;
grant execute on function public.set_active_plan(uuid, uuid) to authenticated;

-- ============================================================
--  c) send_proactive_ai_checkins
-- ============================================================
-- Definícia z 0033; zmena len v CTE plan_latest (len zverejnené plány, nie kópie úprav).
create or replace function public.send_proactive_ai_checkins()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  rec record;
  v_conversation_id uuid;
  v_message text;
begin
  for rec in
    with plan_latest as (
      select client_id, max(created_at) as plan_created_at
      from public.workout_plans
      where published and edit_of is null
      group by client_id
    ),
    log_latest as (
      select client_id, max(performed_on) as last_performed_on
      from public.workout_logs
      group by client_id
    )
    select
      c.id as client_id,
      extract(day from now() - coalesce(ll.last_performed_on::timestamptz, pl.plan_created_at))::int as days_late
    from public.clients c
    join plan_latest pl on pl.client_id = c.id
    left join log_latest ll on ll.client_id = c.id
    where c.trainer_id is not null
      and c.ended_at is null
      and c.deletion_requested_at is null
      and (c.last_proactive_checkin_at is null or c.last_proactive_checkin_at < now() - interval '5 days')
      and coalesce(ll.last_performed_on::timestamptz, pl.plan_created_at) < now() - interval '5 days'
  loop
    v_message := case
      when rec.days_late < 10 then
        'Ahoj! Posledný odcvičený tréning ti eviduje appka pred ' || rec.days_late || ' dňami. Ako to ide — ' ||
        'drží ťa niečo mimo tréningu (čas, chuť, alebo niečo iné)? Napíš mi pokojne, poradím s tréningom aj ' ||
        'stravou. Pri čomkoľvek zdravotnom sa vždy radšej obráť rovno na svojho trénera.'
      when rec.days_late < 21 then
        'Ahoj! Je to už ' || rec.days_late || ' dní bez odcvičeného tréningu. Nič sa nedeje, ak sa niečo zmenilo — ' ||
        'chcel by si upraviť plán, aby lepšie sedel tvojmu bežnému týždňu? Napíš mi, poradíme sa. Zdravotné veci ' ||
        'nechaj radšej priamo na svojho trénera.'
      else
        'Ahoj, dlho sme sa nevideli — ' || rec.days_late || ' dní bez tréningu. Ak sa ti oplatí naštartovať odznova, ' ||
        'pokojne mi napíš, prejdeme si to spolu. A ak je dôvodom niečo zdravotné, ozvi sa radšej priamo trénerovi.'
    end;

    select id into v_conversation_id from public.ai_conversations where client_id = rec.client_id;
    if v_conversation_id is null then
      insert into public.ai_conversations (client_id) values (rec.client_id) returning id into v_conversation_id;
    end if;

    insert into public.ai_messages (conversation_id, role, content)
    values (v_conversation_id, 'assistant', v_message);

    update public.clients set last_proactive_checkin_at = now() where id = rec.client_id;
  end loop;
end;
$$;

revoke execute on function public.send_proactive_ai_checkins() from public, anon, authenticated;

-- ============================================================
--  d) workout_days: zámok dňa s dokončeným tréningom
-- ============================================================
-- Dokončený záznam (workout_logs, 0048) drží plán cez workout_day_id; keď tréner zmaže deň priamo,
-- záznam ostane bez dňa a vypadne z reportu plánu. Priame zmazanie sa preto odmietne.
-- Výnimka pg_trigger_depth() > 1 (rovnaký vzor ako workout_log_guard_completed): kaskáda zo zmazania
-- plánu, klienta alebo trénera (záznam ostane so snapshotom, FK ho odpojí).
-- apply_plan_edits (0071) maže dni len bez akéhokoľvek záznamu, takže ju zámok nezasiahne.
-- security definer: kontrola musí vidieť záznamy bez ohľadu na RLS volajúceho.
create or replace function public.workout_day_guard_completed_log()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if pg_trigger_depth() > 1 then
    return old;
  end if;
  if exists (
    select 1 from public.workout_logs l
    where l.workout_day_id = old.id and l.status = 'completed'
  ) then
    raise exception 'day_has_completed_log' using errcode = '42501';
  end if;
  return old;
end;
$$;

revoke execute on function public.workout_day_guard_completed_log() from public, anon, authenticated;

drop trigger if exists workout_days_guard_completed_log on public.workout_days;
create trigger workout_days_guard_completed_log
  before delete on public.workout_days
  for each row execute function public.workout_day_guard_completed_log();

-- ============================================================
--  e) workout_log_comments
-- ============================================================
-- tréner komentáre vidí len kým je klient jeho (rovnako ako úprava / zmazanie)
drop policy if exists "workout_log_comments_select_trainer" on public.workout_log_comments;
create policy "workout_log_comments_select_trainer" on public.workout_log_comments for select
  using (
    trainer_id = auth.uid()
    and exists (select 1 from public.clients c where c.id = workout_log_comments.client_id and c.trainer_id = auth.uid())
  );

-- komentáre ostanú klientovi aj po zmazaní účtu trénera (0062 purge_trainer): trainer_id → null
alter table public.workout_log_comments alter column trainer_id drop not null;

do $$
declare
  v_name text;
begin
  select con.conname into v_name
  from pg_constraint con
  where con.conrelid = 'public.workout_log_comments'::regclass
    and con.contype = 'f'
    and con.confrelid = 'public.profiles'::regclass;
  if v_name is not null then
    execute format('alter table public.workout_log_comments drop constraint %I', v_name);
  end if;
  alter table public.workout_log_comments
    add constraint workout_log_comments_trainer_id_fkey
    foreign key (trainer_id) references public.profiles (id) on delete set null;
end $$;
