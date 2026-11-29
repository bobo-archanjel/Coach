-- FitPilot — Recepty (fáza 2): knižnica FitPilot (hotové recepty pre každého trénera) + import receptu. Idempotentné.
-- Spustiť v Supabase Dashboard → SQL Editor → New query → vložiť celý súbor → Run.
-- VYŽADUJE migráciu 0094_recipes.sql (tabuľka recipes, my_trainer_has_recipes()) — najprv spusti tú.
-- Predpokladá aj import základných potravín (scripts/import-staples.mjs --apply, riadky foods s external_id
-- 'ciqual:<kód>' a 'fitpilot:<id>'), z ktorých sa skladajú suroviny hotových receptov (viď SEED nižšie).
-- Appka funguje aj PRED spustením: kým stĺpce z tejto migrácie neexistujú, záložka „Knižnica FitPilot“ ukáže
-- hlášku „pripravujeme“, import receptu to oznámi a „Moje recepty“ ostanú bez zmeny.
--
-- Čo to je:
--  1) GLOBÁLNE recepty (trainer_id IS NULL) — knižnica FitPilot, ~60 receptov napísaných pre FitPilot. Tréner ich len
--     číta; tlačidlo „Pridať k mojim“ skopíruje riadok medzi jeho vlastné recepty (server action; recept sa po
--     skopírovaní dá upravovať a vkladať do jedálničkov ako každý iný vlastný). Jedálničky teda odkazujú VÝHRADNE
--     na vlastné recepty trénera, nikdy na globálne — politika klienta z 0094 ostáva nezmenená.
--  2) texty v češtine (name_cs, description_cs, instructions_cs, tags_cs) — rovnaký vzor ako foods.name_cs (0064):
--     NULL = použi slovenský text.
--  3) external_id — stabilný kľúč globálneho receptu ('fitpilot:<id>') pre idempotentný seed (ON CONFLICT).
--  4) copied_from — z ktorého globálneho receptu vznikla kópia („Už máš v receptoch“); po zmazaní originálu sa vynuluje.
--  5) source_url — odkaz na pôvodnú stránku pri importovanom recepte (zobrazí sa ako „Zdroj: doména“).
--  6) ai_usage.kind rozšírené o 'recipe_import' (denný limit AI importu receptov, lib/ai/rateLimit.ts).
--
-- Bezpečnosť (RLS) — overené úvahou nad politikami:
--  * SELECT globálnych riadkov: nová politika recipes_select_library — prihlásený používateľ s funkciou Recepty
--    (my_trainer_has_recipes(), t. j. Pro/Business tréner); klient trénera nemá tarifu → funkcia vráti false.
--  * Zápis do globálnych riadkov cez API NEMOŽNÝ: politiky insert/update/delete z 0094 vyžadujú auth.uid() = trainer_id,
--    pričom pre trainer_id IS NULL je výraz NULL (nie true) → riadok sa nezapíše ani nezmaže. Seed beží ako vlastník
--    databázy (SQL Editor), RLS sa naň nevzťahuje.
--  * Politika klienta z 0094 (recipes_select_my_client) spája c.trainer_id = recipes.trainer_id; NULL sa nikdy nerovná,
--    takže globálne riadky klient NEVIDÍ (ani cez „zdieľané“, visible_to_clients je pri nich false).
--  * insert/update politiky sú tu prepísané len o podmienku external_id IS NULL: tréner si nesmie založiť riadok
--    s external_id (kľúč patrí globálnym receptom a seed by ho inak prepísal).
--
-- SEED: recepty sú generované skriptom scripts/build-recipe-library.mjs z data/recipe-library/*.json (čistý Node,
-- nesiaha do DB). Po úprave dát: `node scripts/build-recipe-library.mjs` prepíše blok medzi značkami SEED nižšie.
-- Suroviny sa hľadajú podľa foods.external_id pri spustení migrácie; ak ktorákoľvek potravina receptu v DB chýba,
-- CELÝ recept sa preskočí (žiadne polovičaté recepty) a na konci sa vypíše upozornenie (NOTICE) s počtom
-- preskočených. Po doplnení potravín (import-staples) stačí migráciu spustiť znova — seed je idempotentný.

-- ============================================================
--  1) stĺpce a obmedzenia
-- ============================================================
alter table public.recipes alter column trainer_id drop not null;

alter table public.recipes add column if not exists name_cs text;
alter table public.recipes add column if not exists description_cs text;
alter table public.recipes add column if not exists instructions_cs text;
alter table public.recipes add column if not exists tags_cs text[];
alter table public.recipes add column if not exists external_id text;
alter table public.recipes add column if not exists source_url text;
alter table public.recipes add column if not exists copied_from uuid references public.recipes (id) on delete set null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'recipes_global_needs_external_id' and conrelid = 'public.recipes'::regclass) then
    -- riadok bez trénera je globálny recept a musí mať stabilný kľúč
    alter table public.recipes add constraint recipes_global_needs_external_id check (trainer_id is not null or external_id is not null);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'recipes_cs_texts_check' and conrelid = 'public.recipes'::regclass) then
    alter table public.recipes add constraint recipes_cs_texts_check check (
      (name_cs is null or char_length(btrim(name_cs)) between 1 and 120)
      and (description_cs is null or char_length(description_cs) <= 2000)
      and (instructions_cs is null or char_length(instructions_cs) <= 10000)
      and (tags_cs is null or coalesce(array_length(tags_cs, 1), 0) <= 10)
    );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'recipes_source_url_check' and conrelid = 'public.recipes'::regclass) then
    alter table public.recipes add constraint recipes_source_url_check check (
      source_url is null or (char_length(source_url) <= 500 and source_url ~* '^https?://')
    );
  end if;
end $$;

-- jedinečný kľúč globálnych receptov (NULL sa môže opakovať — vlastné recepty trénerov external_id nemajú)
create unique index if not exists recipes_external_id_key on public.recipes (external_id);
create index if not exists recipes_trainer_copied_from_idx on public.recipes (trainer_id, copied_from);
create index if not exists recipes_library_idx on public.recipes (lower(name)) where trainer_id is null;

-- ============================================================
--  2) RLS
-- ============================================================
-- čítanie globálnych receptov: len tréner s funkciou Recepty (Pro/Business)
drop policy if exists "recipes_select_library" on public.recipes;
create policy "recipes_select_library"
  on public.recipes for select
  to authenticated
  using (trainer_id is null and public.my_trainer_has_recipes());

-- zápis vlastných receptov ako v 0094, navyše external_id musí ostať NULL (kľúč patrí globálnym receptom)
drop policy if exists "recipes_insert_own_trainer" on public.recipes;
create policy "recipes_insert_own_trainer"
  on public.recipes for insert
  to authenticated
  with check (auth.uid() = trainer_id and external_id is null and public.my_trainer_can_write() and public.my_trainer_has_recipes());

drop policy if exists "recipes_update_own_trainer" on public.recipes;
create policy "recipes_update_own_trainer"
  on public.recipes for update
  to authenticated
  using (auth.uid() = trainer_id)
  with check (auth.uid() = trainer_id and external_id is null and public.my_trainer_can_write() and public.my_trainer_has_recipes());

-- ============================================================
--  3) AI import receptov: nový druh záznamu v ai_usage (denný limit na trénera)
-- ============================================================
alter table public.ai_usage drop constraint if exists ai_usage_kind_check;
alter table public.ai_usage
  add constraint ai_usage_kind_check
  check (kind in ('plan_gen', 'meal_gen', 'progress_summary', 'roster_summary', 'chat', 'recipe_import'));

-- ============================================================
--  4) SEED knižnice FitPilot (generované: node scripts/build-recipe-library.mjs)
-- ============================================================
-- >>> SEED (generované, neupravuj ručne) >>>
with
  hdr (ext_id, name, name_cs, description, description_cs, instructions, instructions_cs, servings, prep_minutes, tags, tags_cs, meal_slots) as (
    values
    ('fitpilot:ovsena-kasa-banan-arasidy', 'Ovsená kaša s banánom a arašidovým maslom', 'Ovesná kaše s banánem a arašídovým máslem', 'Sýta klasika na rýchle raňajky, ktorá dá energiu na celé dopoludnie.', 'Sytá klasika na rychlou snídani, která dodá energii na celé dopoledne.', array_to_string(array['Vločky zalej mliekom a za stáleho miešania var 4–5 minút do zhustnutia.', 'Banán nakrájaj na kolieska a polovicu vmiešaj do kaše.', 'Kašu daj do misky, navrch pridaj zvyšný banán a lyžicu arašidového masla.']::text[], chr(10)), array_to_string(array['Vločky zalij mlékem a za stálého míchání vař 4–5 minut do zhoustnutí.', 'Banán nakrájej na kolečka a polovinu vmíchej do kaše.', 'Kaši dej do misky, navrch přidej zbylý banán a lžíci arašídového másla.']::text[], chr(10)), 1, 10, array['rýchle', 'vegetariánske']::text[], array['rychlé', 'vegetariánské']::text[], array['ranajky']::text[]),
    ('fitpilot:proteinova-ovsena-kasa-tvaroh', 'Proteínová ovsená kaša s tvarohom a malinami', 'Proteinová ovesná kaše s tvarohem a malinami', 'Kaša s vmiešaným tvarohom má o polovicu viac bielkovín než bežná.', 'Kaše s vmíchaným tvarohem má o polovinu víc bílkovin než obyčejná.', array_to_string(array['Vločky uvar v odtučnenom mlieku do mäkka.', 'Kašu stiahni z ohňa a vmiešaj odtučnený tvaroh, nech sa zjemní.', 'Podávaj s čerstvými malinami a lyžičkou medu.']::text[], chr(10)), array_to_string(array['Vločky uvař v odtučněném mléce doměkka.', 'Kaši stáhni z ohně a vmíchej odtučněný tvaroh, aby se zjemnila.', 'Podávej s čerstvými malinami a lžičkou medu.']::text[], chr(10)), 1, 10, array['vysoký proteín', 'rýchle', 'vegetariánske']::text[], array['vysoký protein', 'rychlé', 'vegetariánské']::text[], array['ranajky']::text[]),
    ('fitpilot:overnight-oats-cucoriedky', 'Overnight oats s čučoriedkami a chia', 'Overnight oats s borůvkami a chia', 'Večer ich pripravíš za päť minút, ráno ich len vyberieš z chladničky.', 'Večer je připravíš za pět minut, ráno je jen vytáhneš z lednice.', array_to_string(array['Do pohára daj vločky, chia semienka, jogurt a mlieko a dobre premiešaj.', 'Zakry a nechaj cez noc v chladničke.', 'Ráno pridaj čučoriedky a med a podávaj studené.']::text[], chr(10)), array_to_string(array['Do sklenice dej vločky, chia semínka, jogurt a mléko a důkladně promíchej.', 'Přikryj a nech přes noc v lednici.', 'Ráno přidej borůvky a med a podávej studené.']::text[], chr(10)), 1, 5, array['meal prep', 'vegetariánske', 'rýchle']::text[], array['meal prep', 'vegetariánské', 'rychlé']::text[], array['ranajky']::text[]),
    ('fitpilot:omeleta-spenat-feta', 'Omeleta so špenátom a fetou', 'Omeleta se špenátem a fetou', 'Bielkovinové raňajky s minimom sacharidov, hotové za pätnásť minút.', 'Bílkovinová snídaně s minimem sacharidů, hotová za patnáct minut.', array_to_string(array['Vajcia rozšľahaj vidličkou, jemne osoľ a okoreň.', 'Na panvici s olejom orestuj špenát, kým nezvädne.', 'Zalej vajíčkami, posyp rozdrobenou fetou a na miernej teplote nechaj stuhnúť, potom prelož.']::text[], chr(10)), array_to_string(array['Vejce rozšlehej vidličkou, lehce osol a opepři.', 'Na pánvi s olejem orestuj špenát, dokud nezvadne.', 'Zalij vejci, posyp rozdrobenou fetou a na mírném ohni nech srazit, poté přelož.']::text[], chr(10)), 1, 15, array['vysoký proteín', 'nízke sacharidy', 'vegetariánske', 'rýchle']::text[], array['vysoký protein', 'nízké sacharidy', 'vegetariánské', 'rychlé']::text[], array['ranajky']::text[]),
    ('fitpilot:miesane-vajicka-celozrnny-chlieb', 'Miešané vajíčka s celozrnným chlebom a paradajkou', 'Míchaná vajíčka s celozrnným chlebem a rajčetem', 'Jednoduché tradičné raňajky s dobrým pomerom bielkovín a sacharidov.', 'Jednoduchá tradiční snídaně s dobrým poměrem bílkovin a sacharidů.', array_to_string(array['Na panvici s olejom na miernej teplote miešaj rozšľahané vajcia, kým nie sú krémové.', 'Chlieb opeč v hriankovači alebo na suchej panvici.', 'Podávaj s paradajkou nakrájanou na plátky, osoľ a okoreň.']::text[], chr(10)), array_to_string(array['Na pánvi s olejem na mírném ohni míchej rozšlehaná vejce, dokud nejsou krémová.', 'Chléb opeč v topinkovači nebo na suché pánvi.', 'Podávej s rajčetem nakrájeným na plátky, osol a opepři.']::text[], chr(10)), 1, 10, array['vysoký proteín', 'rýchle', 'vegetariánske']::text[], array['vysoký protein', 'rychlé', 'vegetariánské']::text[], array['ranajky']::text[]),
    ('fitpilot:ovsene-palacinky-tvaroh', 'Ovsené palacinky s tvarohom a malinami', 'Ovesné palačinky s tvarohem a malinami', 'Bezmúčne palacinky z vločiek a banánu, plnené jemným tvarohom.', 'Bezmoučné palačinky z vloček a banánu, plněné jemným tvarohem.', array_to_string(array['Vločky, banány a vajcia rozmixuj na hladké cesto.', 'Na panvici s troškou oleja opekaj malé palacinky z oboch strán do zlatista.', 'Tvaroh rozotri medzi palacinky, pridaj maliny a podávaj hneď.']::text[], chr(10)), array_to_string(array['Vločky, banány a vejce rozmixuj na hladké těsto.', 'Na pánvi s troškou oleje opékej malé palačinky z obou stran dozlatova.', 'Tvaroh rozetři mezi palačinky, přidej maliny a podávej hned.']::text[], chr(10)), 2, 25, array['vysoký proteín', 'vegetariánske', 'sladké']::text[], array['vysoký protein', 'vegetariánské', 'sladké']::text[], array['ranajky']::text[]),
    ('fitpilot:tvarohova-misa-ovocie-orechy', 'Tvarohová misa s ovocím a orechmi', 'Tvarohová miska s ovocem a ořechy', 'Päť minút práce a porcia bielkovín, ktorá zasýti na dlho.', 'Pět minut práce a porce bílkovin, která zasytí na dlouho.', array_to_string(array['Tvaroh rozmiešaj v miske s lyžičkou medu do hladka.', 'Jahody pokrájaj a polož navrch.', 'Posyp nasekanými vlašskými orechmi.']::text[], chr(10)), array_to_string(array['Tvaroh rozmíchej v misce s lžičkou medu dohladka.', 'Jahody nakrájej a polož navrch.', 'Posyp nasekanými vlašskými ořechy.']::text[], chr(10)), 1, 5, array['vysoký proteín', 'rýchle', 'vegetariánske', 'sladké']::text[], array['vysoký protein', 'rychlé', 'vegetariánské', 'sladké']::text[], array['ranajky', 'desiata']::text[]),
    ('fitpilot:jogurt-vlocky-ovocie', 'Biely jogurt s ovsenými vločkami a čučoriedkami', 'Bílý jogurt s ovesnými vločkami a borůvkami', 'Ľahké raňajky bez varenia — jogurt, vločky a ovocie v jednej miske.', 'Lehká snídaně bez vaření — jogurt, vločky a ovoce v jedné misce.', array_to_string(array['Jogurt daj do misky.', 'Vločky krátko opraž na suchej panvici, kým nezavoňajú.', 'Navrch pridaj vločky, čučoriedky a slnečnicové semienka.']::text[], chr(10)), array_to_string(array['Jogurt dej do misky.', 'Vločky krátce opraž na suché pánvi, dokud nezavoní.', 'Navrch přidej vločky, borůvky a slunečnicová semínka.']::text[], chr(10)), 1, 5, array['rýchle', 'vegetariánske']::text[], array['rychlé', 'vegetariánské']::text[], array['ranajky', 'olovrant']::text[]),
    ('fitpilot:avokadovy-toast-vajce', 'Avokádový toast s vajíčkom', 'Avokádový toast s vejcem', 'Celozrnný chlieb, zdravé tuky z avokáda a vajce natvrdo.', 'Celozrnný chléb, zdravé tuky z avokáda a vejce natvrdo.', array_to_string(array['Vajcia uvar natvrdo (asi 9 minút), ošúp a nakrájaj.', 'Chlieb opeč a natri roztlačeným avokádom s kvapkou citróna.', 'Navrch poukladaj vajce a plátky paradajky, osoľ a okoreň.']::text[], chr(10)), array_to_string(array['Vejce uvař natvrdo (asi 9 minut), oloupej a nakrájej.', 'Chléb opeč a namaž rozmačkaným avokádem s kapkou citronu.', 'Navrch poskládej vejce a plátky rajčete, osol a opepři.']::text[], chr(10)), 1, 10, array['vysoký proteín', 'rýchle', 'vegetariánske']::text[], array['vysoký protein', 'rychlé', 'vegetariánské']::text[], array['ranajky']::text[]),
    ('fitpilot:frittata-tuniak-cuketa', 'Frittata s tuniakom a cuketou', 'Frittata s tuňákem a cuketou', 'Zapekaná omeleta na dve porcie, studená chutí rovnako dobre ako teplá.', 'Zapečená omeleta na dvě porce, studená chutná stejně dobře jako teplá.', array_to_string(array['Cuketu a papriku nakrájaj na kocky a orestuj na oleji do polomäkka.', 'Vajcia rozšľahaj s rozdrobeným tuniakom a časťou parmezánu, vylej na zeleninu.', 'Prikry a nechaj stuhnúť na miernej teplote, alebo zapeč 10 minút v rúre na 180 °C.']::text[], chr(10)), array_to_string(array['Cuketu a papriku nakrájej na kostky a orestuj na oleji do poloměkka.', 'Vejce rozšlehej s rozdrobeným tuňákem a částí parmazánu, vylij na zeleninu.', 'Přikryj a nech srazit na mírném ohni, nebo zapékej 10 minut v troubě na 180 °C.']::text[], chr(10)), 2, 25, array['vysoký proteín', 'nízke sacharidy', 'meal prep']::text[], array['vysoký protein', 'nízké sacharidy', 'meal prep']::text[], array['ranajky', 'obed']::text[]),
    ('fitpilot:pohankova-kasa-jablko-orechy', 'Pohánková kaša s jablkom a vlašskými orechmi', 'Pohanková kaše s jablkem a vlašskými ořechy', 'Bezlepková kaša s jemne orieškovou chuťou, vhodná aj ako večera.', 'Bezlepková kaše s jemně oříškovou chutí, vhodná i jako večeře.', array_to_string(array['Pohánku prepláchni a uvar v mlieku asi 15 minút do mäkka.', 'Jablko nastrúhaj alebo nakrájaj na malé kocky a vmiešaj.', 'Podávaj posypanú orechmi a pokvapkanú medom.']::text[], chr(10)), array_to_string(array['Pohanku propláchni a uvař v mléce asi 15 minut doměkka.', 'Jablko nastrouhej nebo nakrájej na malé kostičky a vmíchej.', 'Podávej posypanou ořechy a pokapanou medem.']::text[], chr(10)), 1, 20, array['vegetariánske', 'sladké']::text[], array['vegetariánské', 'sladké']::text[], array['ranajky']::text[]),
    ('fitpilot:chia-puding-tvaroh-maliny', 'Chia puding s tvarohom a malinami', 'Chia pudink s tvarohem a malinami', 'Pripravíš večer, ráno čaká krémový puding bez varenia.', 'Připravíš večer, ráno čeká krémový pudink bez vaření.', array_to_string(array['Chia semienka zmiešaj s mliekom a nechaj 10 minút napučať, raz premiešaj.', 'Pridaj tvaroh, premiešaj a nechaj cez noc v chladničke.', 'Pred podávaním prelož do pohára s malinami a medom.']::text[], chr(10)), array_to_string(array['Chia semínka smíchej s mlékem a nech 10 minut nabobtnat, jednou promíchej.', 'Přidej tvaroh, promíchej a nech přes noc v lednici.', 'Před podáváním přelož do sklenice s malinami a medem.']::text[], chr(10)), 1, 5, array['meal prep', 'vegetariánske', 'sladké']::text[], array['meal prep', 'vegetariánské', 'sladké']::text[], array['ranajky', 'desiata']::text[]),
    ('fitpilot:snidanova-miska-sladke-zemiaky', 'Raňajková miska so sladkými zemiakmi a vajíčkom', 'Snídaňová miska se sladkými brambory a vejcem', 'Sladké zemiaky, špenát a vajce — farebná a sýta miska.', 'Sladké brambory, špenát a vejce — barevná a sytá miska.', array_to_string(array['Sladké zemiaky nakrájaj na kocky a uvar do mäkka asi 12 minút.', 'Špenát krátko orestuj na oleji a pridaj zemiaky.', 'Vajcia usmaž ako volské oká, polož na misku a posyp fetou.']::text[], chr(10)), array_to_string(array['Sladké brambory nakrájej na kostky a vař doměkka asi 12 minut.', 'Špenát krátce orestuj na oleji a přidej brambory.', 'Vejce usmaž jako volská oka, polož na misku a posyp fetou.']::text[], chr(10)), 1, 25, array['vysoký proteín', 'vegetariánske']::text[], array['vysoký protein', 'vegetariánské']::text[], array['ranajky', 'obed']::text[]),
    ('fitpilot:sendvic-morcacia-sunka-tvaroh', 'Celozrnný sendvič s morčacou šunkou a tvarohom', 'Celozrnný sendvič s krůtí šunkou a tvarohem', 'Rýchly sendvič s nízkym obsahom tuku a veľa bielkovinami.', 'Rychlý sendvič s nízkým obsahem tuku a spoustou bílkovin.', array_to_string(array['Tvaroh rozmiešaj s troškou soli a nadrobno pokrájanou uhorkou.', 'Natri ním plátky chleba.', 'Poukladaj šunku a paradajku, zloži a nakrájaj na polovicu.']::text[], chr(10)), array_to_string(array['Tvaroh rozmíchej s troškou soli a nadrobno nakrájenou okurkou.', 'Namaž jím plátky chleba.', 'Poskládej šunku a rajče, slož a rozkrájej napůl.']::text[], chr(10)), 1, 8, array['vysoký proteín', 'rýchle']::text[], array['vysoký protein', 'rychlé']::text[], array['ranajky', 'vecera']::text[]),
    ('fitpilot:bananovo-ovsene-muffiny', 'Banánovo-ovsené muffiny s tvarohom', 'Banánovo-ovesné muffiny s tvarohem', 'Dávka muffinov na celý týždeň — bez múky a s minimom cukru.', 'Dávka muffinů na celý týden — bez mouky a s minimem cukru.', array_to_string(array['Rúru predhrej na 180 °C. Banány roztlač, pridaj vajcia, tvaroh a med.', 'Vmiešaj vločky a čučoriedky, cesto rozdeľ do 6 formičiek.', 'Peč asi 25 minút do zlatista; uchovávaj v chladničke až 4 dni.']::text[], chr(10)), array_to_string(array['Troubu předehřej na 180 °C. Banány rozmačkej, přidej vejce, tvaroh a med.', 'Vmíchej vločky a borůvky, těsto rozděl do 6 formiček.', 'Peč asi 25 minut dozlatova; uchovávej v lednici až 4 dny.']::text[], chr(10)), 6, 35, array['meal prep', 'vegetariánske', 'sladké']::text[], array['meal prep', 'vegetariánské', 'sladké']::text[], array['ranajky', 'desiata']::text[]),
    ('fitpilot:pecene-kuracie-stehna-zelenina', 'Pečené kuracie stehná s mrkvou a zemiakmi', 'Pečená kuřecí stehna s mrkví a bramborami', 'Všetko na jednom plechu — kým sa pečie, máš voľné ruky.', 'Všechno na jednom plechu — zatímco se peče, máš volné ruce.', array_to_string(array['Zemiaky, mrkvu a cibuľu nakrájaj na väčšie kusy a prelej olejom.', 'Pridaj kuracie stehná, osoľ a okoreň a rozlož na plech.', 'Peč asi 40 minút pri 200 °C, v polovici premiešaj.']::text[], chr(10)), array_to_string(array['Brambory, mrkev a cibuli nakrájej na větší kusy a prolij olejem.', 'Přidej kuřecí stehna, osol a opepři a rozlož na plech.', 'Peč asi 40 minut při 200 °C, v polovině promíchej.']::text[], chr(10)), 1, 50, array['vysoký proteín', 'meal prep']::text[], array['vysoký protein', 'meal prep']::text[], array['vecera', 'obed']::text[]),
    ('fitpilot:pstruh-citron-zemiaky-fazulka', 'Pečený pstruh s citrónom a zemiakmi', 'Pečený pstruh s citronem a bramborami', 'Jednoduchá ryba pečená v rúre s jemnou citrónovou chuťou.', 'Jednoduchá ryba pečená v troubě s jemnou citronovou chutí.', array_to_string(array['Pstruha osoľ, polož na plech a pokvapkaj citrónom.', 'Peč 15–18 minút pri 190 °C.', 'Zemiaky a fazuľku uvar a podávaj s kúskom masla.']::text[], chr(10)), array_to_string(array['Pstruha osol, polož na plech a pokapej citronem.', 'Peč 15–18 minut při 190 °C.', 'Brambory a fazolky uvař a podávej s kouskem másla.']::text[], chr(10)), 1, 30, array['vysoký proteín']::text[], array['vysoký protein']::text[], array['vecera', 'obed']::text[]),
    ('fitpilot:omeleta-mozzarella-zelenina', 'Veľká omeleta s mozzarellou a zeleninou', 'Velká omeleta s mozzarellou a zeleninou', 'Ľahká večera, ktorá zasýti bez ťažkého žalúdka.', 'Lehká večeře, která zasytí bez těžkého žaludku.', array_to_string(array['Huby a paradajku orestuj na oleji.', 'Vajcia rozšľahaj, zalej a posyp nakrájanou mozzarellou.', 'Pod pokrievkou nechaj stuhnúť a prelož.']::text[], chr(10)), array_to_string(array['Houby a rajče orestuj na oleji.', 'Vejce rozšlehej, zalij a posyp nakrájenou mozzarellou.', 'Pod pokličkou nech srazit a přelož.']::text[], chr(10)), 1, 15, array['vysoký proteín', 'nízke sacharidy', 'vegetariánske', 'rýchle']::text[], array['vysoký protein', 'nízké sacharidy', 'vegetariánské', 'rychlé']::text[], array['vecera']::text[]),
    ('fitpilot:cuketove-placky-tvaroh', 'Cuketové placky s tvarohovým dipom', 'Cuketové placky s tvarohovým dipem', 'Chrumkavé placky z cukety, ľahká večera pre dvoch.', 'Křupavé placky z cukety, lehká večeře pro dva.', array_to_string(array['Cuketu nastrúhaj, osoľ a vytlač prebytočnú vodu.', 'Zmiešaj s vajcami, múkou a parmezánom a opekaj malé placky z oboch strán.', 'Tvaroh rozmiešaj s troškou soli a podávaj ako dip.']::text[], chr(10)), array_to_string(array['Cuketu nastrouhej, osol a vymačkej přebytečnou vodu.', 'Smíchej s vejci, moukou a parmazánem a opékej malé placky z obou stran.', 'Tvaroh rozmíchej s troškou soli a podávej jako dip.']::text[], chr(10)), 2, 30, array['vegetariánske']::text[], array['vegetariánské']::text[], array['vecera', 'obed']::text[]),
    ('fitpilot:plnene-papriky-mlete-maso', 'Plnené papriky s mletým mäsom a ryžou', 'Plněné papriky s mletým masem a rýží', 'Klasika v ľahšej verzii s chudým mletým mäsom.', 'Klasika v lehčí verzi s libovým mletým masem.', array_to_string(array['Mleté mäso orestuj s cibuľou, zmiešaj s uvarenou ryžou, soľou a korením.', 'Papriky rozkroj, vydlab a naplň zmesou.', 'Poukladaj do pekáča, podlej paradajkami a peč 35 minút pri 180 °C; posyp mozzarellou.']::text[], chr(10)), array_to_string(array['Mleté maso orestuj s cibulí, smíchej s uvařenou rýží, solí a pepřem.', 'Papriky rozkroj, vydlabej a naplň směsí.', 'Naskládej do pekáče, podlij rajčaty a peč 35 minut při 180 °C; posyp mozzarellou.']::text[], chr(10)), 2, 60, array['vysoký proteín', 'meal prep']::text[], array['vysoký protein', 'meal prep']::text[], array['obed', 'vecera']::text[]),
    ('fitpilot:hovadzie-brokolica-ryza', 'Hovädzie s brokolicou a ryžou', 'Hovězí s brokolicí a rýží', 'Rýchla panvicová večera inšpirovaná ázijskou kuchyňou.', 'Rychlá pánvová večeře inspirovaná asijskou kuchyní.', array_to_string(array['Hovädzie nakrájaj na tenké prúžky a na vysokej teplote krátko opeč.', 'Pridaj brokolicu a papriku a restuj 5 minút.', 'Dochuť sójovou omáčkou a podávaj s ryžou.']::text[], chr(10)), array_to_string(array['Hovězí nakrájej na tenké proužky a na vysokém ohni krátce opeč.', 'Přidej brokolici a papriku a restuj 5 minut.', 'Dochuť sójovou omáčkou a podávej s rýží.']::text[], chr(10)), 1, 25, array['vysoký proteín', 'rýchle']::text[], array['vysoký protein', 'rychlé']::text[], array['vecera', 'obed']::text[]),
    ('fitpilot:kuracie-parmezan-zelenina', 'Kuracie prsia s parmezánom a pečenou zeleninou', 'Kuřecí prsa s parmazánem a pečenou zeleninou', 'Šťavnaté kuracie so syrovou kôrkou a zeleninou z rúry.', 'Šťavnaté kuřecí se sýrovou kůrkou a zeleninou z trouby.', array_to_string(array['Kuracie prsia osoľ, posyp parmezánom a polož na plech.', 'Cuketu a paradajky nakrájaj, pokvapkaj olejom a pridaj na plech.', 'Peč 22–25 minút pri 200 °C.']::text[], chr(10)), array_to_string(array['Kuřecí prsa osol, posyp parmazánem a polož na plech.', 'Cuketu a rajčata nakrájej, pokapej olejem a přidej na plech.', 'Peč 22–25 minut při 200 °C.']::text[], chr(10)), 1, 30, array['vysoký proteín', 'nízke sacharidy']::text[], array['vysoký protein', 'nízké sacharidy']::text[], array['vecera', 'obed']::text[]),
    ('fitpilot:krevetovy-salat-avokado', 'Krevetový šalát s avokádom', 'Krevetový salát s avokádem', 'Sviežy šalát s krevetami, ktorý je hotový za 15 minút.', 'Svěží salát s krevetami, který je hotový za 15 minut.', array_to_string(array['Krevety krátko opeč na oleji 2–3 minúty z každej strany.', 'Rukolu, paradajky a avokádo poukladaj na tanier.', 'Pridaj krevety, pokvapkaj citrónom a podávaj s kúskom chleba.']::text[], chr(10)), array_to_string(array['Krevety krátce opeč na oleji 2–3 minuty z každé strany.', 'Rukolu, rajčata a avokádo naskládej na talíř.', 'Přidej krevety, pokapej citronem a podávej s kouskem chleba.']::text[], chr(10)), 1, 15, array['vysoký proteín', 'rýchle']::text[], array['vysoký protein', 'rychlé']::text[], array['vecera', 'obed']::text[]),
    ('fitpilot:pecene-tofu-quinoa-zelenina', 'Pečené tofu s quinoou a zeleninou', 'Pečené tofu s quinoou a zeleninou', 'Rastlinná večera plná bielkovín a vlákniny.', 'Rostlinná večeře plná bílkovin a vlákniny.', array_to_string(array['Tofu nakrájaj na kocky, premiešaj s olejom a sójovou omáčkou a peč 25 minút pri 200 °C.', 'Brokolicu a papriku uvar na pare alebo opeč na panvici.', 'Podávaj s uvarenou quinoou.']::text[], chr(10)), array_to_string(array['Tofu nakrájej na kostky, promíchej s olejem a sójovou omáčkou a peč 25 minut při 200 °C.', 'Brokolici a papriku uvař v páře nebo opeč na pánvi.', 'Podávej s uvařenou quinoou.']::text[], chr(10)), 1, 35, array['vegánske', 'vysoký proteín']::text[], array['veganské', 'vysoký protein']::text[], array['vecera', 'obed']::text[]),
    ('fitpilot:zapekany-karfiol-sunka-syr', 'Zapekaný karfiol so šunkou a mozzarellou', 'Zapečený květák se šunkou a mozzarellou', 'Nízkosacharidová večera, ktorú pripravíš v jednej forme.', 'Nízkosacharidová večeře, kterou připravíš v jedné formě.', array_to_string(array['Karfiol rozdeľ na ružičky a uvar 6 minút, potom scedi.', 'Poukladaj do formy, pridaj kocky šunky, vajcia rozšľahané so smotanou a mozzarellu.', 'Zapeč 20 minút pri 190 °C.']::text[], chr(10)), array_to_string(array['Květák rozděl na růžičky a vař 6 minut, poté sceď.', 'Naskládej do formy, přidej kostky šunky, vejce rozšlehaná se smetanou a mozzarellu.', 'Zapékej 20 minut při 190 °C.']::text[], chr(10)), 2, 40, array['nízke sacharidy', 'vysoký proteín']::text[], array['nízké sacharidy', 'vysoký protein']::text[], array['vecera']::text[]),
    ('fitpilot:tuniakove-placky-zemiaky', 'Tuniakové placky s varenými zemiakmi', 'Tuňákové placičky s vařenými bramborami', 'Rýchle placky z konzervy, ktoré chutia aj studené.', 'Rychlé placičky z konzervy, které chutnají i studené.', array_to_string(array['Tuniaka scedi a zmiešaj s vajcom, vločkami a nadrobno nakrájanou cibuľou.', 'Vytvaruj 3–4 placky a opekaj na oleji z oboch strán.', 'Podávaj s varenými zemiakmi a uhorkovým šalátom.']::text[], chr(10)), array_to_string(array['Tuňáka sceď a smíchej s vejcem, vločkami a nadrobno nakrájenou cibulí.', 'Vytvaruj 3–4 placičky a opékej na oleji z obou stran.', 'Podávej s vařenými bramborami a okurkovým salátem.']::text[], chr(10)), 1, 25, array['vysoký proteín']::text[], array['vysoký protein']::text[], array['vecera', 'obed']::text[]),
    ('fitpilot:fazulove-chilli-ryza', 'Fazuľové chilli s mletým mäsom a ryžou', 'Fazolové chilli s mletým masem a rýží', 'Chilli na dve porcie — druhý deň chutí ešte lepšie.', 'Chilli na dvě porce — druhý den chutná ještě lépe.', array_to_string(array['Cibuľu a papriku orestuj na oleji, pridaj mleté mäso a opeč.', 'Vmiešaj fazuľu, paradajky, kukuricu a chilli korenie a duš 25 minút.', 'Podávaj s uvarenou ryžou.']::text[], chr(10)), array_to_string(array['Cibuli a papriku orestuj na oleji, přidej mleté maso a opeč.', 'Vmíchej fazole, rajčata, kukuřici a chilli koření a duš 25 minut.', 'Podávej s uvařenou rýží.']::text[], chr(10)), 2, 40, array['vysoký proteín', 'meal prep']::text[], array['vysoký protein', 'meal prep']::text[], array['vecera', 'obed']::text[]),
    ('fitpilot:morcacie-gulky-cestoviny', 'Morčacie guľky v paradajkovej omáčke s cestovinami', 'Krůtí kuličky v rajčatové omáčce s těstovinami', 'Domáce guľky z chudého mäsa v šťavnatej omáčke.', 'Domácí kuličky z libového masa v šťavnaté omáčce.', array_to_string(array['Použi mleté morčacie mäso (alebo ho zomel na mlynčeku), zmiešaj s vajcom a cibuľou a vytvaruj guľky.', 'Opeč na oleji, zalej paradajkami a duš 15 minút.', 'Podávaj s cestovinami a parmezánom.']::text[], chr(10)), array_to_string(array['Použij mleté krůtí maso (nebo ho umel na mlýnku), smíchej s vejcem a cibulí a vytvaruj kuličky.', 'Opeč na oleji, zalij rajčaty a duš 15 minut.', 'Podávej s těstovinami a parmazánem.']::text[], chr(10)), 1, 35, array['vysoký proteín']::text[], array['vysoký protein']::text[], array['vecera', 'obed']::text[]),
    ('fitpilot:zapekane-sladke-zemiaky-tvaroh-spenat', 'Zapekané sladké zemiaky s tvarohom a špenátom', 'Zapečené sladké brambory s tvarohem a špenátem', 'Plnené sladké zemiaky s krémovou tvarohovou plnkou.', 'Plněné sladké brambory s krémovou tvarohovou náplní.', array_to_string(array['Sladké zemiaky peč v šupke 35–40 minút pri 200 °C do mäkka.', 'Špenát orestuj s cesnakom a zmiešaj s tvarohom a fetou.', 'Zemiaky rozkroj, naplň zmesou a zapeč ešte 5 minút.']::text[], chr(10)), array_to_string(array['Sladké brambory peč ve slupce 35–40 minut při 200 °C doměkka.', 'Špenát orestuj s česnekem a smíchej s tvarohem a fetou.', 'Brambory rozkroj, naplň směsí a zapékej ještě 5 minut.']::text[], chr(10)), 1, 50, array['vegetariánske', 'vysoký proteín']::text[], array['vegetariánské', 'vysoký protein']::text[], array['vecera', 'obed']::text[]),
    ('fitpilot:hovadzi-steak-spargla-zemiaky', 'Hovädzí steak so špargľou a pečenými zemiakmi', 'Hovězí steak s chřestem a pečenými bramborami', 'Chudý steak so zeleninou, ktorá sa pripraví za pár minút.', 'Libový steak se zeleninou, která se připraví za pár minut.', array_to_string(array['Zemiaky nakrájaj a peč 25 minút pri 200 °C.', 'Steak osoľ a opeč na horúcej panvici po 3 minúty z každej strany, nechaj odpočinúť.', 'Špargľu krátko opeč na masle a podávaj spolu.']::text[], chr(10)), array_to_string(array['Brambory nakrájej a peč 25 minut při 200 °C.', 'Steak osol a opeč na rozpálené pánvi po 3 minuty z každé strany, nech odpočinout.', 'Chřest krátce opeč na másle a podávej společně.']::text[], chr(10)), 1, 30, array['vysoký proteín']::text[], array['vysoký protein']::text[], array['vecera', 'obed']::text[]),
    ('fitpilot:kuracie-prsia-ryza-brokolica', 'Kuracie prsia s ryžou a brokolicou', 'Kuřecí prsa s rýží a brokolicí', 'Základ fitness kuchyne — jednoduché, sýte a ľahko sa pripravuje do zásoby.', 'Základ fitness kuchyně — jednoduchý, sytý a snadno se připravuje do zásoby.', array_to_string(array['Kuracie prsia nakrájaj na kocky, osoľ, okoreň a opeč na oleji do zlatista.', 'Ryžu a brokolicu uvar zvlášť podľa návodu.', 'Všetko spolu naporcuj na tanier; pre chuť pokvapkaj citrónom.']::text[], chr(10)), array_to_string(array['Kuřecí prsa nakrájej na kostky, osol, opepři a opeč na oleji dozlatova.', 'Rýži a brokolici uvař zvlášť podle návodu.', 'Vše spolu naporcuj na talíř; pro chuť pokapej citronem.']::text[], chr(10)), 1, 25, array['vysoký proteín', 'meal prep']::text[], array['vysoký protein', 'meal prep']::text[], array['obed', 'vecera']::text[]),
    ('fitpilot:kuracie-kari-ryza', 'Kuracie kari s paprikou a ryžou', 'Kuřecí kari s paprikou a rýží', 'Jemné kari so smotanou, ktoré sa dá pripraviť aj na dva dni.', 'Jemné kari se smetanou, které se dá připravit i na dva dny.', array_to_string(array['Cibuľu a papriku orestuj na oleji, pridaj kocky kuracieho mäsa a opeč.', 'Vmiešaj kari korenie, smotanu na varenie a trochu vody; duš 10 minút.', 'Podávaj s uvarenou ryžou basmati.']::text[], chr(10)), array_to_string(array['Cibuli a papriku orestuj na oleji, přidej kostky kuřecího masa a opeč.', 'Vmíchej kari koření, smetanu na vaření a trochu vody; duš 10 minut.', 'Podávej s uvařenou rýží basmati.']::text[], chr(10)), 1, 30, array['vysoký proteín']::text[], array['vysoký protein']::text[], array['obed', 'vecera']::text[]),
    ('fitpilot:morcacie-cestoviny-cuketa', 'Celozrnné cestoviny s morčacím a cuketou', 'Celozrnné těstoviny s krůtím masem a cuketou', 'Lahodné cestoviny s chudým mäsom a čerstvou zeleninou.', 'Lahodné těstoviny s libovým masem a čerstvou zeleninou.', array_to_string(array['Cestoviny uvar podľa návodu a scedi.', 'Morčacie mäso nakrájaj na prúžky a opeč na oleji, pridaj cuketu a paradajky.', 'Duš 8 minút, zmiešaj s cestovinami a posyp parmezánom.']::text[], chr(10)), array_to_string(array['Těstoviny uvař podle návodu a sceď.', 'Krůtí maso nakrájej na proužky a opeč na oleji, přidej cuketu a rajčata.', 'Duš 8 minut, smíchej s těstovinami a posyp parmazánem.']::text[], chr(10)), 1, 25, array['vysoký proteín']::text[], array['vysoký protein']::text[], array['obed', 'vecera']::text[]),
    ('fitpilot:hovadzi-gulas-zemiaky', 'Chudý hovädzí guláš s varenými zemiakmi', 'Libový hovězí guláš s vařenými bramborami', 'Tradičná chuť s menej tuku, výdatný obed.', 'Tradiční chuť s méně tuku, vydatný oběd.', array_to_string(array['Cibuľu orestuj na oleji, pridaj mleté korenie a hovädzie kocky a opeč.', 'Pridaj papriku, paradajky a trochu vody a duš pod pokrievkou asi 50 minút.', 'Podávaj s uvarenými zemiakmi.']::text[], chr(10)), array_to_string(array['Cibuli orestuj na oleji, přidej mleté koření a hovězí kostky a opeč.', 'Přidej papriku, rajčata a trochu vody a duš pod pokličkou asi 50 minut.', 'Podávej s uvařenými bramborami.']::text[], chr(10)), 1, 70, array['vysoký proteín']::text[], array['vysoký protein']::text[], array['obed']::text[]),
    ('fitpilot:bolonske-cestoviny-fit', 'Fit bolonské špagety', 'Fit boloňské špagety', 'Mäsová omáčka s mrkvou a paradajkami z chudého mletého mäsa.', 'Masová omáčka s mrkví a rajčaty z libového mletého masa.', array_to_string(array['Cibuľu a mrkvu nadrobno nakrájaj a orestuj na oleji.', 'Pridaj mleté mäso, rozmrvi a opeč, potom paradajky a duš 20 minút.', 'Cestoviny uvar, polej omáčkou a posyp parmezánom.']::text[], chr(10)), array_to_string(array['Cibuli a mrkev nadrobno nakrájej a orestuj na oleji.', 'Přidej mleté maso, rozmělni a opeč, poté rajčata a duš 20 minut.', 'Těstoviny uvař, polij omáčkou a posyp parmazánem.']::text[], chr(10)), 1, 35, array['vysoký proteín', 'meal prep']::text[], array['vysoký protein', 'meal prep']::text[], array['obed', 'vecera']::text[]),
    ('fitpilot:losos-sladke-zemiaky-spargla', 'Pečený losos so sladkými zemiakmi a špargľou', 'Pečený losos se sladkými bramborami a chřestem', 'Omega-3 tuky, komplexné sacharidy a zelenina na jednom plechu.', 'Omega-3 tuky, komplexní sacharidy a zelenina na jednom plechu.', array_to_string(array['Sladké zemiaky nakrájaj na mesiačiky, pokvapkaj olejom a peč 15 minút na 200 °C.', 'Pridaj na plech lososa a špargľu, osoľ a peč ďalších 12–15 minút.', 'Pred podávaním pokvapkaj citrónom.']::text[], chr(10)), array_to_string(array['Sladké brambory nakrájej na měsíčky, pokapej olejem a peč 15 minut na 200 °C.', 'Přidej na plech lososa a chřest, osol a peč dalších 12–15 minut.', 'Před podáváním pokapej citronem.']::text[], chr(10)), 1, 30, array['vysoký proteín']::text[], array['vysoký protein']::text[], array['obed', 'vecera']::text[]),
    ('fitpilot:treska-zemiaky-fazulka', 'Treska so zemiakmi a fazuľkou', 'Treska s bramborami a fazolkami', 'Ľahký rybí obed s veľmi nízkym obsahom tuku.', 'Lehký rybí oběd s velmi nízkým obsahem tuku.', array_to_string(array['Zemiaky a fazuľové struky uvar do mäkka.', 'Treska osoľ a opeč na masle 3–4 minúty z každej strany.', 'Podávaj s citrónom.']::text[], chr(10)), array_to_string(array['Brambory a fazolové lusky uvař doměkka.', 'Tresku osol a opeč na másle 3–4 minuty z každé strany.', 'Podávej s citronem.']::text[], chr(10)), 1, 30, array['vysoký proteín']::text[], array['vysoký protein']::text[], array['obed', 'vecera']::text[]),
    ('fitpilot:sosovicove-kari-ryza', 'Šošovicové kari s ryžou', 'Čočkové kari s rýží', 'Rastlinné bielkoviny, vláknina a výrazná chuť korenín.', 'Rostlinné bílkoviny, vláknina a výrazná chuť koření.', array_to_string(array['Cibuľu orestuj na oleji s kari korením a pridaj paradajky.', 'Vmiešaj uvarenú šošovicu, trochu vody a smotanu; chvíľu povar.', 'Podávaj s uvarenou ryžou.']::text[], chr(10)), array_to_string(array['Cibuli orestuj na oleji s kari kořením a přidej rajčata.', 'Vmíchej uvařenou čočku, trochu vody a smetanu; chvíli povař.', 'Podávej s uvařenou rýží.']::text[], chr(10)), 1, 30, array['vegetariánske', 'meal prep']::text[], array['vegetariánské', 'meal prep']::text[], array['obed', 'vecera']::text[]),
    ('fitpilot:cicerovy-salat-feta', 'Cícerový šalát s fetou', 'Cizrnový salát s fetou', 'Stredomorský šalát, ktorý môžeš pripraviť aj na zajtra.', 'Středomořský salát, který můžeš připravit i na zítra.', array_to_string(array['Cícer scedi a opláchni.', 'Uhorku, paradajky a rukolu pokrájaj a zmiešaj s cícerom.', 'Pridaj rozdrobenú fetu, olivový olej a šťavu z citróna.']::text[], chr(10)), array_to_string(array['Cizrnu sceď a opláchni.', 'Okurku, rajčata a rukolu nakrájej a smíchej s cizrnou.', 'Přidej rozdrobenou fetu, olivový olej a šťávu z citronu.']::text[], chr(10)), 1, 15, array['vegetariánske', 'rýchle']::text[], array['vegetariánské', 'rychlé']::text[], array['obed', 'vecera']::text[]),
    ('fitpilot:tofu-stir-fry-ryza', 'Tofu stir-fry so zeleninou a ryžou', 'Tofu stir-fry se zeleninou a rýží', 'Rýchla panvica s chrumkavým tofu a farebnou zeleninou.', 'Rychlá pánev s křupavým tofu a barevnou zeleninou.', array_to_string(array['Tofu nakrájaj na kocky a opekaj na oleji do zlatista.', 'Pridaj brokolicu, mrkvu a papriku a restuj 5–6 minút.', 'Podávaj s uvarenou ryžou, dochuť sójovou omáčkou.']::text[], chr(10)), array_to_string(array['Tofu nakrájej na kostky a opékej na oleji dozlatova.', 'Přidej brokolici, mrkev a papriku a restuj 5–6 minut.', 'Podávej s uvařenou rýží, dochuť sójovou omáčkou.']::text[], chr(10)), 1, 25, array['vegánske', 'vysoký proteín']::text[], array['veganské', 'vysoký protein']::text[], array['obed', 'vecera']::text[]),
    ('fitpilot:morcacie-kuskus-zelenina', 'Morčacie s kuskusom a pečenou zeleninou', 'Krůtí maso s kuskusem a pečenou zeleninou', 'Ľahký obed za polhodinu, kuskus sa pripraví len zaliatím vodou.', 'Lehký oběd za půl hodiny, kuskus se připraví pouhým zalitím vodou.', array_to_string(array['Cuketu a papriku nakrájaj, pokvapkaj olejom a opeč na panvici.', 'Morčacie prsia nakrájaj na kocky a opeč do zlatista.', 'Kuskus pripravený podľa návodu zmiešaj so zeleninou a mäsom.']::text[], chr(10)), array_to_string(array['Cuketu a papriku nakrájej, pokapej olejem a opeč na pánvi.', 'Krůtí prsa nakrájej na kostky a opeč dozlatova.', 'Kuskus připravený podle návodu smíchej se zeleninou a masem.']::text[], chr(10)), 1, 25, array['vysoký proteín', 'rýchle']::text[], array['vysoký protein', 'rychlé']::text[], array['obed']::text[]),
    ('fitpilot:quinoa-bowl-kuracie-avokado', 'Quinoa bowl s kuracím a avokádom', 'Quinoa bowl s kuřecím a avokádem', 'Farebná miska s plnohodnotnými bielkovinami a zdravými tukmi.', 'Barevná miska s plnohodnotnými bílkovinami a zdravými tuky.', array_to_string(array['Kuracie prsia osoľ, opeč na panvici a nakrájaj na plátky.', 'Quinou uvar podľa návodu.', 'Do misky poukladaj quinou, kuracie, avokádo, paradajky a uhorku; pokvapkaj olejom.']::text[], chr(10)), array_to_string(array['Kuřecí prsa osol, opeč na pánvi a nakrájej na plátky.', 'Quinou uvař podle návodu.', 'Do misky naskládej quinou, kuřecí, avokádo, rajčata a okurku; pokapej olejem.']::text[], chr(10)), 1, 25, array['vysoký proteín']::text[], array['vysoký protein']::text[], array['obed', 'vecera']::text[]),
    ('fitpilot:bravcova-panenka-pecene-zemiaky', 'Bravčová panenka s pečenými zemiakmi a kapustovým šalátom', 'Vepřová panenka s pečenými bramborami a zelným salátem', 'Chudé mäso, pečené zemiaky a chrumkavý šalát — tradičná chuť v lepšej verzii.', 'Libové maso, pečené brambory a křupavý salát — tradiční chuť v lepší verzi.', array_to_string(array['Panenku osoľ, okoreň, opeč zo všetkých strán a dopeč v rúre pri 180 °C asi 15 minút.', 'Zemiaky nakrájaj, pokvapkaj olejom a peč 30 minút.', 'Kapustu nakrájaj nadrobno, osoľ a prelej trochou oleja.']::text[], chr(10)), array_to_string(array['Panenku osol, opepři, opeč ze všech stran a dopékej v troubě při 180 °C asi 15 minut.', 'Brambory nakrájej, pokapej olejem a peč 30 minut.', 'Zelí nakrájej nadrobno, osol a prolij troškou oleje.']::text[], chr(10)), 1, 40, array['vysoký proteín']::text[], array['vysoký protein']::text[], array['obed']::text[]),
    ('fitpilot:tuniakovy-salat-cestoviny', 'Tuniakový šalát s celozrnnými cestovinami', 'Tuňákový salát s celozrnnými těstovinami', 'Chladný šalát do krabičky, vydrží v chladničke 2 dni.', 'Studený salát do krabičky, vydrží v lednici 2 dny.', array_to_string(array['Cestoviny uvar a vychlaď studenou vodou.', 'Tuniaka scedi, zmiešaj s kukuricou, paprikou a uhorkou nakrájanými na kocky.', 'Pridaj jogurt a olej, dochuť soľou a korením a premiešaj s cestovinami.']::text[], chr(10)), array_to_string(array['Těstoviny uvař a zchlaď studenou vodou.', 'Tuňáka sceď, smíchej s kukuřicí, paprikou a okurkou nakrájenými na kostky.', 'Přidej jogurt a olej, dochuť solí a pepřem a promíchej s těstovinami.']::text[], chr(10)), 2, 20, array['meal prep', 'vysoký proteín']::text[], array['meal prep', 'vysoký protein']::text[], array['obed']::text[]),
    ('fitpilot:pohankove-rizoto-huby-kuracie', 'Pohánkové rizoto s hubami a kuracím', 'Pohankové rizoto s houbami a kuřecím', 'Bezlepková alternatíva k rizotu, s výraznou hubovou chuťou.', 'Bezlepková alternativa k rizotu, s výraznou houbovou chutí.', array_to_string(array['Cibuľu a huby orestuj na oleji, pridaj kocky kuracieho mäsa.', 'Vmiešaj opláchnutú pohánku a zalej vodou, var 15 minút do zhustnutia.', 'Na konci posyp parmezánom.']::text[], chr(10)), array_to_string(array['Cibuli a houby orestuj na oleji, přidej kostky kuřecího masa.', 'Vmíchej opláchnutou pohanku a zalij vodou, vař 15 minut do zhoustnutí.', 'Na konci posyp parmazánem.']::text[], chr(10)), 1, 30, array['vysoký proteín']::text[], array['vysoký protein']::text[], array['obed', 'vecera']::text[]),
    ('fitpilot:proteinovy-smoothie-banan-tvaroh', 'Proteínový smoothie s banánom a tvarohom', 'Proteinové smoothie s banánem a tvarohem', 'Hustý smoothie, ktoré sa dá vypiť po tréningu alebo ako desiata.', 'Husté smoothie, které se hodí po tréninku nebo jako svačina.', array_to_string(array['Všetky suroviny dones do mixéra.', 'Mixuj 30–40 sekúnd do hladka.', 'Podávaj hneď, prípadne s ľadom.']::text[], chr(10)), array_to_string(array['Všechny suroviny dej do mixéru.', 'Mixuj 30–40 sekund dohladka.', 'Podávej hned, případně s ledem.']::text[], chr(10)), 1, 5, array['vysoký proteín', 'smoothie', 'rýchle', 'vegetariánske']::text[], array['vysoký protein', 'smoothie', 'rychlé', 'vegetariánské']::text[], array['desiata', 'olovrant', 'ine']::text[]),
    ('fitpilot:smoothie-jahody-kefir', 'Smoothie z jahôd, kefíru a ovsených vločiek', 'Smoothie z jahod, kefíru a ovesných vloček', 'Osviežujúci nápoj, ktorý je zároveň malým jedlom.', 'Osvěžující nápoj, který je zároveň malým jídlem.', array_to_string(array['Jahody, kefír, vločky a med daj do mixéra.', 'Mixuj do hladka.', 'Podávaj dobre vychladené.']::text[], chr(10)), array_to_string(array['Jahody, kefír, vločky a med dej do mixéru.', 'Mixuj dohladka.', 'Podávej dobře vychlazené.']::text[], chr(10)), 1, 5, array['smoothie', 'rýchle', 'vegetariánske']::text[], array['smoothie', 'rychlé', 'vegetariánské']::text[], array['desiata', 'olovrant', 'ranajky']::text[]),
    ('fitpilot:zeleny-smoothie-spenat-jogurt', 'Zelený smoothie so špenátom a jogurtom', 'Zelené smoothie se špenátem a jogurtem', 'Jemne sladký zelený smoothie, v ktorom špenát nepoznať.', 'Jemně sladké zelené smoothie, ve kterém špenát nepoznáš.', array_to_string(array['Špenát, banán, jablko a jogurt daj do mixéra.', 'Podľa potreby dolej trochu vody.', 'Mixuj do hladka a podávaj hneď.']::text[], chr(10)), array_to_string(array['Špenát, banán, jablko a jogurt dej do mixéru.', 'Podle potřeby přilij trochu vody.', 'Mixuj dohladka a podávej hned.']::text[], chr(10)), 1, 5, array['smoothie', 'rýchle', 'vegetariánske']::text[], array['smoothie', 'rychlé', 'vegetariánské']::text[], array['desiata', 'olovrant', 'ranajky']::text[]),
    ('fitpilot:tvarohovy-dezert-kakao-maliny', 'Tvarohový dezert s kakaom a malinami', 'Tvarohový dezert s kakaem a malinami', 'Dezert, ktorý chutí ako pochúťka, no má veľa bielkovín.', 'Dezert, který chutná jako pochoutka, ale má hodně bílkovin.', array_to_string(array['Tvaroh vyšľahaj s kakaom a medom do hladka.', 'Horkú čokoládu nastrúhaj alebo nasekaj nadrobno.', 'Poukladaj do pohára s malinami a posyp čokoládou.']::text[], chr(10)), array_to_string(array['Tvaroh vyšlehej s kakaem a medem dohladka.', 'Hořkou čokoládu nastrouhej nebo nasekej nadrobno.', 'Naskládej do sklenice s malinami a posyp čokoládou.']::text[], chr(10)), 1, 5, array['vysoký proteín', 'vegetariánske', 'sladké', 'rýchle']::text[], array['vysoký protein', 'vegetariánské', 'sladké', 'rychlé']::text[], array['olovrant', 'vecera', 'ine']::text[]),
    ('fitpilot:pecene-jablko-tvaroh-skorica', 'Pečené jablko s tvarohom a orechmi', 'Pečené jablko s tvarohem a ořechy', 'Teplý jesenný dezert s jemnou škoricovou vôňou.', 'Teplý podzimní dezert s jemnou skořicovou vůní.', array_to_string(array['Z jablka vyrež jadrovník a vlož ho do zapekacej misky.', 'Tvaroh zmiešaj s medom a škoricou a naplň ním jablko.', 'Peč 20 minút pri 180 °C a posyp orechmi.']::text[], chr(10)), array_to_string(array['Z jablka vykroj jádřinec a vlož ho do zapékací misky.', 'Tvaroh smíchej s medem a skořicí a naplň jím jablko.', 'Peč 20 minut při 180 °C a posyp ořechy.']::text[], chr(10)), 1, 25, array['vegetariánske', 'sladké']::text[], array['vegetariánské', 'sladké']::text[], array['olovrant', 'vecera', 'ine']::text[]),
    ('fitpilot:cokoladovy-chia-puding', 'Čokoládový chia puding', 'Čokoládový chia pudink', 'Krémový puding bez varenia s kakaovou chuťou.', 'Krémový pudink bez vaření s kakaovou chutí.', array_to_string(array['Chia semienka, kakao a javorový sirup rozmiešaj v mlieku.', 'Po 10 minútach znova premiešaj, nech sa nevytvoria hrudky.', 'Nechaj cez noc v chladničke; navrch pridaj banán na kolieska.']::text[], chr(10)), array_to_string(array['Chia semínka, kakao a javorový sirup rozmíchej v mléce.', 'Po 10 minutách znovu promíchej, aby nevznikly hrudky.', 'Nech přes noc v lednici; navrch přidej banán na kolečka.']::text[], chr(10)), 1, 5, array['meal prep', 'vegetariánske', 'sladké']::text[], array['meal prep', 'vegetariánské', 'sladké']::text[], array['olovrant', 'ine', 'ranajky']::text[]),
    ('fitpilot:jogurt-jahody-mandle', 'Jogurt s jahodami a mandľami', 'Jogurt s jahodami a mandlemi', 'Ľahká desiata, ktorá sa zmestí do tašky aj do škatuľky.', 'Lehká svačina, která se vejde do tašky i do krabičky.', array_to_string(array['Jogurt daj do misky alebo pohára.', 'Jahody pokrájaj a pridaj navrch.', 'Posyp nasekanými mandľami.']::text[], chr(10)), array_to_string(array['Jogurt dej do misky nebo sklenice.', 'Jahody nakrájej a přidej navrch.', 'Posyp nasekanými mandlemi.']::text[], chr(10)), 1, 5, array['rýchle', 'vegetariánske']::text[], array['rychlé', 'vegetariánské']::text[], array['desiata', 'olovrant']::text[]),
    ('fitpilot:tvaroh-med-orechy', 'Tvaroh s medom a vlašskými orechmi', 'Tvaroh s medem a vlašskými ořechy', 'Jednoduchá bielkovinová desiata na tri minúty.', 'Jednoduchá bílkovinná svačina na tři minuty.', array_to_string(array['Tvaroh daj do misky.', 'Pokvapkaj medom a premiešaj.', 'Posyp nasekanými orechmi.']::text[], chr(10)), array_to_string(array['Tvaroh dej do misky.', 'Pokapej medem a promíchej.', 'Posyp nasekanými ořechy.']::text[], chr(10)), 1, 3, array['vysoký proteín', 'rýchle', 'vegetariánske', 'sladké']::text[], array['vysoký protein', 'rychlé', 'vegetariánské', 'sladké']::text[], array['desiata', 'olovrant', 'vecera']::text[]),
    ('fitpilot:hummus-zelenina', 'Hummus so zeleninovými tyčinkami', 'Hummus se zeleninovými tyčinkami', 'Chrumkavá desiata s rastlinnými bielkovinami a vlákninou.', 'Křupavá svačina s rostlinnými bílkovinami a vlákninou.', array_to_string(array['Mrkvu, uhorku a papriku nakrájaj na tyčinky.', 'Hummus daj do malej misky.', 'Zeleninu namáčaj do hummusu.']::text[], chr(10)), array_to_string(array['Mrkev, okurku a papriku nakrájej na tyčinky.', 'Hummus dej do malé misky.', 'Zeleninu namáčej do hummusu.']::text[], chr(10)), 1, 5, array['rýchle', 'vegánske']::text[], array['rychlé', 'veganské']::text[], array['desiata', 'olovrant']::text[]),
    ('fitpilot:vajce-natvrdo-zelenina', 'Vajcia natvrdo so zeleninou', 'Vejce natvrdo se zeleninou', 'Bielkoviny a chrumkavá zelenina bez sacharidov — ideálna desiata na cesty.', 'Bílkoviny a křupavá zelenina bez sacharidů — ideální svačina na cesty.', array_to_string(array['Vajcia uvar natvrdo asi 9 minút, schlaď a ošúp.', 'Uhorku a papriku nakrájaj na plátky.', 'Vajcia prekroj, posyp soľou a korením a podávaj so zeleninou.']::text[], chr(10)), array_to_string(array['Vejce uvař natvrdo asi 9 minut, zchlaď a oloupej.', 'Okurku a papriku nakrájej na plátky.', 'Vejce rozkrájej, posyp solí a pepřem a podávej se zeleninou.']::text[], chr(10)), 1, 12, array['nízke sacharidy', 'vegetariánske']::text[], array['nízké sacharidy', 'vegetariánské']::text[], array['desiata', 'olovrant']::text[]),
    ('fitpilot:jablko-arasidove-maslo', 'Jablko s arašidovým maslom', 'Jablko s arašídovým máslem', 'Sladko-slaná desiata, ktorá zasýti a nepotrebuje žiadnu prípravu.', 'Sladko-slaná svačina, která zasytí a nevyžaduje žádnou přípravu.', array_to_string(array['Jablko umy a nakrájaj na mesiačiky.', 'Arašidové maslo daj do misky na namáčanie.', 'Podávaj spolu.']::text[], chr(10)), array_to_string(array['Jablko omyj a nakrájej na měsíčky.', 'Arašídové máslo dej do misky na namáčení.', 'Podávej společně.']::text[], chr(10)), 1, 3, array['rýchle', 'vegetariánske', 'sladké']::text[], array['rychlé', 'vegetariánské', 'sladké']::text[], array['desiata', 'olovrant']::text[]),
    ('fitpilot:tvarohova-natierka-razny-chlieb', 'Tvarohová nátierka na ražnom chlebe', 'Tvarohová pomazánka na žitném chlebu', 'Osviežujúca pikantná nátierka z tvarohu, cesnaku a papriky.', 'Osvěžující pikantní pomazánka z tvarohu, česneku a papriky.', array_to_string(array['Tvaroh rozmiešaj s pretlačeným cesnakom, soľou a korením.', 'Papriku nakrájaj na drobné kocky a vmiešaj.', 'Natri na chlieb a ozdob uhorkou.']::text[], chr(10)), array_to_string(array['Tvaroh rozmíchej s prolisovaným česnekem, solí a pepřem.', 'Papriku nakrájej na drobné kostičky a vmíchej.', 'Namaž na chléb a ozdob okurkou.']::text[], chr(10)), 1, 8, array['vysoký proteín', 'rýchle', 'vegetariánske']::text[], array['vysoký protein', 'rychlé', 'vegetariánské']::text[], array['desiata', 'olovrant', 'vecera']::text[]),
    ('fitpilot:tuniakova-pomazanka', 'Tuniaková nátierka s jogurtom', 'Tuňáková pomazánka s jogurtem', 'Ľahká nátierka bez majonézy, s množstvom bielkovín.', 'Lehká pomazánka bez majonézy a s množstvím bílkovin.', array_to_string(array['Tuniaka scedi a rozdrv vidličkou.', 'Zmiešaj s jogurtom, citrónovou šťavou, soľou a korením.', 'Natri na chlieb a podávaj s plátkami uhorky.']::text[], chr(10)), array_to_string(array['Tuňáka sceď a rozmačkej vidličkou.', 'Smíchej s jogurtem, citronovou šťávou, solí a pepřem.', 'Namaž na chléb a podávej s plátky okurky.']::text[], chr(10)), 1, 8, array['vysoký proteín', 'rýchle']::text[], array['vysoký protein', 'rychlé']::text[], array['desiata', 'olovrant', 'vecera']::text[]),
    ('fitpilot:datlove-kakaove-gulky', 'Datľovo-kakaové guľky', 'Datlovo-kakaové kuličky', 'Energetické guľky bez pečenia na prípravu dopredu.', 'Energetické kuličky bez pečení k přípravě předem.', array_to_string(array['Datle namoč na 10 minút do teplej vody, potom scedi.', 'Datle, vločky, arašidové maslo a kakao rozmixuj na lepivú hmotu.', 'Vytvaruj 12 guľôčok a uchovávaj v chladničke až týždeň.']::text[], chr(10)), array_to_string(array['Datle namoč na 10 minut do teplé vody, poté sceď.', 'Datle, vločky, arašídové máslo a kakao rozmixuj na lepivou hmotu.', 'Vytvaruj 12 kuliček a uchovávej v lednici až týden.']::text[], chr(10)), 6, 15, array['meal prep', 'vegánske', 'sladké']::text[], array['meal prep', 'veganské', 'sladké']::text[], array['desiata', 'olovrant']::text[]),
    ('fitpilot:ricotta-hruska-orechy', 'Ricotta s hruškou a orechmi', 'Ricotta s hruškou a ořechy', 'Krémová desiata s jemnou sladkosťou ovocia.', 'Krémová svačina s jemnou sladkostí ovoce.', array_to_string(array['Ricottu daj do misky.', 'Hrušku nakrájaj na kocky a pridaj.', 'Pokvapkaj medom a posyp orechmi.']::text[], chr(10)), array_to_string(array['Ricottu dej do misky.', 'Hrušku nakrájej na kostky a přidej.', 'Pokapej medem a posyp ořechy.']::text[], chr(10)), 1, 5, array['rýchle', 'vegetariánske', 'sladké']::text[], array['rychlé', 'vegetariánské', 'sladké']::text[], array['desiata', 'olovrant']::text[]),
    ('fitpilot:morcacie-rolky-tvaroh', 'Morčacie rolky s tvarohom a uhorkou', 'Krůtí rolky s tvarohem a okurkou', 'Nízkosacharidová desiata plná bielkovín.', 'Nízkosacharidová svačina plná bílkovin.', array_to_string(array['Plátky šunky rozlož na dosku.', 'Potri tvarohom s troškou soli a korenia.', 'Pridaj uhorku nakrájanú na tyčinky, zroluj a nakrájaj.']::text[], chr(10)), array_to_string(array['Plátky šunky rozlož na prkénko.', 'Potři tvarohem s troškou soli a pepře.', 'Přidej okurku nakrájenou na tyčinky, sroluj a nakrájej.']::text[], chr(10)), 1, 8, array['vysoký proteín', 'nízke sacharidy', 'rýchle']::text[], array['vysoký protein', 'nízké sacharidy', 'rychlé']::text[], array['desiata', 'olovrant', 'vecera']::text[]),
    ('fitpilot:banan-tvaroh-kakao', 'Banán s tvarohom a kakaom', 'Banán s tvarohem a kakaem', 'Sladká desiata s čokoládovou príchuťou a vysokým obsahom bielkovín.', 'Sladká svačina s čokoládovou příchutí a vysokým obsahem bílkovin.', array_to_string(array['Tvaroh vyšľahaj s kakaom do hladka.', 'Banán nakrájaj na kolieska.', 'Poukladaj do pohára striedavo tvaroh a banán.']::text[], chr(10)), array_to_string(array['Tvaroh vyšlehej s kakaem dohladka.', 'Banán nakrájej na kolečka.', 'Naskládej do sklenice střídavě tvaroh a banán.']::text[], chr(10)), 1, 5, array['vysoký proteín', 'rýchle', 'vegetariánske', 'sladké']::text[], array['vysoký protein', 'rychlé', 'vegetariánské', 'sladké']::text[], array['desiata', 'olovrant']::text[]),
    ('fitpilot:pecene-cicerky', 'Chrumkavý pečený cícer', 'Křupavá pečená cizrna', 'Slaná chrumkavá desiata namiesto chipsov.', 'Slaná křupavá svačina místo brambůrků.', array_to_string(array['Rúru predhrej na 200 °C. Cícer scedi a poriadne osuš utierkou.', 'Premiešaj s olejom, soľou a paprikou a rozlož na plech.', 'Peč 25–30 minút, kým nie je chrumkavý; v polovici premiešaj.']::text[], chr(10)), array_to_string(array['Troubu předehřej na 200 °C. Cizrnu sceď a pořádně osuš utěrkou.', 'Promíchej s olejem, solí a paprikou a rozlož na plech.', 'Peč 25–30 minut, dokud není křupavá; v polovině promíchej.']::text[], chr(10)), 2, 30, array['vegánske', 'meal prep']::text[], array['veganské', 'meal prep']::text[], array['desiata', 'olovrant']::text[])
  ),
  lines (ext_id, ord, food_ext, grams, pieces) as (
    values
    ('fitpilot:ovsena-kasa-banan-arasidy', 1, 'ciqual:9311', 50, null),
    ('fitpilot:ovsena-kasa-banan-arasidy', 2, 'ciqual:19041', 200, null),
    ('fitpilot:ovsena-kasa-banan-arasidy', 3, 'ciqual:13005', 120, 1),
    ('fitpilot:ovsena-kasa-banan-arasidy', 4, 'ciqual:15202', 15, null),
    ('fitpilot:proteinova-ovsena-kasa-tvaroh', 1, 'ciqual:9311', 50, null),
    ('fitpilot:proteinova-ovsena-kasa-tvaroh', 2, 'ciqual:19050', 150, null),
    ('fitpilot:proteinova-ovsena-kasa-tvaroh', 3, 'fitpilot:tvaroh-odtucneny', 120, null),
    ('fitpilot:proteinova-ovsena-kasa-tvaroh', 4, 'ciqual:13015', 80, null),
    ('fitpilot:proteinova-ovsena-kasa-tvaroh', 5, 'ciqual:31008', 6, null),
    ('fitpilot:overnight-oats-cucoriedky', 1, 'ciqual:9311', 50, null),
    ('fitpilot:overnight-oats-cucoriedky', 2, 'ciqual:19594', 120, null),
    ('fitpilot:overnight-oats-cucoriedky', 3, 'ciqual:19041', 100, null),
    ('fitpilot:overnight-oats-cucoriedky', 4, 'ciqual:15047', 10, null),
    ('fitpilot:overnight-oats-cucoriedky', 5, 'ciqual:13028', 80, null),
    ('fitpilot:overnight-oats-cucoriedky', 6, 'ciqual:31008', 8, null),
    ('fitpilot:omeleta-spenat-feta', 1, 'ciqual:22000', 165, 3),
    ('fitpilot:omeleta-spenat-feta', 2, 'ciqual:20059', 70, null),
    ('fitpilot:omeleta-spenat-feta', 3, 'ciqual:12066', 30, null),
    ('fitpilot:omeleta-spenat-feta', 4, 'ciqual:17270', 5, null),
    ('fitpilot:miesane-vajicka-celozrnny-chlieb', 1, 'ciqual:22000', 165, 3),
    ('fitpilot:miesane-vajicka-celozrnny-chlieb', 2, 'ciqual:7110', 80, 2),
    ('fitpilot:miesane-vajicka-celozrnny-chlieb', 3, 'ciqual:20047', 120, null),
    ('fitpilot:miesane-vajicka-celozrnny-chlieb', 4, 'ciqual:17270', 5, null),
    ('fitpilot:ovsene-palacinky-tvaroh', 1, 'ciqual:9311', 70, null),
    ('fitpilot:ovsene-palacinky-tvaroh', 2, 'ciqual:13005', 240, 2),
    ('fitpilot:ovsene-palacinky-tvaroh', 3, 'ciqual:22000', 110, 2),
    ('fitpilot:ovsene-palacinky-tvaroh', 4, 'fitpilot:tvaroh-jemny', 120, null),
    ('fitpilot:ovsene-palacinky-tvaroh', 5, 'ciqual:13015', 80, null),
    ('fitpilot:ovsene-palacinky-tvaroh', 6, 'ciqual:17130', 6, null),
    ('fitpilot:tvarohova-misa-ovocie-orechy', 1, 'fitpilot:tvaroh-jemny', 200, null),
    ('fitpilot:tvarohova-misa-ovocie-orechy', 2, 'ciqual:13014', 100, null),
    ('fitpilot:tvarohova-misa-ovocie-orechy', 3, 'ciqual:15005', 15, null),
    ('fitpilot:tvarohova-misa-ovocie-orechy', 4, 'ciqual:31008', 6, null),
    ('fitpilot:jogurt-vlocky-ovocie', 1, 'ciqual:19594', 250, null),
    ('fitpilot:jogurt-vlocky-ovocie', 2, 'ciqual:9311', 30, null),
    ('fitpilot:jogurt-vlocky-ovocie', 3, 'ciqual:13028', 80, null),
    ('fitpilot:jogurt-vlocky-ovocie', 4, 'ciqual:15011', 10, null),
    ('fitpilot:avokadovy-toast-vajce', 1, 'ciqual:7110', 80, 2),
    ('fitpilot:avokadovy-toast-vajce', 2, 'ciqual:13004', 75, null),
    ('fitpilot:avokadovy-toast-vajce', 3, 'ciqual:22010', 100, 2),
    ('fitpilot:avokadovy-toast-vajce', 4, 'ciqual:20047', 60, null),
    ('fitpilot:avokadovy-toast-vajce', 5, 'ciqual:13009', 10, null),
    ('fitpilot:frittata-tuniak-cuketa', 1, 'ciqual:22000', 220, 4),
    ('fitpilot:frittata-tuniak-cuketa', 2, 'ciqual:26039', 100, null),
    ('fitpilot:frittata-tuniak-cuketa', 3, 'ciqual:20020', 200, null),
    ('fitpilot:frittata-tuniak-cuketa', 4, 'ciqual:20087', 100, null),
    ('fitpilot:frittata-tuniak-cuketa', 5, 'ciqual:12120', 15, null),
    ('fitpilot:frittata-tuniak-cuketa', 6, 'ciqual:17270', 8, null),
    ('fitpilot:pohankova-kasa-jablko-orechy', 1, 'ciqual:9380', 60, null),
    ('fitpilot:pohankova-kasa-jablko-orechy', 2, 'ciqual:19041', 200, null),
    ('fitpilot:pohankova-kasa-jablko-orechy', 3, 'ciqual:13122', 150, 1),
    ('fitpilot:pohankova-kasa-jablko-orechy', 4, 'ciqual:15005', 15, null),
    ('fitpilot:pohankova-kasa-jablko-orechy', 5, 'ciqual:31008', 6, null),
    ('fitpilot:chia-puding-tvaroh-maliny', 1, 'ciqual:15047', 25, null),
    ('fitpilot:chia-puding-tvaroh-maliny', 2, 'ciqual:19050', 150, null),
    ('fitpilot:chia-puding-tvaroh-maliny', 3, 'fitpilot:tvaroh-odtucneny', 100, null),
    ('fitpilot:chia-puding-tvaroh-maliny', 4, 'ciqual:13015', 80, null),
    ('fitpilot:chia-puding-tvaroh-maliny', 5, 'ciqual:31008', 6, null),
    ('fitpilot:snidanova-miska-sladke-zemiaky', 1, 'ciqual:4102', 200, null),
    ('fitpilot:snidanova-miska-sladke-zemiaky', 2, 'ciqual:20059', 60, null),
    ('fitpilot:snidanova-miska-sladke-zemiaky', 3, 'ciqual:22000', 110, 2),
    ('fitpilot:snidanova-miska-sladke-zemiaky', 4, 'ciqual:12066', 20, null),
    ('fitpilot:snidanova-miska-sladke-zemiaky', 5, 'ciqual:17270', 6, null),
    ('fitpilot:sendvic-morcacia-sunka-tvaroh', 1, 'ciqual:7110', 80, 2),
    ('fitpilot:sendvic-morcacia-sunka-tvaroh', 2, 'fitpilot:tvaroh-jemny', 60, null),
    ('fitpilot:sendvic-morcacia-sunka-tvaroh', 3, 'ciqual:28964', 60, null),
    ('fitpilot:sendvic-morcacia-sunka-tvaroh', 4, 'ciqual:20019', 60, null),
    ('fitpilot:sendvic-morcacia-sunka-tvaroh', 5, 'ciqual:20047', 50, null),
    ('fitpilot:bananovo-ovsene-muffiny', 1, 'ciqual:9311', 150, null),
    ('fitpilot:bananovo-ovsene-muffiny', 2, 'ciqual:13005', 240, 2),
    ('fitpilot:bananovo-ovsene-muffiny', 3, 'ciqual:22000', 165, 3),
    ('fitpilot:bananovo-ovsene-muffiny', 4, 'fitpilot:tvaroh-jemny', 150, null),
    ('fitpilot:bananovo-ovsene-muffiny', 5, 'ciqual:31008', 20, null),
    ('fitpilot:bananovo-ovsene-muffiny', 6, 'ciqual:13028', 60, null),
    ('fitpilot:pecene-kuracie-stehna-zelenina', 1, 'ciqual:36024', 200, null),
    ('fitpilot:pecene-kuracie-stehna-zelenina', 2, 'ciqual:4008', 200, null),
    ('fitpilot:pecene-kuracie-stehna-zelenina', 3, 'ciqual:20009', 140, 2),
    ('fitpilot:pecene-kuracie-stehna-zelenina', 4, 'ciqual:20034', 50, null),
    ('fitpilot:pecene-kuracie-stehna-zelenina', 5, 'ciqual:17130', 8, null),
    ('fitpilot:pstruh-citron-zemiaky-fazulka', 1, 'ciqual:27009', 180, null),
    ('fitpilot:pstruh-citron-zemiaky-fazulka', 2, 'ciqual:4003', 220, null),
    ('fitpilot:pstruh-citron-zemiaky-fazulka', 3, 'ciqual:20320', 120, null),
    ('fitpilot:pstruh-citron-zemiaky-fazulka', 4, 'ciqual:16400', 6, null),
    ('fitpilot:pstruh-citron-zemiaky-fazulka', 5, 'ciqual:13009', 15, null),
    ('fitpilot:omeleta-mozzarella-zelenina', 1, 'ciqual:22000', 220, 4),
    ('fitpilot:omeleta-mozzarella-zelenina', 2, 'ciqual:19590', 40, null),
    ('fitpilot:omeleta-mozzarella-zelenina', 3, 'ciqual:20047', 100, null),
    ('fitpilot:omeleta-mozzarella-zelenina', 4, 'ciqual:20056', 80, null),
    ('fitpilot:omeleta-mozzarella-zelenina', 5, 'ciqual:17270', 5, null),
    ('fitpilot:cuketove-placky-tvaroh', 1, 'ciqual:20020', 500, null),
    ('fitpilot:cuketove-placky-tvaroh', 2, 'ciqual:22000', 165, 3),
    ('fitpilot:cuketove-placky-tvaroh', 3, 'ciqual:9436', 60, null),
    ('fitpilot:cuketove-placky-tvaroh', 4, 'ciqual:12120', 30, null),
    ('fitpilot:cuketove-placky-tvaroh', 5, 'fitpilot:tvaroh-jemny', 160, null),
    ('fitpilot:cuketove-placky-tvaroh', 6, 'ciqual:17130', 12, null),
    ('fitpilot:plnene-papriky-mlete-maso', 1, 'ciqual:6250', 280, null),
    ('fitpilot:plnene-papriky-mlete-maso', 2, 'ciqual:9103', 160, null),
    ('fitpilot:plnene-papriky-mlete-maso', 3, 'ciqual:20087', 300, null),
    ('fitpilot:plnene-papriky-mlete-maso', 4, 'ciqual:20047', 250, null),
    ('fitpilot:plnene-papriky-mlete-maso', 5, 'ciqual:20034', 80, null),
    ('fitpilot:plnene-papriky-mlete-maso', 6, 'ciqual:19590', 40, null),
    ('fitpilot:hovadzie-brokolica-ryza', 1, 'ciqual:6206', 150, null),
    ('fitpilot:hovadzie-brokolica-ryza', 2, 'ciqual:20302', 150, null),
    ('fitpilot:hovadzie-brokolica-ryza', 3, 'ciqual:20087', 80, null),
    ('fitpilot:hovadzie-brokolica-ryza', 4, 'ciqual:9125', 150, null),
    ('fitpilot:hovadzie-brokolica-ryza', 5, 'ciqual:17130', 8, null),
    ('fitpilot:kuracie-parmezan-zelenina', 1, 'ciqual:36017', 170, null),
    ('fitpilot:kuracie-parmezan-zelenina', 2, 'ciqual:12120', 15, null),
    ('fitpilot:kuracie-parmezan-zelenina', 3, 'ciqual:20020', 150, null),
    ('fitpilot:kuracie-parmezan-zelenina', 4, 'ciqual:20047', 120, null),
    ('fitpilot:kuracie-parmezan-zelenina', 5, 'ciqual:17270', 8, null),
    ('fitpilot:krevetovy-salat-avokado', 1, 'ciqual:10059', 150, null),
    ('fitpilot:krevetovy-salat-avokado', 2, 'ciqual:13004', 75, null),
    ('fitpilot:krevetovy-salat-avokado', 3, 'ciqual:20217', 40, null),
    ('fitpilot:krevetovy-salat-avokado', 4, 'ciqual:20047', 100, null),
    ('fitpilot:krevetovy-salat-avokado', 5, 'ciqual:7110', 40, 1),
    ('fitpilot:krevetovy-salat-avokado', 6, 'ciqual:17270', 5, null),
    ('fitpilot:krevetovy-salat-avokado', 7, 'ciqual:13009', 10, null),
    ('fitpilot:pecene-tofu-quinoa-zelenina', 1, 'ciqual:20904', 150, null),
    ('fitpilot:pecene-tofu-quinoa-zelenina', 2, 'ciqual:9341', 150, null),
    ('fitpilot:pecene-tofu-quinoa-zelenina', 3, 'ciqual:20302', 100, null),
    ('fitpilot:pecene-tofu-quinoa-zelenina', 4, 'ciqual:20087', 80, null),
    ('fitpilot:pecene-tofu-quinoa-zelenina', 5, 'ciqual:17130', 7, null),
    ('fitpilot:zapekany-karfiol-sunka-syr', 1, 'ciqual:20016', 500, null),
    ('fitpilot:zapekany-karfiol-sunka-syr', 2, 'ciqual:28964', 120, null),
    ('fitpilot:zapekany-karfiol-sunka-syr', 3, 'ciqual:19590', 80, null),
    ('fitpilot:zapekany-karfiol-sunka-syr', 4, 'ciqual:22000', 110, 2),
    ('fitpilot:zapekany-karfiol-sunka-syr', 5, 'ciqual:19431', 60, null),
    ('fitpilot:tuniakove-placky-zemiaky', 1, 'ciqual:26039', 160, null),
    ('fitpilot:tuniakove-placky-zemiaky', 2, 'ciqual:22000', 55, 1),
    ('fitpilot:tuniakove-placky-zemiaky', 3, 'ciqual:9311', 30, null),
    ('fitpilot:tuniakove-placky-zemiaky', 4, 'ciqual:20034', 30, null),
    ('fitpilot:tuniakove-placky-zemiaky', 5, 'ciqual:4003', 150, null),
    ('fitpilot:tuniakove-placky-zemiaky', 6, 'ciqual:20019', 100, null),
    ('fitpilot:tuniakove-placky-zemiaky', 7, 'ciqual:17130', 6, null),
    ('fitpilot:fazulove-chilli-ryza', 1, 'ciqual:6250', 250, null),
    ('fitpilot:fazulove-chilli-ryza', 2, 'ciqual:20503', 300, null),
    ('fitpilot:fazulove-chilli-ryza', 3, 'ciqual:20047', 400, null),
    ('fitpilot:fazulove-chilli-ryza', 4, 'ciqual:20066', 100, null),
    ('fitpilot:fazulove-chilli-ryza', 5, 'ciqual:20034', 100, null),
    ('fitpilot:fazulove-chilli-ryza', 6, 'ciqual:20087', 150, null),
    ('fitpilot:fazulove-chilli-ryza', 7, 'ciqual:9125', 300, null),
    ('fitpilot:fazulove-chilli-ryza', 8, 'ciqual:17130', 10, null),
    ('fitpilot:morcacie-gulky-cestoviny', 1, 'ciqual:36304', 150, null),
    ('fitpilot:morcacie-gulky-cestoviny', 2, 'ciqual:22000', 55, 1),
    ('fitpilot:morcacie-gulky-cestoviny', 3, 'ciqual:20034', 40, null),
    ('fitpilot:morcacie-gulky-cestoviny', 4, 'ciqual:20047', 250, null),
    ('fitpilot:morcacie-gulky-cestoviny', 5, 'ciqual:9811', 150, null),
    ('fitpilot:morcacie-gulky-cestoviny', 6, 'ciqual:12120', 10, null),
    ('fitpilot:morcacie-gulky-cestoviny', 7, 'ciqual:17270', 6, null),
    ('fitpilot:zapekane-sladke-zemiaky-tvaroh-spenat', 1, 'ciqual:4101', 250, null),
    ('fitpilot:zapekane-sladke-zemiaky-tvaroh-spenat', 2, 'fitpilot:tvaroh-jemny', 120, null),
    ('fitpilot:zapekane-sladke-zemiaky-tvaroh-spenat', 3, 'ciqual:20059', 80, null),
    ('fitpilot:zapekane-sladke-zemiaky-tvaroh-spenat', 4, 'ciqual:12066', 30, null),
    ('fitpilot:zapekane-sladke-zemiaky-tvaroh-spenat', 5, 'ciqual:11000', 4, 1),
    ('fitpilot:zapekane-sladke-zemiaky-tvaroh-spenat', 6, 'ciqual:17270', 4, null),
    ('fitpilot:hovadzi-steak-spargla-zemiaky', 1, 'ciqual:6116', 150, null),
    ('fitpilot:hovadzi-steak-spargla-zemiaky', 2, 'ciqual:4026', 200, null),
    ('fitpilot:hovadzi-steak-spargla-zemiaky', 3, 'ciqual:20299', 120, null),
    ('fitpilot:hovadzi-steak-spargla-zemiaky', 4, 'ciqual:16400', 8, null),
    ('fitpilot:kuracie-prsia-ryza-brokolica', 1, 'ciqual:36017', 150, null),
    ('fitpilot:kuracie-prsia-ryza-brokolica', 2, 'ciqual:9125', 200, null),
    ('fitpilot:kuracie-prsia-ryza-brokolica', 3, 'ciqual:20302', 150, null),
    ('fitpilot:kuracie-prsia-ryza-brokolica', 4, 'ciqual:17270', 8, null),
    ('fitpilot:kuracie-kari-ryza', 1, 'ciqual:36017', 150, null),
    ('fitpilot:kuracie-kari-ryza', 2, 'ciqual:20034', 60, null),
    ('fitpilot:kuracie-kari-ryza', 3, 'ciqual:20087', 80, null),
    ('fitpilot:kuracie-kari-ryza', 4, 'ciqual:19431', 40, null),
    ('fitpilot:kuracie-kari-ryza', 5, 'ciqual:9125', 180, null),
    ('fitpilot:kuracie-kari-ryza', 6, 'ciqual:17130', 6, null),
    ('fitpilot:morcacie-cestoviny-cuketa', 1, 'ciqual:36304', 150, null),
    ('fitpilot:morcacie-cestoviny-cuketa', 2, 'ciqual:9871', 200, null),
    ('fitpilot:morcacie-cestoviny-cuketa', 3, 'ciqual:20020', 120, null),
    ('fitpilot:morcacie-cestoviny-cuketa', 4, 'ciqual:20047', 120, null),
    ('fitpilot:morcacie-cestoviny-cuketa', 5, 'ciqual:17270', 7, null),
    ('fitpilot:morcacie-cestoviny-cuketa', 6, 'ciqual:12120', 10, null),
    ('fitpilot:hovadzi-gulas-zemiaky', 1, 'ciqual:6206', 150, null),
    ('fitpilot:hovadzi-gulas-zemiaky', 2, 'ciqual:20034', 80, null),
    ('fitpilot:hovadzi-gulas-zemiaky', 3, 'ciqual:20087', 80, null),
    ('fitpilot:hovadzi-gulas-zemiaky', 4, 'ciqual:20047', 100, null),
    ('fitpilot:hovadzi-gulas-zemiaky', 5, 'ciqual:4003', 250, null),
    ('fitpilot:hovadzi-gulas-zemiaky', 6, 'ciqual:17130', 7, null),
    ('fitpilot:bolonske-cestoviny-fit', 1, 'ciqual:6250', 130, null),
    ('fitpilot:bolonske-cestoviny-fit', 2, 'ciqual:9811', 220, null),
    ('fitpilot:bolonske-cestoviny-fit', 3, 'ciqual:20034', 60, null),
    ('fitpilot:bolonske-cestoviny-fit', 4, 'ciqual:20009', 70, 1),
    ('fitpilot:bolonske-cestoviny-fit', 5, 'ciqual:20047', 200, null),
    ('fitpilot:bolonske-cestoviny-fit', 6, 'ciqual:12120', 10, null),
    ('fitpilot:bolonske-cestoviny-fit', 7, 'ciqual:17270', 6, null),
    ('fitpilot:losos-sladke-zemiaky-spargla', 1, 'ciqual:26036', 150, null),
    ('fitpilot:losos-sladke-zemiaky-spargla', 2, 'ciqual:4101', 200, null),
    ('fitpilot:losos-sladke-zemiaky-spargla', 3, 'ciqual:20299', 120, null),
    ('fitpilot:losos-sladke-zemiaky-spargla', 4, 'ciqual:17270', 7, null),
    ('fitpilot:losos-sladke-zemiaky-spargla', 5, 'ciqual:13009', 15, null),
    ('fitpilot:treska-zemiaky-fazulka', 1, 'ciqual:26043', 180, null),
    ('fitpilot:treska-zemiaky-fazulka', 2, 'ciqual:4003', 250, null),
    ('fitpilot:treska-zemiaky-fazulka', 3, 'ciqual:20320', 150, null),
    ('fitpilot:treska-zemiaky-fazulka', 4, 'ciqual:16400', 8, null),
    ('fitpilot:treska-zemiaky-fazulka', 5, 'ciqual:13009', 15, null),
    ('fitpilot:sosovicove-kari-ryza', 1, 'ciqual:20589', 200, null),
    ('fitpilot:sosovicove-kari-ryza', 2, 'ciqual:20034', 60, null),
    ('fitpilot:sosovicove-kari-ryza', 3, 'ciqual:20047', 150, null),
    ('fitpilot:sosovicove-kari-ryza', 4, 'ciqual:19431', 30, null),
    ('fitpilot:sosovicove-kari-ryza', 5, 'ciqual:9125', 150, null),
    ('fitpilot:sosovicove-kari-ryza', 6, 'ciqual:17130', 7, null),
    ('fitpilot:cicerovy-salat-feta', 1, 'ciqual:20507', 180, null),
    ('fitpilot:cicerovy-salat-feta', 2, 'ciqual:20019', 100, null),
    ('fitpilot:cicerovy-salat-feta', 3, 'ciqual:20047', 120, null),
    ('fitpilot:cicerovy-salat-feta', 4, 'ciqual:20217', 30, null),
    ('fitpilot:cicerovy-salat-feta', 5, 'ciqual:12066', 40, null),
    ('fitpilot:cicerovy-salat-feta', 6, 'ciqual:17270', 10, null),
    ('fitpilot:tofu-stir-fry-ryza', 1, 'ciqual:20904', 150, null),
    ('fitpilot:tofu-stir-fry-ryza', 2, 'ciqual:20302', 120, null),
    ('fitpilot:tofu-stir-fry-ryza', 3, 'ciqual:20009', 70, 1),
    ('fitpilot:tofu-stir-fry-ryza', 4, 'ciqual:20087', 80, null),
    ('fitpilot:tofu-stir-fry-ryza', 5, 'ciqual:9125', 150, null),
    ('fitpilot:tofu-stir-fry-ryza', 6, 'ciqual:17130', 8, null),
    ('fitpilot:morcacie-kuskus-zelenina', 1, 'ciqual:36304', 150, null),
    ('fitpilot:morcacie-kuskus-zelenina', 2, 'ciqual:9683', 180, null),
    ('fitpilot:morcacie-kuskus-zelenina', 3, 'ciqual:20087', 80, null),
    ('fitpilot:morcacie-kuskus-zelenina', 4, 'ciqual:20020', 80, null),
    ('fitpilot:morcacie-kuskus-zelenina', 5, 'ciqual:17270', 7, null),
    ('fitpilot:quinoa-bowl-kuracie-avokado', 1, 'ciqual:36017', 130, null),
    ('fitpilot:quinoa-bowl-kuracie-avokado', 2, 'ciqual:9341', 180, null),
    ('fitpilot:quinoa-bowl-kuracie-avokado', 3, 'ciqual:13004', 50, null),
    ('fitpilot:quinoa-bowl-kuracie-avokado', 4, 'ciqual:20047', 100, null),
    ('fitpilot:quinoa-bowl-kuracie-avokado', 5, 'ciqual:20019', 60, null),
    ('fitpilot:quinoa-bowl-kuracie-avokado', 6, 'ciqual:17270', 7, null),
    ('fitpilot:bravcova-panenka-pecene-zemiaky', 1, 'ciqual:28204', 150, null),
    ('fitpilot:bravcova-panenka-pecene-zemiaky', 2, 'ciqual:4026', 250, null),
    ('fitpilot:bravcova-panenka-pecene-zemiaky', 3, 'ciqual:20116', 100, null),
    ('fitpilot:bravcova-panenka-pecene-zemiaky', 4, 'ciqual:17130', 10, null),
    ('fitpilot:tuniakovy-salat-cestoviny', 1, 'ciqual:26039', 200, null),
    ('fitpilot:tuniakovy-salat-cestoviny', 2, 'ciqual:9871', 360, null),
    ('fitpilot:tuniakovy-salat-cestoviny', 3, 'ciqual:20066', 100, null),
    ('fitpilot:tuniakovy-salat-cestoviny', 4, 'ciqual:20087', 140, null),
    ('fitpilot:tuniakovy-salat-cestoviny', 5, 'ciqual:20019', 140, null),
    ('fitpilot:tuniakovy-salat-cestoviny', 6, 'ciqual:19594', 80, null),
    ('fitpilot:tuniakovy-salat-cestoviny', 7, 'ciqual:17270', 10, null),
    ('fitpilot:pohankove-rizoto-huby-kuracie', 1, 'ciqual:9380', 70, null),
    ('fitpilot:pohankove-rizoto-huby-kuracie', 2, 'ciqual:36017', 130, null),
    ('fitpilot:pohankove-rizoto-huby-kuracie', 3, 'ciqual:20056', 150, null),
    ('fitpilot:pohankove-rizoto-huby-kuracie', 4, 'ciqual:20034', 50, null),
    ('fitpilot:pohankove-rizoto-huby-kuracie', 5, 'ciqual:12120', 10, null),
    ('fitpilot:pohankove-rizoto-huby-kuracie', 6, 'ciqual:17130', 7, null),
    ('fitpilot:proteinovy-smoothie-banan-tvaroh', 1, 'ciqual:19050', 250, null),
    ('fitpilot:proteinovy-smoothie-banan-tvaroh', 2, 'fitpilot:tvaroh-odtucneny', 150, null),
    ('fitpilot:proteinovy-smoothie-banan-tvaroh', 3, 'ciqual:13005', 120, 1),
    ('fitpilot:proteinovy-smoothie-banan-tvaroh', 4, 'ciqual:15202', 10, null),
    ('fitpilot:proteinovy-smoothie-banan-tvaroh', 5, 'ciqual:18100', 5, null),
    ('fitpilot:smoothie-jahody-kefir', 1, 'ciqual:19865', 250, null),
    ('fitpilot:smoothie-jahody-kefir', 2, 'ciqual:13014', 120, null),
    ('fitpilot:smoothie-jahody-kefir', 3, 'ciqual:9311', 25, null),
    ('fitpilot:smoothie-jahody-kefir', 4, 'ciqual:31008', 5, null),
    ('fitpilot:zeleny-smoothie-spenat-jogurt', 1, 'ciqual:20059', 50, null),
    ('fitpilot:zeleny-smoothie-spenat-jogurt', 2, 'ciqual:13005', 120, 1),
    ('fitpilot:zeleny-smoothie-spenat-jogurt', 3, 'ciqual:13122', 150, 1),
    ('fitpilot:zeleny-smoothie-spenat-jogurt', 4, 'ciqual:19594', 150, null),
    ('fitpilot:zeleny-smoothie-spenat-jogurt', 5, 'ciqual:15047', 8, null),
    ('fitpilot:tvarohovy-dezert-kakao-maliny', 1, 'fitpilot:tvaroh-odtucneny', 180, null),
    ('fitpilot:tvarohovy-dezert-kakao-maliny', 2, 'ciqual:18100', 8, null),
    ('fitpilot:tvarohovy-dezert-kakao-maliny', 3, 'ciqual:31008', 8, null),
    ('fitpilot:tvarohovy-dezert-kakao-maliny', 4, 'ciqual:13015', 80, null),
    ('fitpilot:tvarohovy-dezert-kakao-maliny', 5, 'ciqual:31074', 12, null),
    ('fitpilot:pecene-jablko-tvaroh-skorica', 1, 'ciqual:13122', 150, 1),
    ('fitpilot:pecene-jablko-tvaroh-skorica', 2, 'fitpilot:tvaroh-jemny', 100, null),
    ('fitpilot:pecene-jablko-tvaroh-skorica', 3, 'ciqual:31008', 8, null),
    ('fitpilot:pecene-jablko-tvaroh-skorica', 4, 'ciqual:15005', 10, null),
    ('fitpilot:cokoladovy-chia-puding', 1, 'ciqual:15047', 30, null),
    ('fitpilot:cokoladovy-chia-puding', 2, 'ciqual:19041', 200, null),
    ('fitpilot:cokoladovy-chia-puding', 3, 'ciqual:18100', 8, null),
    ('fitpilot:cokoladovy-chia-puding', 4, 'ciqual:31034', 8, null),
    ('fitpilot:cokoladovy-chia-puding', 5, 'ciqual:13005', 120, 1),
    ('fitpilot:jogurt-jahody-mandle', 1, 'ciqual:19594', 200, null),
    ('fitpilot:jogurt-jahody-mandle', 2, 'ciqual:13014', 100, null),
    ('fitpilot:jogurt-jahody-mandle', 3, 'ciqual:15000', 15, null),
    ('fitpilot:tvaroh-med-orechy', 1, 'fitpilot:tvaroh-jemny', 150, null),
    ('fitpilot:tvaroh-med-orechy', 2, 'ciqual:31008', 6, null),
    ('fitpilot:tvaroh-med-orechy', 3, 'ciqual:15005', 15, null),
    ('fitpilot:hummus-zelenina', 1, 'ciqual:25621', 60, null),
    ('fitpilot:hummus-zelenina', 2, 'ciqual:20009', 140, 2),
    ('fitpilot:hummus-zelenina', 3, 'ciqual:20019', 100, null),
    ('fitpilot:hummus-zelenina', 4, 'ciqual:20087', 75, null),
    ('fitpilot:vajce-natvrdo-zelenina', 1, 'ciqual:22010', 100, 2),
    ('fitpilot:vajce-natvrdo-zelenina', 2, 'ciqual:20019', 100, null),
    ('fitpilot:vajce-natvrdo-zelenina', 3, 'ciqual:20087', 75, null),
    ('fitpilot:jablko-arasidove-maslo', 1, 'ciqual:13122', 150, 1),
    ('fitpilot:jablko-arasidove-maslo', 2, 'ciqual:15202', 20, null),
    ('fitpilot:tvarohova-natierka-razny-chlieb', 1, 'fitpilot:tvaroh-jemny', 100, null),
    ('fitpilot:tvarohova-natierka-razny-chlieb', 2, 'ciqual:7125', 80, null),
    ('fitpilot:tvarohova-natierka-razny-chlieb', 3, 'ciqual:20087', 50, null),
    ('fitpilot:tvarohova-natierka-razny-chlieb', 4, 'ciqual:11000', 4, 1),
    ('fitpilot:tvarohova-natierka-razny-chlieb', 5, 'ciqual:20019', 50, null),
    ('fitpilot:tuniakova-pomazanka', 1, 'ciqual:26039', 80, null),
    ('fitpilot:tuniakova-pomazanka', 2, 'ciqual:19594', 50, null),
    ('fitpilot:tuniakova-pomazanka', 3, 'ciqual:7125', 80, null),
    ('fitpilot:tuniakova-pomazanka', 4, 'ciqual:20019', 60, null),
    ('fitpilot:tuniakova-pomazanka', 5, 'ciqual:13009', 5, null),
    ('fitpilot:datlove-kakaove-gulky', 1, 'ciqual:13011', 64, 8),
    ('fitpilot:datlove-kakaove-gulky', 2, 'ciqual:9311', 60, null),
    ('fitpilot:datlove-kakaove-gulky', 3, 'ciqual:15202', 40, null),
    ('fitpilot:datlove-kakaove-gulky', 4, 'ciqual:18100', 10, null),
    ('fitpilot:ricotta-hruska-orechy', 1, 'ciqual:19585', 100, null),
    ('fitpilot:ricotta-hruska-orechy', 2, 'ciqual:13037', 160, 1),
    ('fitpilot:ricotta-hruska-orechy', 3, 'ciqual:15005', 10, null),
    ('fitpilot:ricotta-hruska-orechy', 4, 'ciqual:31008', 5, null),
    ('fitpilot:morcacie-rolky-tvaroh', 1, 'ciqual:28964', 80, null),
    ('fitpilot:morcacie-rolky-tvaroh', 2, 'fitpilot:tvaroh-jemny', 60, null),
    ('fitpilot:morcacie-rolky-tvaroh', 3, 'ciqual:20019', 80, null),
    ('fitpilot:banan-tvaroh-kakao', 1, 'fitpilot:tvaroh-odtucneny', 150, null),
    ('fitpilot:banan-tvaroh-kakao', 2, 'ciqual:13005', 120, 1),
    ('fitpilot:banan-tvaroh-kakao', 3, 'ciqual:18100', 6, null),
    ('fitpilot:pecene-cicerky', 1, 'ciqual:20507', 300, null),
    ('fitpilot:pecene-cicerky', 2, 'ciqual:17270', 8, null)
  ),
  resolved as (
    select
      l.ext_id,
      count(*) as n,
      count(f.id) as found,
      jsonb_agg(
        jsonb_build_object(
          'entry_id', 'l' || l.ord,
          'food_id', f.id::text,
          'food_name', f.name,
          'grams', l.grams,
          'kcal_100g', f.kcal_100g,
          'protein_100g', f.protein_100g,
          'carbs_100g', f.carbs_100g,
          'fat_100g', f.fat_100g
        )
        || case
             when l.pieces is not null
               then jsonb_build_object('portion_unit', 'piece', 'portion_qty', l.pieces, 'portion_base', 'g')
             else '{}'::jsonb
           end
        order by l.ord
      ) as ingredients
    from lines l
    left join public.foods f on f.external_id = l.food_ext and f.trainer_id is null
    group by l.ext_id
  )
insert into public.recipes (
  trainer_id, external_id, name, name_cs, description, description_cs, instructions, instructions_cs,
  servings, prep_minutes, tags, tags_cs, meal_slots, ingredients, visible_to_clients
)
select
  null, h.ext_id, h.name, h.name_cs, h.description, h.description_cs, h.instructions, h.instructions_cs,
  h.servings, h.prep_minutes, h.tags, h.tags_cs, h.meal_slots, r.ingredients, false
from hdr h
join resolved r on r.ext_id = h.ext_id
where r.n = r.found
on conflict (external_id) do update
  set name = excluded.name,
      name_cs = excluded.name_cs,
      description = excluded.description,
      description_cs = excluded.description_cs,
      instructions = excluded.instructions,
      instructions_cs = excluded.instructions_cs,
      servings = excluded.servings,
      prep_minutes = excluded.prep_minutes,
      tags = excluded.tags,
      tags_cs = excluded.tags_cs,
      meal_slots = excluded.meal_slots,
      ingredients = excluded.ingredients,
      updated_at = now()
  where recipes.trainer_id is null;

-- recepty, ktoré zo zdroja vypadli, sa zo SEEDu odstránia (kópie trénerov ostanú, copied_from sa vynuluje)
delete from public.recipes
where trainer_id is null and external_id like 'fitpilot:%' and external_id not in ('fitpilot:ovsena-kasa-banan-arasidy', 'fitpilot:proteinova-ovsena-kasa-tvaroh', 'fitpilot:overnight-oats-cucoriedky', 'fitpilot:omeleta-spenat-feta', 'fitpilot:miesane-vajicka-celozrnny-chlieb', 'fitpilot:ovsene-palacinky-tvaroh', 'fitpilot:tvarohova-misa-ovocie-orechy', 'fitpilot:jogurt-vlocky-ovocie', 'fitpilot:avokadovy-toast-vajce', 'fitpilot:frittata-tuniak-cuketa', 'fitpilot:pohankova-kasa-jablko-orechy', 'fitpilot:chia-puding-tvaroh-maliny', 'fitpilot:snidanova-miska-sladke-zemiaky', 'fitpilot:sendvic-morcacia-sunka-tvaroh', 'fitpilot:bananovo-ovsene-muffiny', 'fitpilot:pecene-kuracie-stehna-zelenina', 'fitpilot:pstruh-citron-zemiaky-fazulka', 'fitpilot:omeleta-mozzarella-zelenina', 'fitpilot:cuketove-placky-tvaroh', 'fitpilot:plnene-papriky-mlete-maso', 'fitpilot:hovadzie-brokolica-ryza', 'fitpilot:kuracie-parmezan-zelenina', 'fitpilot:krevetovy-salat-avokado', 'fitpilot:pecene-tofu-quinoa-zelenina', 'fitpilot:zapekany-karfiol-sunka-syr', 'fitpilot:tuniakove-placky-zemiaky', 'fitpilot:fazulove-chilli-ryza', 'fitpilot:morcacie-gulky-cestoviny', 'fitpilot:zapekane-sladke-zemiaky-tvaroh-spenat', 'fitpilot:hovadzi-steak-spargla-zemiaky', 'fitpilot:kuracie-prsia-ryza-brokolica', 'fitpilot:kuracie-kari-ryza', 'fitpilot:morcacie-cestoviny-cuketa', 'fitpilot:hovadzi-gulas-zemiaky', 'fitpilot:bolonske-cestoviny-fit', 'fitpilot:losos-sladke-zemiaky-spargla', 'fitpilot:treska-zemiaky-fazulka', 'fitpilot:sosovicove-kari-ryza', 'fitpilot:cicerovy-salat-feta', 'fitpilot:tofu-stir-fry-ryza', 'fitpilot:morcacie-kuskus-zelenina', 'fitpilot:quinoa-bowl-kuracie-avokado', 'fitpilot:bravcova-panenka-pecene-zemiaky', 'fitpilot:tuniakovy-salat-cestoviny', 'fitpilot:pohankove-rizoto-huby-kuracie', 'fitpilot:proteinovy-smoothie-banan-tvaroh', 'fitpilot:smoothie-jahody-kefir', 'fitpilot:zeleny-smoothie-spenat-jogurt', 'fitpilot:tvarohovy-dezert-kakao-maliny', 'fitpilot:pecene-jablko-tvaroh-skorica', 'fitpilot:cokoladovy-chia-puding', 'fitpilot:jogurt-jahody-mandle', 'fitpilot:tvaroh-med-orechy', 'fitpilot:hummus-zelenina', 'fitpilot:vajce-natvrdo-zelenina', 'fitpilot:jablko-arasidove-maslo', 'fitpilot:tvarohova-natierka-razny-chlieb', 'fitpilot:tuniakova-pomazanka', 'fitpilot:datlove-kakaove-gulky', 'fitpilot:ricotta-hruska-orechy', 'fitpilot:morcacie-rolky-tvaroh', 'fitpilot:banan-tvaroh-kakao', 'fitpilot:pecene-cicerky');

-- zhrnutie: koľko receptov knižnice je v DB a koľko sa preskočilo (chýbajúca potravina)
do $$
declare
  v_total integer := 63;
  v_in_db integer;
begin
  select count(*) into v_in_db from public.recipes where trainer_id is null and external_id like 'fitpilot:%';
  if v_in_db < v_total then
    raise notice 'Knižnica FitPilot: v DB % z % receptov; % preskočených (v foods chýba aspoň jedna potravina — spusti scripts/import-staples.mjs --apply a túto migráciu znova).', v_in_db, v_total, v_total - v_in_db;
  else
    raise notice 'Knižnica FitPilot: v DB všetkých % receptov.', v_total;
  end if;
end $$;
-- <<< SEED <<<
