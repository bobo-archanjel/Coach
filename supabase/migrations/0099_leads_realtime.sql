-- FitPilot — 0099: nový záujemca z verejnej stránky sa trénerovi ukáže vo zvončeku hneď (feature/zvoncek-zaujemcovia).
-- Spustiť v Supabase Dashboard → SQL Editor → New query → vložiť celý súbor → Run.
-- Predpokladá 0083 (trainer_leads a jej RLS). Idempotentné.
--
-- Zvonček trénera (app/dashboard/NotificationBell.tsx) počúva Supabase Realtime: dovtedy len nové správy od klientov,
-- záujemcov dopočítal až pri obnovení (návrat do okna, každých 5 min). Pridaním trainer_leads do publikácie
-- supabase_realtime dostane okamžitý signál aj pri novom záujemcovi (a zmene stavu z iného zariadenia).
--
-- Bezpečnosť: postgres_changes vyhodnocuje SELECT RLS tabuľky za pripojeného používateľa (leads_select_own, 0083),
-- takže tréner cez kanál nikdy nedostane cudzieho záujemcu — rovnako ako pri messages (0033). Zvonček z udalosti
-- nič nečíta, len si znova načíta počty. Granty ani politiky sa nemenia.
-- Bez tejto migrácie appka funguje ako doteraz (odber neexistujúcej publikácie tabuľky nič nepošle).

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'trainer_leads'
  ) then
    alter publication supabase_realtime add table public.trainer_leads;
  end if;
end $$;
