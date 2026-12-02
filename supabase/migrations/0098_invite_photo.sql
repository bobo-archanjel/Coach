-- FitPilot — vlastná fotka pozvánky trénera (feature/znacka-pozvanka-nahlad). Idempotentné.
-- Spustiť v Supabase Dashboard → SQL Editor → New query → vložiť celý súbor → Run.
-- Nadväzuje na 0075_branding.sql (neupravovať). Spustiť PRED nasadením kódu, ktorý fotku ukladá
-- (kód má poistku — kým migrácia nebehla, pozvánka ukáže len logo/názov a nahrávanie fotky vráti
-- vľúdnu hlášku „dostupné po aktualizácii databázy“; ostatné údaje značky sa nestratia).
--
-- Čo sa mení:
--  * trainer_branding.invite_photo_path — fotka na pozvánke /pozvanka/<odkaz>, nahrávaná v Nastaveniach →
--    Moja značka. Je NEZÁVISLÁ od photo_path (fotka verejnej stránky) — pozvánka ju nikdy nenahrádza
--    fotkou zo stránky (tréner nemusí mať stránku). Verejná stránka ďalej používa len photo_path.
--  * get_invite_branding(p_slug) vracia navyše invite_photo_path. Pôvodné stĺpce (vrátane photo_path)
--    ostávajú, aby starší kód bežiaci nad rovnakou databázou fungoval ďalej (zmena je len pridanie).
--
-- Bezpečnosť: rovnaký vzor ako photo_path v 0075 — cesta má pevný tvar `<trainer_id>/invite-<uuid>.webp`
-- a vedie len do priečinka vlastného trénera (CHECK). Zápis do úložiska výhradne cez service role
-- (bucket `branding` nemá politiky zápisu), RLS riadku sa nemení. Funkcia ostáva volateľná iba
-- z service role (revoke/grant rovnaké ako v 0075).

begin;

-- ============================================================
--  1) stĺpec + CHECK (alter table ... add constraint nemá "if not exists" → drop/add)
-- ============================================================
alter table public.trainer_branding add column if not exists invite_photo_path text;

alter table public.trainer_branding drop constraint if exists trainer_branding_invite_photo_path_check;
alter table public.trainer_branding add constraint trainer_branding_invite_photo_path_check check (
  invite_photo_path is null
  or (invite_photo_path ~ '^[0-9a-f-]{36}/invite-[0-9a-f-]{36}\.webp$' and invite_photo_path like trainer_id::text || '/invite-%')
);

-- ============================================================
--  2) RPC pre pozývaciu stránku — navyše invite_photo_path (zmena návratového typu = drop + create)
-- ============================================================
drop function if exists public.get_invite_branding(text);

create function public.get_invite_branding(p_slug text)
returns table (
  brand_name text,
  welcome_text text,
  accent_color text,
  logo_path text,
  photo_path text,
  invite_photo_path text
)
language sql
stable
security definer
set search_path = public
as $$
  select b.brand_name, b.welcome_text, b.accent_color, b.logo_path, b.photo_path, b.invite_photo_path
  from public.trainer_branding b
  where p_slug ~ '^[a-f0-9]{20}$'
    and b.invite_slug = p_slug
    and public.billing_effective_tier(b.trainer_id) = 'business'
  limit 1;
$$;

revoke execute on function public.get_invite_branding(text) from public, anon, authenticated;
grant execute on function public.get_invite_branding(text) to service_role;

commit;
