-- FitPilot — farby verejnej stránky, zvýraznená služba a vybraná služba záujemcu (feature/stranka-sablony). Idempotentné.
-- Spustiť v Supabase Dashboard → SQL Editor → New query → vložiť celý súbor → Run.
-- Predpokladá 0083 (tabuľky verejnej stránky, záujemcovia, get_public_trainer_page) a 0090 (šablóna stránky).
-- Appka funguje aj PRED spustením: bez stĺpcov sa použije paleta „ocean“ bez vlastnej farby, služby nemajú
-- zvýraznenie, záujemca sa uloží bez vybranej služby a nastavenia ukážu hlášku, že farby budú dostupné
-- po aktualizácii databázy (uloženie šablóny aj stránky funguje ďalej).
--
-- Čo pribúda:
--  1. trainer_public_profiles.palette — farebná paleta stránky (ocean | aurora | sunset | forest | berry | sand |
--     midnight | neon), predvolene ocean. Zatiaľ ju používa šablóna Klasik; nezávisí od farby značky trénera.
--  2. trainer_public_profiles.page_accent — voliteľná vlastná farba tlačidiel stránky (#rrggbb, malé písmená),
--     null = farba palety. Nie je to trainer_branding.accent_color (farba značky v appke klienta).
--     Zápis oboch ide cez existujúce RLS (vlastný riadok, 0083).
--  3. trainer_services.featured — služba „Najobľúbenejšia“. Najviac jednu zvýraznenú drží aplikácia (validácia
--     pri uložení), nie unikátny index: služby sa ukladajú upsertom podľa pozície a pri presune zvýraznenia
--     z jednej služby na druhú by index narazil.
--  4. trainer_leads.service_name — služba, ktorú záujemca vybral vo formulári (kópia názvu, max. 60 znakov ako
--     názov služby; id služieb nie sú stále). Vkladá ju len server (service role) po overení, že taká služba
--     existuje. Tréner ju nemení: column grant na update (status, notes, status_changed_at, invited_at) z 0083
--     ostáva bez zmeny, čítanie pokrýva existujúci grant select + RLS.
--  5. get_public_trainer_page() vracia navyše 'palette', 'page_accent' a pri službe 'featured'
--     (zvyšok je bez zmeny oproti 0090).

alter table public.trainer_public_profiles
  add column if not exists palette text not null default 'ocean';

alter table public.trainer_public_profiles drop constraint if exists trainer_public_profiles_palette_check;
alter table public.trainer_public_profiles
  add constraint trainer_public_profiles_palette_check
  check (palette in ('ocean', 'aurora', 'sunset', 'forest', 'berry', 'sand', 'midnight', 'neon'));

alter table public.trainer_public_profiles
  add column if not exists page_accent text;

alter table public.trainer_public_profiles drop constraint if exists trainer_public_profiles_page_accent_check;
alter table public.trainer_public_profiles
  add constraint trainer_public_profiles_page_accent_check
  check (page_accent is null or page_accent ~ '^#[0-9a-f]{6}$');

alter table public.trainer_services
  add column if not exists featured boolean not null default false;

alter table public.trainer_leads
  add column if not exists service_name text not null default '';

alter table public.trainer_leads drop constraint if exists trainer_leads_service_name_check;
alter table public.trainer_leads
  add constraint trainer_leads_service_name_check
  check (char_length(service_name) <= 60);

create or replace function public.get_public_trainer_page(p_handle text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'handle', p.handle,
    'headline', p.headline,
    'bio', p.bio,
    'location', p.location,
    'online', p.online,
    'specializations', to_jsonb(p.specializations),
    'socials', p.socials,
    'updated_at', p.updated_at,
    'template', p.template,
    'palette', p.palette,
    'page_accent', p.page_accent,
    'display_name', coalesce(nullif(b.brand_name, ''), pr.full_name, ''),
    'accent_color', b.accent_color,
    'logo_path', b.logo_path,
    'logo_dark_path', b.logo_dark_path,
    'photo_path', b.photo_path,
    'services', coalesce((
      select jsonb_agg(jsonb_build_object('name', s.name, 'description', s.description, 'price_text', s.price_text, 'featured', s.featured) order by s.position)
      from public.trainer_services s where s.trainer_id = p.trainer_id
    ), '[]'::jsonb),
    'gallery', coalesce((
      select jsonb_agg(g.path order by g.position)
      from public.trainer_gallery g where g.trainer_id = p.trainer_id
    ), '[]'::jsonb),
    'testimonials', coalesce((
      select jsonb_agg(jsonb_build_object('author', t.author, 'body', t.body) order by t.position)
      from public.trainer_testimonials t where t.trainer_id = p.trainer_id
    ), '[]'::jsonb)
  )
  from public.trainer_public_profiles p
  join public.profiles pr on pr.id = p.trainer_id
  left join public.trainer_branding b on b.trainer_id = p.trainer_id
  where p_handle ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    and p.handle = lower(p_handle)
    and p.published
    and public.billing_effective_tier(p.trainer_id) = 'business'
  limit 1;
$$;

revoke execute on function public.get_public_trainer_page(text) from public, anon, authenticated;
grant execute on function public.get_public_trainer_page(text) to service_role;
