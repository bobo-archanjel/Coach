-- FitPilot — regresný bezpečnostný test databázy (feature/security).
--
-- Overuje, že (a) útoky z bezpečnostného auditu zlyhávajú a (b) legitímne toky
-- ostávajú funkčné. Beží na JEDNORAZOVEJ lokálnej Postgres (nikdy proti produkcii):
--   1. novú DB, stuby Supabase (roly anon/authenticated/service_role, schéma auth s
--      auth.uid() čítajúcim current_setting('app.uid'), schéma cron, publikácia),
--   2. postupne migrácie supabase/migrations/*.sql,
--   3. psql -v ON_ERROR_STOP=1 -f supabase/tests/security_regression.sql
-- Postup krok za krokom: supabase/tests/README.md.
-- Skript na konci zlyhá (nenulový exit), ak čo i len jedna kontrola neprešla.

create temp table results (name text, ok boolean, detail text);
grant all on results to public;

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail text default '') returns void
language sql as $$ insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;

-- Vykoná príkaz ako prihlásený používateľ (RLS/GRANTy platia). Vráti 'OK' alebo 'ERR:<sqlstate>'.
create or replace function pg_temp.try(p_uid uuid, p_stmt text, p_role text default 'authenticated') returns text
language plpgsql as $$
declare r text;
begin
  perform set_config('app.uid', coalesce(p_uid::text, ''), true);
  execute 'set local role ' || quote_ident(p_role);
  begin
    execute p_stmt;
    r := 'OK';
  exception when others then
    r := 'ERR:' || sqlstate;
  end;
  reset role;
  return r;
end $$;

-- Počet riadkov, ktoré daný používateľ vidí.
create or replace function pg_temp.cnt(p_uid uuid, p_sql text, p_role text default 'authenticated') returns bigint
language plpgsql as $$
declare n bigint;
begin
  perform set_config('app.uid', coalesce(p_uid::text, ''), true);
  execute 'set local role ' || quote_ident(p_role);
  begin
    execute 'select count(*) from (' || p_sql || ') q' into n;
  exception when others then
    n := -1;   -- -1 = dotaz zlyhal (napr. permission denied)
  end;
  reset role;
  return n;
end $$;

-- ---------------------------------------------------------------- fixtures
\set T2 '''aaaaaaaa-0000-0000-0000-00000000000a'''
\set SOCK '''bbbbbbbb-0000-0000-0000-00000000000b'''
\set C '''cccccccc-0000-0000-0000-00000000000c'''
\set T1 '''dddddddd-0000-0000-0000-00000000000d'''

insert into auth.users (id, email, raw_user_meta_data) values
  (:T2,  't2@x.sk',   '{"role":"trainer","full_name":"Zly Trener"}'),
  (:SOCK,'sock@x.sk', '{"role":"client","full_name":"Sock ucet trenera"}'),
  (:C,   'obet@x.sk', '{"role":"client","full_name":"Obet"}'),
  (:T1,  't1@x.sk',   '{"role":"trainer","full_name":"Cudzi Trener"}');

-- Obeť má self-klientsky riadok (trigger) a kód; tréner T2 ju pripojí legitímnou cestou (kódom).
select id as cid, invite_code as ccode from public.clients where user_id = :C \gset
select pg_temp.try(:T2, format($f$select * from public.add_client_by_code(%L)$f$, :'ccode')) as attach \gset
select pg_temp.chk('legit: tréner pripojí klienta jeho kódom', :'attach' = 'OK', :'attach');

select trainer_id = :T2 as attached, invite_code <> :'ccode' as rotated from public.clients where id = :'cid' \gset
select pg_temp.chk('kód sa po pripojení zmenil (starý už neplatí)', :'rotated'::boolean and :'attached'::boolean);

-- súkromná AI konverzácia obete
insert into public.ai_conversations (id, client_id) values ('22222222-0000-0000-0000-000000000002', :'cid');
insert into public.ai_messages (conversation_id, role, content) values
  ('22222222-0000-0000-0000-000000000002', 'user', 'súkromná zdravotná správa');

-- ============================================================ A) súkromie AI chatu
select pg_temp.chk('A: tréner nemôže prepísať clients.user_id',
  pg_temp.try(:T2, format('update public.clients set user_id = %L where id = %L', :SOCK, :'cid')) like 'ERR:%');
select pg_temp.chk('A: tréner nemôže zmeniť invite_code',
  pg_temp.try(:T2, format('update public.clients set invite_code = ''HACK'' where id = %L', :'cid')) like 'ERR:%');
select pg_temp.chk('A: tréner nemôže zmeniť trainer_id ani ended_at',
  pg_temp.try(:T2, format('update public.clients set trainer_id = null where id = %L', :'cid')) like 'ERR:%'
  and pg_temp.try(:T2, format('update public.clients set ended_at = now() where id = %L', :'cid')) like 'ERR:%');
select pg_temp.chk('A: tréner nevidí AI chat klienta', pg_temp.cnt(:T2, 'select 1 from public.ai_messages') = 0);
select pg_temp.chk('A: sock účet nevidí AI chat klienta', pg_temp.cnt(:SOCK, 'select 1 from public.ai_messages') = 0);
select pg_temp.chk('A: klient svoj AI chat vidí', pg_temp.cnt(:C, 'select 1 from public.ai_messages') = 1);
select pg_temp.chk('legit: tréner smie upraviť popisné polia klienta',
  pg_temp.try(:T2, format('update public.clients set goal = ''nový cieľ'', age = 31 where id = %L', :'cid')) = 'OK');
select pg_temp.chk('tréner nesmie mazať klienta (GDPR lehota cez funkciu)',
  pg_temp.try(:T2, format('delete from public.clients where id = %L', :'cid')) like 'ERR:%'
  or (select count(*) from public.clients where id = :'cid') = 1);

-- ============================================================ B) cross-tenant zápis
select pg_temp.chk('B: cudzí tréner nevloží cieľ kalórií cudziemu klientovi',
  pg_temp.try(:T1, format($f$insert into public.nutrition_profiles (client_id, trainer_id, sex, age, weight_kg, height_cm, activity_level, goal, bmr, tdee, calories_target, protein_g, carbs_g, fat_g)
    values (%L, %L, 'muz', 34, 89, 178, 'stredna', 'chudnutie', 1800, 2500, 800, 60, 50, 20)$f$, :'cid', :T1)) like 'ERR:%');
select pg_temp.chk('B: cudzí tréner nevloží tréningový plán cudziemu klientovi',
  pg_temp.try(:T1, format('insert into public.workout_plans (client_id, trainer_id, name) values (%L, %L, ''x'')', :'cid', :T1)) like 'ERR:%');
select pg_temp.chk('B: cudzí tréner nevloží jedálniček cudziemu klientovi',
  pg_temp.try(:T1, format('insert into public.meal_plans (client_id, trainer_id, name) values (%L, %L, ''x'')', :'cid', :T1)) like 'ERR:%');
select pg_temp.chk('legit: vlastný tréner vloží plán, jedálniček aj cieľ vlastnému klientovi',
  pg_temp.try(:T2, format('insert into public.workout_plans (client_id, trainer_id, name) values (%L, %L, ''Plan'')', :'cid', :T2)) = 'OK'
  and pg_temp.try(:T2, format('insert into public.meal_plans (client_id, trainer_id, name) values (%L, %L, ''Jedalnicek'')', :'cid', :T2)) = 'OK'
  and pg_temp.try(:T2, format($f$insert into public.nutrition_profiles (client_id, trainer_id, sex, age, weight_kg, height_cm, activity_level, goal, bmr, tdee, calories_target, protein_g, carbs_g, fat_g)
    values (%L, %L, 'muz', 34, 89, 178, 'stredna', 'chudnutie', 1800, 2500, 2300, 170, 240, 70)$f$, :'cid', :T2)) = 'OK');
-- plán presunutý na cudzieho klienta
select pg_temp.chk('B: tréner nepresunie svoj plán cudziemu klientovi (update client_id)',
  pg_temp.try(:T2, format('update public.workout_plans set client_id = (select id from public.clients where user_id = %L) where trainer_id = %L', :SOCK, :T2)) like 'ERR:%'
  or (select count(*) from public.workout_plans wp join public.clients c on c.id = wp.client_id where c.user_id = :SOCK) = 0);
select pg_temp.chk('legit: klient vidí plán a cieľ od svojho trénera',
  pg_temp.cnt(:C, 'select 1 from public.workout_plans') = 1 and pg_temp.cnt(:C, 'select 1 from public.nutrition_profiles') = 1);

-- B2) klient vs. klient — priame čítanie cudzích dát (nie cez trénera, priamo
-- ako druhý prihlásený klientský účet skúšajúci vidieť/upraviť dáta iného
-- klienta). SOCK je samostatný klientský účet — pripojený k inému trénerovi
-- (T1) než klient C (ktorého má T2), takže ide o dve úplne nezávislé dvojice.
select id as sock_cid, invite_code as sock_code from public.clients where user_id = :SOCK \gset
select pg_temp.try(:T1, format($f$select * from public.add_client_by_code(%L)$f$, :'sock_code')) as sock_attach \gset
select pg_temp.chk('legit: tréner T1 pripojí klienta SOCK jeho kódom', :'sock_attach' = 'OK', :'sock_attach');
select pg_temp.chk('legit: klient vloží vlastný tréningový plán priamo (bez trénera)',
  pg_temp.try(:SOCK, format('insert into public.workout_plans (client_id, name) values (%L, ''Sockov plan'')', :'sock_cid')) = 'OK');
select pg_temp.chk('legit: klient vloží vlastný záznam telesných mier',
  pg_temp.try(:SOCK, format('insert into public.body_metrics (client_id, trainer_id, measured_on, weight_kg) values (%L, %L, current_date, 80)', :'sock_cid', :T1)) = 'OK');
select pg_temp.chk('B2: klient C nevidí tréningový plán klienta SOCK',
  pg_temp.cnt(:C, format('select 1 from public.workout_plans where client_id = %L', :'sock_cid')) = 0);
select pg_temp.chk('B2: klient SOCK nevidí tréningový plán klienta C (od trénera T2)',
  pg_temp.cnt(:SOCK, format('select 1 from public.workout_plans where client_id = %L', :'cid')) = 0);
select pg_temp.chk('B2: klient C nevidí telesné miery klienta SOCK',
  pg_temp.cnt(:C, format('select 1 from public.body_metrics where client_id = %L', :'sock_cid')) = 0);
select pg_temp.chk('B2: klient SOCK nezapíše telesné miery klientovi C (cudzí client_id)',
  pg_temp.try(:SOCK, format('insert into public.body_metrics (client_id, measured_on, weight_kg) values (%L, current_date, 999)', :'cid')) like 'ERR:%');
select pg_temp.chk('B2: klient SOCK neupraví tréningový plán klienta C',
  pg_temp.try(:SOCK, format('update public.workout_plans set name = ''hack'' where client_id = %L', :'cid')) like 'ERR:%'
  or (select count(*) from public.workout_plans where client_id = :'cid' and name = 'hack') = 0);
select pg_temp.chk('legit: klient SOCK vidí len svoj vlastný plán a svoje miery',
  pg_temp.cnt(:SOCK, 'select 1 from public.workout_plans') = 1 and pg_temp.cnt(:SOCK, 'select 1 from public.body_metrics') = 1);

-- ============================================================ H) dokončený tréning je nemenný (0048)
select id as wplan from public.workout_plans where client_id = :'cid' and trainer_id = :T2 limit 1 \gset
insert into public.workout_days (id, plan_id, day_number, name, exercises) values
  ('44444444-0000-0000-0000-000000000004', :'wplan', 1, 'Deň A',
   '[{"entry_id":"e1","exercise_id":null,"exercise_name":"Drep","sets":3,"reps":"8","load_kg":60,"tempo":null,"rest_seconds":90}]');
select pg_temp.chk('legit: klient zapíše dokončený tréning',
  pg_temp.try(:C, format($f$insert into public.workout_logs (client_id, workout_day_id, entries, plan_snapshot, completed_at)
    values (%L, '44444444-0000-0000-0000-000000000004', '[{"entryId":"e1","name":"Drep","sets":[{"reps":8,"weight":60}]}]',
            '{"exercises":[]}', '2000-01-01')$f$, :'cid')) = 'OK');
select id as wlog from public.workout_logs where client_id = :'cid' limit 1 \gset
select pg_temp.chk('H: snapshot plánu vyplní DB (klientom poslaný sa ignoruje)',
  (select plan_snapshot->'exercises'->0->>'load_kg' = '60' and plan_snapshot->>'day_name' = 'Deň A'
          and status = 'completed' and completed_at > now() - interval '1 minute'
   from public.workout_logs where id = :'wlog'));
-- 0049: v 24 h okne od ukončenia smie klient opraviť LEN hodnoty (entries/rpe/note)
select pg_temp.try(:C, format($f$update public.workout_logs set entries = '[{"entryId":"e1","name":"Drep","sets":[{"reps":9,"weight":60}]}]', note = 'oprava' where id = %L$f$, :'wlog')) as h_c_fix \gset
select pg_temp.chk('legit: klient v 24 h okne opraví hodnoty (edited_at nastaví DB)',
  :'h_c_fix' = 'OK' and (select note = 'oprava' and entries->0->'sets'->0->>'reps' = '9' and edited_at is not null
                         from public.workout_logs where id = :'wlog'), :'h_c_fix');
select pg_temp.try(:C, format($f$update public.workout_logs set plan_snapshot = '{}', completed_at = now() + interval '1 year' where id = %L$f$, :'wlog')) as h_c_snap \gset
select pg_temp.chk('H: klient ani v okne nezmení plán ani čas ukončenia',
  (select plan_snapshot->>'day_name' = 'Deň A' and completed_at < now() + interval '1 day' from public.workout_logs where id = :'wlog'), :'h_c_snap');
select pg_temp.try(:T2, format($f$update public.workout_logs set note = 'trener' where id = %L$f$, :'wlog')) as h_t_upd \gset
select pg_temp.chk('H: tréner hodnoty klienta neprepíše', (select note = 'oprava' from public.workout_logs where id = :'wlog'), :'h_t_upd');
-- fixture: posun ukončenia o 25 h do minulosti (bez triggerov, ako superuser)
set session_replication_role = replica;
update public.workout_logs set completed_at = now() - interval '25 hours' where id = :'wlog';
set session_replication_role = origin;
select pg_temp.try(:C, format($f$update public.workout_logs set entries = '[]', note = 'hack' where id = %L$f$, :'wlog')) as h_c_upd \gset
select pg_temp.chk('H: po 24 h klient hodnoty nezmení',
  (select entries <> '[]'::jsonb and note = 'oprava' from public.workout_logs where id = :'wlog'), :'h_c_upd');
select pg_temp.try(:C, format('delete from public.workout_logs where id = %L', :'wlog')) as h_c_del \gset
select pg_temp.try(:T2, format('delete from public.workout_logs where id = %L', :'wlog')) as h_t_del \gset
select pg_temp.chk('H: klient ani tréner dokončený tréning nezmažú',
  exists (select 1 from public.workout_logs where id = :'wlog'), :'h_c_del' || ' ' || :'h_t_del');
select pg_temp.try(null, format($f$update public.workout_logs set entries = '[]' where id = %L$f$, :'wlog'), 'service_role') as h_s_upd \gset
select pg_temp.try(null, format('delete from public.workout_logs where id = %L', :'wlog'), 'service_role') as h_s_del \gset
select pg_temp.chk('H: zámok po 24 h platí aj pre service_role (trigger, nie len RLS)',
  :'h_s_upd' like 'ERR:%' and :'h_s_del' like 'ERR:%'
  and (select entries <> '[]'::jsonb from public.workout_logs where id = :'wlog'), :'h_s_upd' || ' ' || :'h_s_del');
-- Pozn.: nekorelované poddopyty (InitPlan) sa vyhodnotia PRED volaním try() v tom istom
-- príkaze — preto zápis a kontrola výsledku idú v samostatných príkazoch.
select pg_temp.try(:T2, $f$update public.workout_days set exercises = '[]' where id = '44444444-0000-0000-0000-000000000004'$f$) as h_upd \gset
select pg_temp.chk('legit: tréner smie meniť plán dňa, odcvičený snapshot ostane',
  :'h_upd' = 'OK'
  and (select exercises = '[]'::jsonb from public.workout_days where id = '44444444-0000-0000-0000-000000000004')
  and (select plan_snapshot->'exercises'->0->>'load_kg' = '60' from public.workout_logs where id = :'wlog'), :'h_upd');
select pg_temp.try(:T2, format('delete from public.workout_plans where id = %L', :'wplan')) as h_del \gset
select pg_temp.chk('legit: zmazanie plánu nezablokuje zámok (záznam ostane, deň = null)',
  :'h_del' = 'OK'
  and not exists (select 1 from public.workout_plans where id = :'wplan')
  and (select workout_day_id is null and plan_snapshot is not null from public.workout_logs where id = :'wlog'), :'h_del');
select pg_temp.try(:C, format($f$insert into public.workout_logs (client_id, performed_on, status) values (%L, current_date - 1, 'in_progress')$f$, :'cid')) as h_ins \gset
select pg_temp.try(:C, format($f$update public.workout_logs set note = 'ok' where client_id = %L and status = 'in_progress'$f$, :'cid')) as h_upd2 \gset
select pg_temp.chk('legit: nedokončený (in_progress) záznam sa upraviť dá',
  :'h_ins' = 'OK' and :'h_upd2' = 'OK'
  and (select note = 'ok' from public.workout_logs where client_id = :'cid' and status = 'in_progress'), :'h_ins' || ' ' || :'h_upd2');
insert into public.clients (id, trainer_id, full_name) values ('55555555-0000-0000-0000-000000000005', :T2, 'Na zmazanie');
insert into public.workout_logs (client_id) values ('55555555-0000-0000-0000-000000000005');
delete from public.clients where id = '55555555-0000-0000-0000-000000000005';
select pg_temp.chk('legit: zmazanie klienta (GDPR purge) kaskádou zmaže aj dokončené tréningy',
  not exists (select 1 from public.workout_logs where client_id = '55555555-0000-0000-0000-000000000005'));

-- ============================================================ I) komentáre trénera k dokončenému tréningu (0092)
-- (wlog = dokončený záznam klienta C, ktorému je tréner T2 trénerom; T1 je cudzí tréner, SOCK cudzí klient)
select pg_temp.try(:T2, format($f$insert into public.workout_log_comments (workout_log_id, trainer_id, client_id, body)
  values (%L, %L, %L, 'Skvelá práca')$f$, :'wlog', :T2, :'cid')) as i_ins \gset
select pg_temp.chk('legit: tréner pridá komentár k dokončenému tréningu svojho klienta',
  :'i_ins' = 'OK' and (select count(*) from public.workout_log_comments where workout_log_id = :'wlog') = 1, :'i_ins');
select pg_temp.try(:T2, format($f$insert into public.workout_log_comments (workout_log_id, trainer_id, client_id, exercise_key, body)
  values (%L, %L, %L, 'e1', 'Drž chrbát')$f$, :'wlog', :T2, :'cid')) as i_ins2 \gset
select pg_temp.chk('legit: tréner pridá komentár ku cviku', :'i_ins2' = 'OK', :'i_ins2');
select pg_temp.chk('I: druhý komentár na celý tréning (unique) neprejde',
  pg_temp.try(:T2, format($f$insert into public.workout_log_comments (workout_log_id, trainer_id, client_id, body) values (%L, %L, %L, 'x')$f$, :'wlog', :T2, :'cid')) like 'ERR:%');
select pg_temp.chk('I: cudzí tréner nekomentuje cudzí tréning',
  pg_temp.try(:T1, format($f$insert into public.workout_log_comments (workout_log_id, trainer_id, client_id, exercise_key, body) values (%L, %L, %L, 'e2', 'x')$f$, :'wlog', :T1, :'cid')) like 'ERR:%');
select pg_temp.chk('I: tréner nepodvrhne trainer_id iného trénera',
  pg_temp.try(:T2, format($f$insert into public.workout_log_comments (workout_log_id, trainer_id, client_id, exercise_key, body) values (%L, %L, %L, 'e3', 'x')$f$, :'wlog', :T1, :'cid')) like 'ERR:%');
select pg_temp.chk('I: klient si komentár nevloží',
  pg_temp.try(:C, format($f$insert into public.workout_log_comments (workout_log_id, trainer_id, client_id, exercise_key, body) values (%L, %L, %L, 'e4', 'x')$f$, :'wlog', :T2, :'cid')) like 'ERR:%');
select pg_temp.chk('I: komentár s client_id iného klienta než patrí logu neprejde',
  pg_temp.try(:T2, format($f$insert into public.workout_log_comments (workout_log_id, trainer_id, client_id, exercise_key, body) values (%L, %L, (select id from public.clients where user_id = %L), 'e5', 'x')$f$, :'wlog', :T2, :SOCK)) like 'ERR:%');
select pg_temp.chk('I: prázdny komentár neprejde',
  pg_temp.try(:T2, format($f$insert into public.workout_log_comments (workout_log_id, trainer_id, client_id, exercise_key, body) values (%L, %L, %L, 'e6', '   ')$f$, :'wlog', :T2, :'cid')) like 'ERR:%');
select pg_temp.chk('I: komentár ku cviku nad 300 znakov neprejde',
  pg_temp.try(:T2, format($f$insert into public.workout_log_comments (workout_log_id, trainer_id, client_id, exercise_key, body) values (%L, %L, %L, 'e7', repeat('a', 301))$f$, :'wlog', :T2, :'cid')) like 'ERR:%');
select pg_temp.chk('I: viditeľnosť — klient 2, tréner 2, cudzí tréner a cudzí klient 0, anon nič',
  pg_temp.cnt(:C, 'select 1 from public.workout_log_comments') = 2
  and pg_temp.cnt(:T2, 'select 1 from public.workout_log_comments') = 2
  and pg_temp.cnt(:T1, 'select 1 from public.workout_log_comments') = 0
  and pg_temp.cnt(:SOCK, 'select 1 from public.workout_log_comments') = 0
  and pg_temp.cnt(null, 'select 1 from public.workout_log_comments', 'anon') = -1);
select pg_temp.try(:C, $f$update public.workout_log_comments set body = 'hack'$f$) as i_cupd \gset
select pg_temp.chk('I: klient text komentára nezmení', (select count(*) from public.workout_log_comments where body = 'hack') = 0, :'i_cupd');
select pg_temp.chk('I: klient si seen_at nenastaví priamo (len cez RPC)',
  pg_temp.try(:C, 'update public.workout_log_comments set seen_at = now()') like 'ERR:%');
select pg_temp.try(:C, 'delete from public.workout_log_comments') as i_cdel \gset
select pg_temp.chk('I: klient komentáre nezmaže', (select count(*) from public.workout_log_comments) = 2, :'i_cdel');
select pg_temp.try(:T1, 'delete from public.workout_log_comments') as i_t1del \gset
select pg_temp.chk('I: cudzí tréner komentáre nezmaže', (select count(*) from public.workout_log_comments) = 2, :'i_t1del');
select pg_temp.try(:T1, format($f$select public.mark_workout_comments_seen(%L)$f$, :'wlog')) as i_seen_x \gset
select pg_temp.chk('I: cudzí tréner neoznačí komentáre ako videné', (select count(*) from public.workout_log_comments where seen_at is not null) = 0, :'i_seen_x');
select pg_temp.try(:C, format($f$select public.mark_workout_comments_seen(%L)$f$, :'wlog')) as i_seen \gset
select pg_temp.chk('legit: klient označí komentáre ako videné (RPC)',
  :'i_seen' = 'OK' and (select count(*) from public.workout_log_comments where seen_at is not null) = 2, :'i_seen');
select pg_temp.try(:T2, $f$update public.workout_log_comments set body = 'Upravené' where exercise_key is null$f$) as i_upd \gset
select pg_temp.chk('legit: tréner upraví komentár, seen_at sa vynuluje (druhý ostane videný)',
  :'i_upd' = 'OK' and (select seen_at is null and body = 'Upravené' and updated_at >= created_at from public.workout_log_comments where exercise_key is null)
  and (select seen_at is not null from public.workout_log_comments where exercise_key = 'e1'), :'i_upd');
select pg_temp.chk('I: tréner nezmení kľúč cviku ani seen_at',
  pg_temp.try(:T2, $f$update public.workout_log_comments set exercise_key = 'zz'$f$) like 'ERR:%'
  and pg_temp.try(:T2, $f$update public.workout_log_comments set seen_at = now()$f$) like 'ERR:%');
select pg_temp.chk('I: komentár nezmení hodnoty klienta v workout_logs',
  (select note = 'oprava' and entries->0->'sets'->0->>'reps' = '9' from public.workout_logs where id = :'wlog'));
select pg_temp.try(:T2, $f$delete from public.workout_log_comments where exercise_key = 'e1'$f$) as i_del \gset
select pg_temp.chk('legit: tréner zmaže komentár ku cviku', :'i_del' = 'OK' and (select count(*) from public.workout_log_comments) = 1, :'i_del');
insert into public.clients (id, trainer_id, full_name) values ('66666666-0000-0000-0000-000000000006', :T2, 'Na zmazanie 2');
insert into public.workout_logs (id, client_id) values ('77777777-0000-0000-0000-000000000007', '66666666-0000-0000-0000-000000000006');
insert into public.workout_log_comments (workout_log_id, trainer_id, client_id, body)
  values ('77777777-0000-0000-0000-000000000007', :T2, '66666666-0000-0000-0000-000000000006', 'preč');
delete from public.clients where id = '66666666-0000-0000-0000-000000000006';
select pg_temp.chk('legit: zmazanie klienta kaskádou zmaže aj komentáre',
  not exists (select 1 from public.workout_log_comments where client_id = '66666666-0000-0000-0000-000000000006'));

-- ============================================================ C/E) rola, profil
select pg_temp.chk('11: používateľ si nezmení rolu (client → trainer)',
  pg_temp.try(:C, format('update public.profiles set role = ''trainer'' where id = %L', :C)) like 'ERR:%'
  and (select role from public.profiles where id = :C) = 'client');
select pg_temp.chk('11: používateľ si nezmení e-mail v profile',
  pg_temp.try(:C, format('update public.profiles set email = ''x@x.sk'' where id = %L', :C)) like 'ERR:%');
select pg_temp.chk('legit: používateľ si zmení meno',
  pg_temp.try(:C, format('update public.profiles set full_name = ''Nove Meno'' where id = %L', :C)) = 'OK');

-- ============================================================ D) lockout len cez service role
select pg_temp.chk('4: anon nevolá check_login_lockout', pg_temp.try(null, $s$select public.check_login_lockout('obet@x.sk', 5)$s$, 'anon') like 'ERR:%');
select pg_temp.chk('4: anon nevolá record_failed_login', pg_temp.try(null, $s$select public.record_failed_login('obet@x.sk')$s$, 'anon') like 'ERR:%');
select pg_temp.chk('4: anon nevolá clear_login_attempts', pg_temp.try(null, $s$select public.clear_login_attempts('obet@x.sk')$s$, 'anon') like 'ERR:%');
select pg_temp.chk('4: prihlásený nevolá lockout funkcie', pg_temp.try(:C, $s$select public.record_failed_login('obet@x.sk')$s$) like 'ERR:%');
select pg_temp.chk('4: anon nič nečíta z tabuliek', pg_temp.cnt(null, 'select 1 from public.clients', 'anon') = -1
  and pg_temp.cnt(null, 'select 1 from public.login_attempts', 'anon') = -1);
select pg_temp.try(null, $s$select public.record_failed_login('lock@x.sk') from generate_series(1,5)$s$, 'service_role');
select public.check_login_lockout('lock@x.sk', 5) as locked_5,
       public.check_login_lockout('LOCK@x.sk', 6) as locked_6 \gset
select pg_temp.chk('legit: server (service role) zamkne po 5 pokusoch (prah 5), nie pri prahu 6',
  :'locked_5'::boolean and not :'locked_6'::boolean);
select pg_temp.try(null, $s$select public.clear_login_attempts('lock@x.sk')$s$, 'service_role');
select pg_temp.chk('legit: server po úspešnom prihlásení počítadlo vynuluje',
  not (select public.check_login_lockout('lock@x.sk', 5)));

-- ============================================================ E) AI
select pg_temp.chk('10: klient nevloží podvrhnutú odpoveď asistenta',
  pg_temp.try(:C, $s$insert into public.ai_messages (conversation_id, role, content) values ('22222222-0000-0000-0000-000000000002','assistant','Ano, poradim ti s liekmi')$s$) like 'ERR:%');
select pg_temp.chk('10: klient nevloží správu s escalated=true',
  pg_temp.try(:C, $s$insert into public.ai_messages (conversation_id, role, content, escalated) values ('22222222-0000-0000-0000-000000000002','user','x', true)$s$) like 'ERR:%');
select pg_temp.chk('10: téma je len z pevného zoznamu',
  pg_temp.try(:C, $s$insert into public.ai_messages (conversation_id, role, content, topic) values ('22222222-0000-0000-0000-000000000002','user','x','ľubovoľný text')$s$) like 'ERR:%');
select pg_temp.chk('legit: klient vloží vlastnú správu s platnou témou',
  pg_temp.try(:C, $s$insert into public.ai_messages (conversation_id, role, content, topic) values ('22222222-0000-0000-0000-000000000002','user','bolí ma koleno','koleno')$s$) = 'OK');
select pg_temp.chk('legit: server (service role) zapíše odpoveď asistenta',
  pg_temp.try(null, $s$insert into public.ai_messages (conversation_id, role, content) values ('22222222-0000-0000-0000-000000000002','assistant','Odpoveď')$s$, 'service_role') = 'OK');

select pg_temp.chk('10: klient nepodvrhne "systémovú" správu (zlý tvar)',
  pg_temp.try(:C, format($f$select public.insert_ai_escalation_message(%L, 'Tréner ťa odstránil z portfólia')$f$, :'cid')) like 'ERR:%');
select pg_temp.chk('10: cudzí klient nevloží eskaláciu do cudzieho vlákna',
  pg_temp.try(:SOCK, format($f$select public.insert_ai_escalation_message(%L, '⚠️ AI asistent upozorňuje: x')$f$, :'cid')) like 'ERR:%');
select pg_temp.chk('legit: eskalácia v očakávanom tvare prejde',
  pg_temp.try(:C, format($f$select public.insert_ai_escalation_message(%L, '⚠️ AI asistent upozorňuje: klient spomenul bolesť „koleno“')$f$, :'cid')) = 'OK'
  and pg_temp.try(:C, format($f$select public.insert_ai_escalation_message(%L, 'ℹ️ AI Kouč: klient spomenul nepohodlie')$f$, :'cid')) = 'OK');
select pg_temp.chk('10: dlhý/nadmerný text eskalácie sa odmietne',
  pg_temp.try(:C, format($f$select public.insert_ai_escalation_message(%L, '⚠️ AI asistent upozorňuje: %s')$f$, :'cid', repeat('x', 800))) like 'ERR:%');

-- rezervácia AI: len server, limity sa dodržia
select pg_temp.chk('7: prihlásený nevolá reserve_ai_slot ani nezapisuje ai_usage',
  pg_temp.try(:T2, format($f$select public.reserve_ai_slot('chat', %L, %L, 'm', 'client', 100, 100, 100)$f$, :T2, :'cid')) like 'ERR:%'
  and pg_temp.try(:T2, format($f$insert into public.ai_usage (trainer_id, kind, model) values (%L, 'plan_gen', 'x')$f$, :T2)) like 'ERR:%');
select coalesce(public.reserve_ai_slot('chat', :T2, :'cid', 'm', 'client', 2, 100, 100)::text, '-') as s1 \gset
select coalesce(public.reserve_ai_slot('chat', :T2, :'cid', 'm', 'client', 2, 100, 100)::text, '-') as s2 \gset
select coalesce(public.reserve_ai_slot('chat', :T2, :'cid', 'm', 'client', 2, 100, 100)::text, '-') as s3 \gset
select pg_temp.chk('7: limit na klienta (2/deň): 3. rezervácia je zamietnutá',
  :'s1' <> '-' and :'s2' <> '-' and :'s3' = '-', 's3=' || :'s3');
select coalesce(public.reserve_ai_slot('plan_gen', :T2, null, 'm', 'trainer', 5, 5, 3)::text, '-') as g1 \gset
select coalesce(public.reserve_ai_slot('plan_gen', :T2, null, 'm', 'trainer', 5, 5, 3)::text, '-') as g2 \gset
select pg_temp.chk('7: globálny denný strop sa dodrží (strop 3, už použité 2 chat + 1 plan_gen)',
  :'g1' <> '-' and :'g2' = '-', 'g2=' || :'g2');
select public.finalize_ai_call(:'s1'::uuid, 10, 20);
select pg_temp.chk('legit: finalize zapíše tokeny',
  (select input_tokens = 10 and output_tokens = 20 from public.ai_usage where id = :'s1'::uuid));

-- ============================================================ F) súkromné poznámky trénera
select pg_temp.chk('8: tréner uloží súkromnú poznámku (nová tabuľka)',
  pg_temp.try(:T2, format($f$insert into public.trainer_private_notes (client_id, scope, trainer_id, notes) values (%L, 'client', %L, 'citlivá poznámka')$f$, :'cid', :T2)) = 'OK');
select pg_temp.chk('8: klient poznámku trénera nevidí', pg_temp.cnt(:C, 'select 1 from public.trainer_private_notes') = 0);
select pg_temp.chk('8: cudzí tréner poznámku nevidí', pg_temp.cnt(:T1, 'select 1 from public.trainer_private_notes') = 0);
select pg_temp.chk('8: do starých stĺpcov "notes" sa už zapisovať nedá',
  pg_temp.try(:T2, format('update public.nutrition_profiles set notes = ''x'' where client_id = %L', :'cid')) like 'ERR:%');

-- ============================================================ manuálny klient: kód z DB
select pg_temp.try(:T2, format('insert into public.clients (trainer_id, full_name) values (%L, ''Manualny'')', :T2)) as man_insert \gset
select pg_temp.chk('5: tréner vytvorí manuálneho klienta bez kódu — DB mu vygeneruje silný kód',
  :'man_insert' = 'OK' and (select invite_code ~ '^FP-[0-9A-F]{20}$' from public.clients where full_name = 'Manualny'),
  :'man_insert');
select pg_temp.chk('5: tréner nenastaví vlastný (slabý) kód pri vytváraní',
  pg_temp.try(:T2, format('insert into public.clients (trainer_id, full_name, invite_code) values (%L, ''X'', ''ABC-1234'')', :T2)) like 'ERR:%');
select pg_temp.chk('5: tréner nepriradí pri vytváraní cudzí user_id',
  pg_temp.try(:T2, format('insert into public.clients (trainer_id, full_name, user_id) values (%L, ''Y'', %L)', :T2, :C)) like 'ERR:%');

-- ============================================================ 5) bývalý tréner po odpojení
select invite_code as code_before_leave from public.clients where id = :'cid' \gset
select pg_temp.chk('legit: klient sa odpojí od trénera', pg_temp.try(:C, 'select public.leave_trainer()') = 'OK');
select invite_code <> :'code_before_leave' as rotated2, trainer_id is null as detached from public.clients where id = :'cid' \gset
select pg_temp.chk('5: kód sa po odpojení zmenil', :'rotated2'::boolean and :'detached'::boolean);
select pg_temp.chk('5: bývalý tréner sa starým kódom nevráti',
  pg_temp.try(:T2, format($f$select * from public.add_client_by_code(%L)$f$, :'code_before_leave')) like 'ERR:%'
  and pg_temp.try(:T2, format($f$select * from public.add_client_by_code(%L)$f$, :'ccode')) like 'ERR:%');
select pg_temp.chk('2/5: bývalý tréner už nečíta dáta odpojeného klienta',
  pg_temp.cnt(:T2, 'select 1 from public.nutrition_profiles') = 0
  and pg_temp.cnt(:T2, 'select 1 from public.workout_plans wp join public.clients c on c.id = wp.client_id where c.user_id is not null') = 0
  and pg_temp.cnt(:T2, 'select 1 from public.meal_plans') = 0);
select pg_temp.chk('legit: klient svoje dáta stále vidí po odpojení', pg_temp.cnt(:C, 'select 1 from public.nutrition_profiles') = 1);

-- ============================================================ 9) k-anonymita insightov
insert into auth.users (id, email, raw_user_meta_data)
  select gen_random_uuid(), 'k' || g || '@x.sk', '{"role":"client","full_name":"K"}'::jsonb from generate_series(1, 5) g;
do $$
declare r record; conv uuid; n int := 0;
begin
  for r in select c.id from public.clients c join auth.users u on u.id = c.user_id where u.email like 'k%@x.sk' loop
    n := n + 1;
    update public.clients set trainer_id = 'dddddddd-0000-0000-0000-00000000000d' where id = r.id;
    insert into public.ai_conversations (client_id) values (r.id) returning id into conv;
    insert into public.ai_messages (conversation_id, role, content, topic, created_at)
      values (conv, 'user', 'x', 'koleno', now() - interval '3 days');
    -- 5. klient píše téma "stres/úzkosť" len pred hodinou (nesmie sa započítať)
    insert into public.ai_messages (conversation_id, role, content, topic, created_at)
      values (conv, 'user', 'x', 'stres/úzkosť', now() - interval '1 hour');
  end loop;
end $$;
select pg_temp.chk('9: 5 klientov s rovnakou témou (staršou ako 24 h) sa zobrazí',
  (select count(*) from (select * from public.get_ai_topic_insights(7)) q) is not null
  and pg_temp.cnt(:T1, 'select 1 from public.get_ai_topic_insights(7) where topic = ''koleno''') = 1);
select pg_temp.chk('9: téma z posledných 24 hodín sa nezobrazí (proti sledovaniu v čase)',
  pg_temp.cnt(:T1, 'select 1 from public.get_ai_topic_insights(7) where topic = ''stres/úzkosť''') = 0);
select pg_temp.chk('9: úzke okno (1 deň) sa zaokrúhli na 7 — nedá sa použiť na sledovanie',
  pg_temp.cnt(:T1, 'select 1 from public.get_ai_topic_insights(1) where topic = ''koleno''') = 1);
delete from public.ai_messages where topic = 'koleno' and created_at < now() - interval '2 days'
  and conversation_id in (select id from public.ai_conversations order by created_at desc limit 1);
select pg_temp.chk('9: pod prahom 5 klientov sa téma neukáže',
  pg_temp.cnt(:T1, 'select 1 from public.get_ai_topic_insights(7) where topic = ''koleno''') = 0);

-- ============================================================ G) zaplavenie chatu
select id as cid2 from public.clients where user_id = :SOCK \gset
update public.clients set trainer_id = :T2 where id = :'cid2';
select count(*) filter (where pg_temp.try(:SOCK, format($f$insert into public.messages (client_id, sender, sender_id, body) values (%L, 'client', %L, 'spam')$f$, :'cid2', :SOCK)) = 'OK') as sent
from generate_series(1, 40) \gset
select pg_temp.chk('G: klient nepošle viac ako 30 správ za minútu', :'sent'::int = 30, 'sent=' || :'sent');

-- ============================================================ H2) aktívny tréningový plán (0056)
-- vlastný klient trénera T2, aby iné sekcie neovplyvnili výsledok
\set AP '''eeeeeeee-0000-0000-0000-00000000000e'''
insert into auth.users (id, email, raw_user_meta_data) values (:AP, 'ap@x.sk', '{"role":"client","full_name":"Aktivny Plan"}');
select id as apc from public.clients where user_id = :AP \gset
update public.clients set trainer_id = :T2 where id = :'apc';

insert into public.workout_plans (client_id, trainer_id, name, published) values (:'apc', :T2, 'A', true);
select id as pa from public.workout_plans where client_id = :'apc' and name = 'A' \gset
select pg_temp.chk('H2: prvý zverejnený plán sa stane aktívnym',
  (select active_plan_id from public.clients where id = :'apc') = :'pa'::uuid);

select pg_temp.try(:T2, format('insert into public.workout_plans (client_id, trainer_id, name, published) values (%L, %L, ''B'', false)', :'apc', :T2)) as ins_b \gset
select id as pb from public.workout_plans where client_id = :'apc' and name = 'B' \gset
select pg_temp.try(:T2, format('update public.workout_plans set published = true where id = %L', :'pb')) as pub_b \gset
select pg_temp.chk('H2: zverejnenie ďalšieho plánu trénerom neprebije aktívny',
  :'ins_b' = 'OK' and :'pub_b' = 'OK' and (select active_plan_id from public.clients where id = :'apc') = :'pa'::uuid,
  :'ins_b' || ' / ' || :'pub_b');

select pg_temp.try(:AP, format('insert into public.workout_plans (client_id, name) values (%L, ''O'')', :'apc')) as ins_o \gset
select id as po from public.workout_plans where client_id = :'apc' and name = 'O' \gset
select pg_temp.chk('H2: vlastný plán klienta neprebije aktívny',
  :'ins_o' = 'OK' and (select active_plan_id from public.clients where id = :'apc') = :'pa'::uuid, :'ins_o');

select pg_temp.try(:T2, format('select public.set_client_active_plan(%L, %L)', :'apc', :'pb')) as set_b \gset
select pg_temp.chk('H2: tréner nastaví klientovi aktívny plán',
  :'set_b' = 'OK' and (select active_plan_id from public.clients where id = :'apc') = :'pb'::uuid, :'set_b');

select pg_temp.chk('H2: cudzí tréner nenastaví aktívny plán',
  pg_temp.try(:T1, format('select public.set_client_active_plan(%L, %L)', :'apc', :'pa')) like 'ERR:%'
  and (select active_plan_id from public.clients where id = :'apc') = :'pb'::uuid);
select pg_temp.chk('H2: klient nevolá trénerovu RPC (len set_active_plan)',
  pg_temp.try(:AP, format('select public.set_client_active_plan(%L, %L)', :'apc', :'pa')) like 'ERR:%');
select pg_temp.chk('H2: anon nevolá set_client_active_plan',
  pg_temp.try(null, format('select public.set_client_active_plan(%L, %L)', :'apc', :'pa'), 'anon') like 'ERR:%');

insert into public.workout_plans (client_id, trainer_id, name, published) values (:'apc', :T2, 'D', false);
select id as pd from public.workout_plans where client_id = :'apc' and name = 'D' \gset
select pg_temp.chk('H2: koncept sa nedá nastaviť ako aktívny',
  pg_temp.try(:T2, format('select public.set_client_active_plan(%L, %L)', :'apc', :'pd')) like 'ERR:%');
select pg_temp.chk('H2: plán iného klienta sa nedá nastaviť ako aktívny',
  pg_temp.try(:T2, format('select public.set_client_active_plan(%L, (select id from public.workout_plans where client_id = %L limit 1))', :'apc', :'sock_cid')) like 'ERR:%');

-- bez platného aktívneho plánu nový plán pripne doterajší najnovší (to, čo Dnes ukazovala)
update public.clients set active_plan_id = null where id = :'apc';
insert into public.workout_plans (client_id, trainer_id, name, published) values (:'apc', :T2, 'N', true);
select pg_temp.chk('H2: bez aktívneho plánu sa pripne doterajší najnovší, nie nový',
  (select active_plan_id from public.clients where id = :'apc') = :'po'::uuid);
select pg_temp.try(:AP, format('select public.set_active_plan(%L)', :'pb')) as own_set \gset
select pg_temp.chk('H2: klient si aktívny plán prepne sám (set_active_plan)',
  :'own_set' = 'OK' and (select active_plan_id from public.clients where id = :'apc') = :'pb'::uuid,
  :'own_set' || ' active=' || coalesce((select active_plan_id::text from public.clients where id = :'apc'), 'null'));

-- ============================================================ H3) onboarding sprievodca raz (0057)
select pg_temp.try(:AP, 'select public.complete_onboarding_tour()') as tour_set \gset
select pg_temp.chk('H3: používateľ si zapíše „sprievodca videný“ (RPC)',
  :'tour_set' = 'OK' and (select tour_completed_at from public.profiles where id = :AP) is not null, :'tour_set');
select tour_completed_at as tour_first from public.profiles where id = :AP \gset
select pg_temp.try(:AP, 'select public.complete_onboarding_tour()') as tour_again \gset
select pg_temp.chk('H3: opakované volanie čas prvého videnia neprepíše',
  :'tour_again' = 'OK' and (select tour_completed_at from public.profiles where id = :AP) = :'tour_first'::timestamptz);
select pg_temp.chk('H3: RPC mení len vlastný profil',
  (select tour_completed_at from public.profiles where id = :T1) is null);
select pg_temp.chk('H3: anon nevolá complete_onboarding_tour',
  pg_temp.try(null, 'select public.complete_onboarding_tour()', 'anon') like 'ERR:%');

-- ============================================================ H4) jazyk v profile (0059)
select pg_temp.chk('H4: nový profil má predvolene slovenčinu',
  (select locale from public.profiles where id = :C) = 'sk');
select pg_temp.chk('H4: priamy update jazyka v profile je zamietnutý (len cez RPC)',
  pg_temp.try(:C, format('update public.profiles set locale = ''cs'' where id = %L', :C)) like 'ERR:%'
  and (select locale from public.profiles where id = :C) = 'sk');
select pg_temp.try(:C, $s$select public.set_my_locale('cs')$s$) as loc_set \gset
select pg_temp.chk('H4: používateľ si zmení jazyk cez set_my_locale',
  :'loc_set' = 'OK' and (select locale from public.profiles where id = :C) = 'cs', :'loc_set');
select pg_temp.chk('H4: set_my_locale mení len vlastný profil',
  (select locale from public.profiles where id = :T1) = 'sk');
select pg_temp.chk('H4: neplatný jazyk je zamietnutý',
  pg_temp.try(:C, $s$select public.set_my_locale('de')$s$) like 'ERR:%'
  and (select locale from public.profiles where id = :C) = 'cs');
select pg_temp.chk('H4: anon nevolá set_my_locale',
  pg_temp.try(null, $s$select public.set_my_locale('cs')$s$, 'anon') like 'ERR:%');

-- ============================================================ H5) história súhlasov s podmienkami (0065)
\set TA '''ffffffff-0000-0000-0000-00000000000f'''
insert into auth.users (id, email, raw_user_meta_data)
  values (:TA, 'terms@x.sk', '{"role":"trainer","full_name":"Suhlas","terms_version":"2026-09-22"}');
select pg_temp.chk('H5: registrácia so súhlasom zapíše záznam do histórie (signup)',
  (select count(*) from public.terms_acceptances where user_id = :TA and version = '2026-09-22' and source = 'signup' and email = 'terms@x.sk') = 1);
select pg_temp.try(:TA, $s$select public.accept_terms('2026-11-15')$s$) as ta_accept \gset
select pg_temp.chk('H5: súhlas s novou verziou pridá záznam a starý ostane',
  :'ta_accept' = 'OK'
  and (select count(*) from public.terms_acceptances where user_id = :TA) = 2
  and (select terms_version from public.profiles where id = :TA) = '2026-11-15', :'ta_accept');
select pg_temp.try(:TA, $s$select public.accept_terms('2026-11-15')$s$) as ta_again \gset
select pg_temp.chk('H5: opakovaný súhlas s tou istou verziou nepridá duplicitu',
  :'ta_again' = 'OK' and (select count(*) from public.terms_acceptances where user_id = :TA) = 2, :'ta_again');
select pg_temp.chk('H5: Google účet bez súhlasu nemá záznam v histórii',
  (select count(*) from public.terms_acceptances where user_id = :C) = 0);
select pg_temp.chk('H5: prihlásený používateľ nečíta históriu súhlasov (ani svoju)',
  pg_temp.try(:TA, 'select * from public.terms_acceptances') like 'ERR:%');
select pg_temp.chk('H5: prihlásený používateľ si históriu nezapíše ani nezmaže priamo',
  pg_temp.try(:TA, format($f$insert into public.terms_acceptances (user_id, version, source) values (%L, '2099-01-01', 'gate')$f$, :TA)) like 'ERR:%'
  and pg_temp.try(:TA, format('delete from public.terms_acceptances where user_id = %L', :TA)) like 'ERR:%'
  and (select count(*) from public.terms_acceptances where user_id = :TA) = 2);
select pg_temp.chk('H5: anon nečíta históriu súhlasov',
  pg_temp.try(null, 'select * from public.terms_acceptances', 'anon') like 'ERR:%');
delete from auth.users where id = :TA;
select pg_temp.chk('H5: po zmazaní účtu záznamy ostanú a majú account_deleted_at',
  (select count(*) from public.terms_acceptances where user_id = :TA and account_deleted_at is not null) = 2
  and not exists (select 1 from public.profiles where id = :TA));

-- ============================================================ H6) rola klienta po registrácii cez Google (0068)
\set GN '''abababab-0000-0000-0000-0000000000ab'''
\set GO '''cdcdcdcd-0000-0000-0000-0000000000cd'''
-- OAuth registrácia bez metadát → trigger dá rolu trainer
insert into auth.users (id, email) values (:GN, 'google-novy@x.sk');
insert into auth.users (id, email, created_at) values (:GO, 'google-stary@x.sk', now() - interval '1 hour');
select pg_temp.try(:GN, 'select public.claim_client_role()') as gn_claim \gset
select pg_temp.chk('H6: čerstvý účet z Google sa prepne na klienta',
  :'gn_claim' = 'OK' and (select role from public.profiles where id = :GN) = 'client', :'gn_claim');
select pg_temp.chk('H6: a dostane vlastný klientsky riadok s kódom',
  (select count(*) from public.clients where user_id = :GN and trainer_id is null and invite_code is not null) = 1);
select pg_temp.try(:GN, 'select public.claim_client_role()') as gn_again \gset
select pg_temp.chk('H6: opakované volanie klientom nič nepokazí (žiadny druhý riadok)',
  :'gn_again' = 'OK' and (select count(*) from public.clients where user_id = :GN) = 1, :'gn_again');
select pg_temp.try(:GO, 'select public.claim_client_role()') as go_claim \gset
select pg_temp.chk('H6: starší trénerský účet sa na klienta neprepne',
  :'go_claim' like 'ERR:%' and (select role from public.profiles where id = :GO) = 'trainer', :'go_claim');
select pg_temp.try(:T2, 'select public.claim_client_role()') as t2_claim \gset
select pg_temp.chk('H6: tréner s klientmi sa na klienta neprepne',
  :'t2_claim' like 'ERR:%' and (select role from public.profiles where id = :T2) = 'trainer', :'t2_claim');
select pg_temp.chk('H6: anon nevolá claim_client_role',
  pg_temp.try(null, 'select public.claim_client_role()', 'anon') like 'ERR:%');
select pg_temp.chk('H6: priamy update roly v profile ostáva zakázaný',
  pg_temp.try(:GN, format('update public.profiles set role = ''trainer'' where id = %L', :GN)) like 'ERR:%');
select pg_temp.chk('H6: … a rola sa nezmenila',
  (select role from public.profiles where id = :GN) = 'client');

-- ============================================================ H7) správy patria spolupráci, nie klientovi (0069)
-- Klient píše s trénerom A, odíde, pripojí sa k trénerovi B. B nesmie vidieť konverzáciu s A.
\set MA '''a7a7a7a7-0000-0000-0000-0000000000a7'''
\set MB '''b7b7b7b7-0000-0000-0000-0000000000b7'''
\set MK '''c7c7c7c7-0000-0000-0000-0000000000c7'''
insert into auth.users (id, email, raw_user_meta_data) values
  (:MA, 'msg-a@x.sk', '{"role":"trainer","full_name":"Trener A"}'),
  (:MB, 'msg-b@x.sk', '{"role":"trainer","full_name":"Trener B"}'),
  (:MK, 'msg-k@x.sk', '{"role":"client","full_name":"Klient K"}');
select id as mk_cid, invite_code as mk_code1 from public.clients where user_id = :MK \gset
select pg_temp.try(:MA, format($f$select * from public.add_client_by_code(%L)$f$, :'mk_code1')) as mk_attach_a \gset
select pg_temp.try(:MA, format($f$insert into public.messages (client_id, sender, sender_id, body) values (%L, 'trainer', %L, 'A: sukromna rada')$f$, :'mk_cid', :MA)) as mk_msg_a \gset
select pg_temp.try(:MK, format($f$insert into public.messages (client_id, sender, sender_id, body) values (%L, 'client', %L, 'K->A: moje zdravie')$f$, :'mk_cid', :MK)) as mk_msg_k1 \gset
select pg_temp.chk('H7: legit — klient píše s trénerom A',
  :'mk_attach_a' = 'OK' and :'mk_msg_a' = 'OK' and :'mk_msg_k1' = 'OK',
  :'mk_attach_a' || ' / ' || :'mk_msg_a' || ' / ' || :'mk_msg_k1');
select pg_temp.chk('H7: tréner A vidí svoju konverzáciu s klientom',
  pg_temp.cnt(:MA, format($f$select 1 from public.messages where client_id = %L and body in ('A: sukromna rada', 'K->A: moje zdravie')$f$, :'mk_cid')) = 2);
select pg_temp.try(:MK, 'select public.leave_trainer()') as mk_leave \gset
select invite_code as mk_code2 from public.clients where id = :'mk_cid' \gset
select pg_temp.try(:MB, format($f$select * from public.add_client_by_code(%L)$f$, :'mk_code2')) as mk_attach_b \gset
select pg_temp.try(:MB, format($f$insert into public.messages (client_id, sender, sender_id, body) values (%L, 'trainer', %L, 'B: vitaj')$f$, :'mk_cid', :MB)) as mk_msg_b \gset
select pg_temp.chk('H7: legit — klient odíde od A a pripojí sa k B',
  :'mk_leave' = 'OK' and :'mk_attach_b' = 'OK' and :'mk_msg_b' = 'OK',
  :'mk_leave' || ' / ' || :'mk_attach_b' || ' / ' || :'mk_msg_b');
select pg_temp.chk('H7: nový tréner B NEVIDÍ konverzáciu klienta s trénerom A',
  pg_temp.cnt(:MB, format($f$select 1 from public.messages where client_id = %L and body in ('A: sukromna rada', 'K->A: moje zdravie')$f$, :'mk_cid')) = 0);
select pg_temp.try(:MK, format($f$insert into public.messages (client_id, sender, sender_id, body, trainer_id) values (%L, 'client', %L, 'K->B: ahoj', %L)$f$, :'mk_cid', :MK, :MA)) as mk_msg_k2 \gset
select pg_temp.chk('H7: tréner B vidí svoju spoluprácu (svoju správu aj odpoveď klienta)',
  :'mk_msg_k2' = 'OK'
  and pg_temp.cnt(:MB, format($f$select 1 from public.messages where client_id = %L and body in ('B: vitaj', 'K->B: ahoj')$f$, :'mk_cid')) = 2, :'mk_msg_k2');
select pg_temp.chk('H7: trainer_id správy sa nedá podvrhnúť (nastaví ho DB podľa spolupráce)',
  (select trainer_id from public.messages where client_id = :'mk_cid' and body = 'K->B: ahoj') = :MB);
select pg_temp.chk('H7: bývalý tréner A už nevidí nič z vlákna',
  pg_temp.cnt(:MA, format('select 1 from public.messages where client_id = %L', :'mk_cid')) = 0);
select pg_temp.chk('H7: klient vidí celú svoju históriu (A aj B)',
  pg_temp.cnt(:MK, format($f$select 1 from public.messages where client_id = %L and body in ('A: sukromna rada', 'K->A: moje zdravie', 'B: vitaj')$f$, :'mk_cid')) = 3);
-- prečítanie: B nesmie označiť ako prečítanú správu klienta trénerovi A
update public.messages set read_at = null where client_id = :'mk_cid' and body = 'K->A: moje zdravie';
select pg_temp.try(:MB, format('select public.mark_messages_read(%L)', :'mk_cid')) as mk_read_b \gset
select pg_temp.chk('H7: tréner B neoznačí ako prečítanú správu, ktorá patrila A',
  :'mk_read_b' = 'OK'
  and (select read_at from public.messages where client_id = :'mk_cid' and body = 'K->A: moje zdravie') is null, :'mk_read_b');

-- ============================================================ I) termín trénera bez klienta (0097)
\set PA '''a9a9a9a9-0000-0000-0000-0000000000a9'''
\set PB '''b9b9b9b9-0000-0000-0000-0000000000b9'''
\set PK '''c9c9c9c9-0000-0000-0000-0000000000c9'''
\set PF '''d9d9d9d9-0000-0000-0000-0000000000d9'''
insert into auth.users (id, email, raw_user_meta_data) values
  (:PA, 'ap-a@x.sk', '{"role":"trainer","full_name":"Trener PA"}'),
  (:PB, 'ap-b@x.sk', '{"role":"trainer","full_name":"Trener PB"}'),
  (:PK, 'ap-k@x.sk', '{"role":"client","full_name":"Klient PA"}'),
  (:PF, 'ap-f@x.sk', '{"role":"client","full_name":"Klient PB"}');
select id as ap_cid, invite_code as ap_code from public.clients where user_id = :PK \gset
select id as ap_fid, invite_code as ap_fcode from public.clients where user_id = :PF \gset
select pg_temp.try(:PA, format($f$select * from public.add_client_by_code(%L)$f$, :'ap_code')) as ap_att_a \gset
select pg_temp.try(:PB, format($f$select * from public.add_client_by_code(%L)$f$, :'ap_fcode')) as ap_att_b \gset
select pg_temp.chk('APPT: legit — trénery pripoja svojich klientov', :'ap_att_a' = 'OK' and :'ap_att_b' = 'OK', :'ap_att_a' || ' / ' || :'ap_att_b');

select pg_temp.try(:PA, format($f$insert into public.appointments (id, trainer_id, client_id, title, starts_at) values ('99999999-0000-0000-0000-000000000001', %L, null, 'vlastna', now() + interval '1 day')$f$, :PA)) as ap_own_ins \gset
select pg_temp.chk('APPT: tréner vloží vlastnú udalosť bez klienta', :'ap_own_ins' = 'OK', :'ap_own_ins');
select pg_temp.try(:PA, format($f$insert into public.appointments (trainer_id, client_id, title, starts_at) values (%L, %L, 'klientsky', now() + interval '2 day')$f$, :PA, :'ap_cid')) as ap_cl_ins \gset
select pg_temp.chk('APPT: legit — termín s vlastným klientom ďalej funguje', :'ap_cl_ins' = 'OK', :'ap_cl_ins');
select pg_temp.chk('APPT: tréner vidí vlastnú udalosť',
  pg_temp.cnt(:PA, 'select 1 from public.appointments where client_id is null') = 1);
select pg_temp.chk('APPT: cudzí tréner udalosť bez klienta nevidí',
  pg_temp.cnt(:PB, 'select 1 from public.appointments') = 0);
select pg_temp.chk('APPT: klient nevidí udalosť bez klienta (vidí len svoj termín)',
  pg_temp.cnt(:PK, 'select 1 from public.appointments where client_id is null') = 0
  and pg_temp.cnt(:PK, 'select 1 from public.appointments') = 1);
select pg_temp.chk('APPT: cudzí klient nevidí nič',
  pg_temp.cnt(:PF, 'select 1 from public.appointments') = 0);
select pg_temp.try(:PB, $f$update public.appointments set title = 'hack' where id = '99999999-0000-0000-0000-000000000001'$f$) as ap_b_upd \gset
select pg_temp.try(:PB, $f$delete from public.appointments where id = '99999999-0000-0000-0000-000000000001'$f$) as ap_b_del \gset
select pg_temp.chk('APPT: cudzí tréner nezmení ani nezmaže cudziu udalosť (riadok ostane nedotknutý)',
  (select title from public.appointments where id = '99999999-0000-0000-0000-000000000001') = 'vlastna',
  :'ap_b_upd' || ' / ' || :'ap_b_del');
select pg_temp.chk('APPT: tréner nevloží termín s cudzím klientom',
  pg_temp.try(:PA, format($f$insert into public.appointments (trainer_id, client_id, title, starts_at) values (%L, %L, 'x', now())$f$, :PA, :'ap_fid')) like 'ERR:%');
select pg_temp.chk('APPT: tréner nevloží udalosť na meno iného trénera',
  pg_temp.try(:PB, format($f$insert into public.appointments (trainer_id, client_id, title, starts_at) values (%L, null, 'x', now())$f$, :PA)) like 'ERR:%');
select pg_temp.chk('APPT: tréner nepreradí vlastnú udalosť na cudzieho klienta',
  pg_temp.try(:PA, format($f$update public.appointments set client_id = %L where id = '99999999-0000-0000-0000-000000000001'$f$, :'ap_fid')) like 'ERR:%');
select pg_temp.chk('APPT: tréner prepne vlastnú udalosť na svojho klienta a späť na nikoho',
  pg_temp.try(:PA, format($f$update public.appointments set client_id = %L where id = '99999999-0000-0000-0000-000000000001'$f$, :'ap_cid')) = 'OK'
  and pg_temp.cnt(:PK, 'select 1 from public.appointments') = 2
  and pg_temp.try(:PA, $f$update public.appointments set client_id = null where id = '99999999-0000-0000-0000-000000000001'$f$) = 'OK'
  and pg_temp.cnt(:PK, 'select 1 from public.appointments') = 1);
select pg_temp.try(:PA, $f$delete from public.appointments where id = '99999999-0000-0000-0000-000000000001'$f$) as ap_del \gset
select pg_temp.chk('APPT: tréner vlastnú udalosť zmaže', :'ap_del' = 'OK'
  and (select count(*) from public.appointments where id = '99999999-0000-0000-0000-000000000001') = 0, :'ap_del');

-- ============================================================ J) fotka pozvánky (0098)
insert into public.trainer_branding (trainer_id, invite_slug) values (:PA, 'a1a1a1a1a1a1a1a1a1a1');
select pg_temp.try(:PA, format($f$update public.trainer_branding set invite_photo_path = %L where trainer_id = %L$f$, 'b9b9b9b9-0000-0000-0000-0000000000b9/invite-11111111-1111-4111-8111-111111111111.webp', :PA), 'service_role') as ip_foreign \gset
select pg_temp.chk('INVITE-FOTO: cesta do cudzieho priečinka sa odmietne (CHECK)', :'ip_foreign' like 'ERR:%', :'ip_foreign');
select pg_temp.try(:PA, format($f$update public.trainer_branding set invite_photo_path = %L where trainer_id = %L$f$, 'a9a9a9a9-0000-0000-0000-0000000000a9/photo-11111111-1111-4111-8111-111111111111.webp', :PA), 'service_role') as ip_kind \gset
select pg_temp.chk('INVITE-FOTO: cesta so zlým druhom (photo-) sa odmietne', :'ip_kind' like 'ERR:%', :'ip_kind');
select pg_temp.try(:PA, format($f$update public.trainer_branding set invite_photo_path = %L where trainer_id = %L$f$, 'a9a9a9a9-0000-0000-0000-0000000000a9/invite-../x.webp', :PA), 'service_role') as ip_trav \gset
select pg_temp.chk('INVITE-FOTO: cesta s prechodom adresárov sa odmietne', :'ip_trav' like 'ERR:%', :'ip_trav');
select pg_temp.try(:PA, format($f$update public.trainer_branding set invite_photo_path = %L where trainer_id = %L$f$, 'a9a9a9a9-0000-0000-0000-0000000000a9/invite-11111111-1111-4111-8111-111111111111.webp', :PA), 'service_role') as ip_own \gset
select pg_temp.chk('INVITE-FOTO: legit — vlastná cesta invite-<uuid>.webp prejde', :'ip_own' = 'OK'
  and (select invite_photo_path from public.trainer_branding where trainer_id = :PA) like 'a9a9a9a9-0000-0000-0000-0000000000a9/invite-%', :'ip_own');
select pg_temp.chk('INVITE-FOTO: get_invite_branding — oprávnenia nezmenené (len service_role)',
  not has_function_privilege('anon', 'public.get_invite_branding(text)', 'execute')
  and not has_function_privilege('authenticated', 'public.get_invite_branding(text)', 'execute')
  and has_function_privilege('service_role', 'public.get_invite_branding(text)', 'execute'));
select pg_temp.chk('INVITE-FOTO: get_invite_branding vracia pôvodné stĺpce aj invite_photo_path (len pridanie)',
  pg_get_function_result('public.get_invite_branding(text)'::regprocedure)
      = 'TABLE(brand_name text, welcome_text text, accent_color text, logo_path text, photo_path text, invite_photo_path text)');
select pg_temp.try(:PA, $f$select * from public.get_invite_branding('a1a1a1a1a1a1a1a1a1a1')$f$, 'authenticated') as ip_rpc_auth \gset
select pg_temp.try(:PA, $f$select * from public.get_invite_branding('a1a1a1a1a1a1a1a1a1a1')$f$, 'anon') as ip_rpc_anon \gset
select pg_temp.chk('INVITE-FOTO: anon ani prihlásený nezavolá get_invite_branding', :'ip_rpc_auth' like 'ERR:%' and :'ip_rpc_anon' like 'ERR:%', :'ip_rpc_auth' || ' / ' || :'ip_rpc_anon');
select pg_temp.try(:PA, $f$select * from public.get_invite_branding('a1a1a1a1a1a1a1a1a1a1')$f$, 'service_role') as ip_rpc_srv \gset
select pg_temp.chk('INVITE-FOTO: legit — service_role zavolá RPC', :'ip_rpc_srv' = 'OK', :'ip_rpc_srv');

-- ============================================================ výsledok
\echo
\echo ===== VÝSLEDKY =====
select case when ok then 'PASS' else 'FAIL' end as stav, name, case when ok then '' else detail end as detail from results order by ok, name;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from results \gset
\echo Prešlo :passed, zlyhalo :failed
do $$ begin if (select count(*) from results where not ok) > 0 then raise exception 'BEZPEČNOSTNÝ REGRESNÝ TEST ZLYHAL'; end if; end $$;
