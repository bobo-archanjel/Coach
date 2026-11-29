-- FitPilot — verejná stránka trénera pre VŠETKY aktívne tarify (feature/template). Idempotentné.
-- Spustiť v Supabase Dashboard → SQL Editor → New query → vložiť celý súbor → Run.
-- Predpokladá 0083 (verejná stránka, záujemcovia), 0090 (template) a 0091 (palette, page_accent, featured).
-- Neupravuje už nasadené migrácie, len ich funkcie prepisuje cez create or replace.
-- Appka funguje aj PRED spustením: kým sa migrácia nespustí, SQL vracia stránku len trénerom s Business,
-- Starter/Pro dostanú 404 ako doteraz (nastavenia im stránku už dovolia upraviť, ale nebude verejná).
-- Po spustení sa stránky Starter/Pro trénerov zverejnia podľa ich uloženého „Zverejnená“.
--
-- Čo sa mení (rozhodnutie majiteľa):
--  * Stránku (/t/<handle>, subdoména, formulár záujemcu, sitemap) má KAŽDÝ tréner s aktívnou tarifou
--    (billing_effective_tier(...) is not null: Starter, Pro, Business; skúška, platené aj komped).
--    Bez aktívnej tarifu (read-only, expirované) ostáva rovnaké 404 ako doteraz.
--  * Business: všetky šablóny, palety, vlastná farba tlačidiel, logo, farba značky a názov značky — bez zmeny.
--  * Starter a Pro: stránka sa vždy vykreslí ako šablóna „klasik“ s predvolenou paletou „ocean“ (rovnaká hodnota ako
--    DEFAULT v 0091 a DEFAULT_PALETTE v lib/publicPage/palettes.ts), bez vlastnej farby tlačidiel, bez loga a farby
--    značky; zobrazované meno je profiles.full_name, nie brand_name. Fotka trénera (photo_path) je pre všetkých.
--  * Uložené hodnoty template / palette / page_accent / brand_name sa NEPREPISUJÚ — pri prechode z Business na
--    nižšiu tarifu sa len inak vykreslia, po návrate na Business sa obnovia samy.
--  * Pribúda pole 'page_tier' (starter | pro | business) v odpovedi get_public_trainer_page: aplikácia z neho
--    robí druhú vrstvu obrany (lib/publicPage/visibility.ts → applyTierLook). Funkciu volá len server (service_role).
--
-- Čo sa NEMENÍ (zámerne), kontrola každého miesta s 'business':
--  * RLS zápisu do trainer_public_profiles / trainer_services / trainer_gallery / trainer_testimonials (0083) a do
--    trainer_branding (0075) nikdy tarifu Business nekontrolovali — len vlastný riadok + my_trainer_can_write()
--    (= aktívna tarifa, nie read-only). Preto netreba nové politiky; tarifu pre vzhľad a značku dopĺňa server action.
--  * Bucket `branding`: žiadna politika na storage.objects, zápis výhradne cez service role v server action
--    (veľkosť, magic bytes, sharp re-encode, image/webp ≤ 1 MB, cesta s UUID priečinka trénera). Netreba zmenu.
--  * branding_visible_to_me() a get_invite_branding() (0075) ostávajú len pre Business: značka v portáli klienta
--    a pozvánka /pozvanka/<odkaz> sú funkcie Business, nie verejná stránka.
--  * reserve_lead_submit(), purge_old_leads(), politiky trainer_leads: tarifu nekontrolovali, bez zmeny
--    (rate limity záujemcov, GDPR mazanie a „žiadny INSERT pre klienta“ ostávajú).

-- ============================================================
--  1) verejné čítanie stránky (len service_role, publikované + aktívna tarifa)
-- ============================================================
-- Rovnaký podpis a rovnaké polia ako 0091, plus 'page_tier'. Nepublikované / neexistujúce / bez aktívnej tarify
-- = žiadny riadok (NULL), nedá sa rozlíšiť. Zrkadlo: lib/publicPage/visibility.ts (isPageVisible, applyTierLook).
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
    'page_tier', bt.tier,
    -- Starter/Pro: vždy Klasik s predvolenou paletou a bez vlastnej farby (uložené hodnoty ostávajú v tabuľke)
    'template', case when bt.tier = 'business' then p.template else 'klasik' end,
    'palette', case when bt.tier = 'business' then p.palette else 'ocean' end,
    'page_accent', case when bt.tier = 'business' then p.page_accent else null end,
    -- Starter/Pro: meno z profilu, nie názov značky
    'display_name', case
      when bt.tier = 'business' then coalesce(nullif(b.brand_name, ''), pr.full_name, '')
      else coalesce(pr.full_name, '')
    end,
    -- logo a farba značky len Business; fotka trénera všetci
    'accent_color', case when bt.tier = 'business' then b.accent_color else null end,
    'logo_path', case when bt.tier = 'business' then b.logo_path else null end,
    'logo_dark_path', case when bt.tier = 'business' then b.logo_dark_path else null end,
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
  cross join lateral (select public.billing_effective_tier(p.trainer_id) as tier) bt
  where p_handle ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    and p.handle = lower(p_handle)
    and p.published
    and bt.tier is not null
  limit 1;
$$;

revoke execute on function public.get_public_trainer_page(text) from public, anon, authenticated;
grant execute on function public.get_public_trainer_page(text) to service_role;

-- ============================================================
--  2) komu patrí viditeľná stránka (zápis záujemcu) — aktívna tarifa namiesto Business
-- ============================================================
create or replace function public.get_public_trainer_target(p_handle text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select p.trainer_id
  from public.trainer_public_profiles p
  where p_handle ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    and p.handle = lower(p_handle)
    and p.published
    and public.billing_effective_tier(p.trainer_id) is not null
  limit 1;
$$;

revoke execute on function public.get_public_trainer_target(text) from public, anon, authenticated;
grant execute on function public.get_public_trainer_target(text) to service_role;

-- ============================================================
--  3) zoznam viditeľných stránok pre sitemap — aktívna tarifa namiesto Business
-- ============================================================
create or replace function public.list_public_trainer_pages()
returns table (handle text, updated_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select p.handle, p.updated_at
  from public.trainer_public_profiles p
  where p.published
    and public.billing_effective_tier(p.trainer_id) is not null
  order by p.updated_at desc
  limit 5000;
$$;

revoke execute on function public.list_public_trainer_pages() from public, anon, authenticated;
grant execute on function public.list_public_trainer_pages() to service_role;
