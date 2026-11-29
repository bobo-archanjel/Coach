// i18n-ignore-file: testy šablón verejnej stránky trénera — texty z UI a vymyslené dáta
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { DEFAULT_TEMPLATE, SECTION_ANCHOR, TEMPLATES, TEMPLATE_IDS, coerceTemplate, isTemplateId, recipeFor, visibleSections } from "../lib/publicPage/templates";
import { PALETTE_IDS } from "../lib/publicPage/palettes";
import { descriptionPoints, splitPrice } from "../lib/publicPage/pricing";
import { SOCIAL_KINDS } from "../lib/publicPage/socials";
import type { PublicPageData } from "../lib/publicPage/types";
import skPublic from "../messages/sk/publicPage.json";
import csPublic from "../messages/cs/publicPage.json";
import { cachedSessionLogin } from "./helpers/sessionLogin";
import { adminClient, seedPublicPage, templateColumnExists, trainerIdByEmail, type Seeded } from "./helpers/publicPageSeed";

/**
 * Šablóny verejnej stránky (fáza 1): 4 vzhľady, jeden obsah. Čisté testy receptov + test so skutočnou DB
 * (QA tréner s Business; dočasné dáta sa po teste vrátia do pôvodného stavu). Farby stránky (palety, 0091)
 * testuje e2e/stranka-farby.spec.ts. Klasik 2.0: bez referencií, siete pod hlavným tlačidlom hrdinu, cenník
 * (variant „pricing“: veľká cena, body so ✓, zvýraznená služba, „Chcem toto“).
 *   E2E_TRAINER_EMAIL
 * Ak migrácia 0090 ešte nebehla (stĺpec `template` chýba), test ukladania šablóny sa preskočí; náhľady
 * (?sablona=) a vypnutý výber fungujú aj bez nej.
 */
try {
  process.loadEnvFile(".env.local");
} catch {
  /* bez .env.local sa DB testy preskočia */
}
const trainerEmail = process.env.E2E_TRAINER_EMAIL;
const PREVIEW = "/dashboard/nastavenia/stranka-nahlad";

// ------------------------------------------------------------------ čisté testy

test.describe("šablóny — recepty", () => {
  test("id, predvolená šablóna a kontrola hodnoty", () => {
    expect([...TEMPLATE_IDS]).toEqual(["klasik", "sport", "minimal", "wellness"]);
    expect(DEFAULT_TEMPLATE).toBe("klasik");
    for (const id of TEMPLATE_IDS) expect(isTemplateId(id), id).toBe(true);
    for (const bad of ["", "Klasik", "sport ", "retro", null, undefined, 3, {}, ["sport"]]) expect(isTemplateId(bad), String(bad)).toBe(false);
    expect(coerceTemplate("sport")).toBe("sport");
    expect(coerceTemplate("zle")).toBe("klasik");
    expect(coerceTemplate(undefined)).toBe("klasik");
  });

  test("každý recept má hrdinu na začiatku a kontakt práve raz na konci (lišta a päta sú pevné)", () => {
    for (const id of TEMPLATE_IDS) {
      const r = recipeFor(id);
      expect(r.id).toBe(id);
      const kinds = r.sections.map((s) => s.kind);
      expect(kinds[0], id).toBe("hero");
      expect(kinds.filter((k) => k === "contact"), id).toHaveLength(1);
      expect(kinds[kinds.length - 1], id).toBe("contact");
      expect(new Set(kinds).size, `${id}: sekcie sa neopakujú`).toBe(kinds.length);
      for (const s of r.sections) expect(s.variant.length, `${id}/${s.kind}`).toBeGreaterThan(0);
    }
    expect(Object.keys(TEMPLATES).sort()).toEqual([...TEMPLATE_IDS].sort());
  });

  test("tón je pevný: šport tmavý, ostatné svetlé (stránka nezávisí od témy appky ani telefónu)", () => {
    expect(recipeFor("sport").tone).toBe("dark");
    for (const id of ["klasik", "minimal", "wellness"] as const) expect(recipeFor(id).tone, id).toBe("light");
  });

  test("sekcie bez dát sa nevykreslia (ani v navigácii) a kotvy majú svoje id", () => {
    const empty = { bio: "", specializations: [], services: [], testimonials: [], galleryUrls: [] } as unknown as PublicPageData;
    for (const id of TEMPLATE_IDS) expect(visibleSections(recipeFor(id), empty).map((s) => s.kind), id).toEqual(["hero", "contact"]);
    const full = { ...empty, bio: "x", services: [{}], testimonials: [{}], galleryUrls: ["u"] } as unknown as PublicPageData;
    // Klasik referencie nemá (píše ich tréner — nepôsobia dôveryhodne), ostatné šablóny áno
    expect(visibleSections(recipeFor("klasik"), full).map((s) => SECTION_ANCHOR[s.kind])).toEqual(["top", "o-mne", "sluzby", "galeria", "kontakt"]);
    expect(visibleSections(recipeFor("sport"), full).map((s) => SECTION_ANCHOR[s.kind])).toContain("referencie");
  });

  test("Klasik 2.0: bez referencií, cenník „pricing“, siete v hrdinovi; ostatné šablóny majú referencie a siete v kontakte", () => {
    const klasik = recipeFor("klasik");
    expect(klasik.sections.map((s) => `${s.kind}:${s.variant}`)).toEqual(["hero:split", "about:split", "services:pricing", "gallery:grid", "contact:split"]);
    expect(klasik.socials).toBe("hero");
    for (const id of TEMPLATE_IDS.filter((x) => x !== "klasik")) {
      const r = recipeFor(id);
      expect(r.socials, id).toBe("contact");
      expect(r.sections.some((s) => s.kind === "testimonials"), id).toBe(true);
      expect(r.sections.some((s) => s.variant === "pricing"), id).toBe(false);
    }
  });

  test("cenník: cena sa delí pri prvej lomke (jednotka menšia), inak ostáva celá", () => {
    expect(splitPrice("35 € / hodina")).toEqual({ amount: "35 €", per: "/ hodina" });
    expect(splitPrice("od 49 € / mesiac")).toEqual({ amount: "od 49 €", per: "/ mesiac" });
    expect(splitPrice("35€/hod")).toEqual({ amount: "35€", per: "/hod" });
    // len PRVÁ lomka; zvyšok patrí jednotke
    expect(splitPrice("120 € / 4 týždne / osoba")).toEqual({ amount: "120 €", per: "/ 4 týždne / osoba" });
    // bez lomky, lomka na kraji, zlomok medzi číslicami, prázdne → celé ako suma
    for (const whole of ["zadarmo", "79 €", "/ mesiac", "49 € /", "1/2 hodiny za 20 €", "  ", ""]) expect(splitPrice(whole), whole).toEqual({ amount: whole.trim(), per: "" });
    // okraje sa orežú
    expect(splitPrice("  35 €  /  hodina  ")).toEqual({ amount: "35 €", per: "/  hodina" });
  });

  test("cenník: popis s 2+ riadkami = body (bez vlastných odrážok), jeden riadok = odsek", () => {
    expect(descriptionPoints("Plán tréningov\nTýždenná kontrola\n\nSprávy počas týždňa")).toEqual(["Plán tréningov", "Týždenná kontrola", "Správy počas týždňa"]);
    expect(descriptionPoints("- Plán\n• Kontrola\n✓ Správy\n* Jedálniček")).toEqual(["Plán", "Kontrola", "Správy", "Jedálniček"]);
    // pomlčka bez medzery (zľava) a číslovanie ostávajú
    expect(descriptionPoints("-20 % prvý mesiac\n2.5 hodiny týždenne")).toEqual(["-20 % prvý mesiac", "2.5 hodiny týždenne"]);
    for (const one of ["", "Hodina v štúdiu.", "Jeden riadok\n\n", "  \nLen jeden  \n "]) expect(descriptionPoints(one), JSON.stringify(one)).toBeNull();
  });

  test("preklady: názov a popis každej šablóny v sk aj cs", () => {
    for (const m of [skPublic, csPublic]) {
      for (const id of TEMPLATE_IDS) {
        expect(m.templates.names[id], id).toBeTruthy();
        expect(m.templates.descriptions[id], id).toBeTruthy();
      }
      expect(m.settings.errors.templateUnavailable).toBeTruthy();
      // cenník Klasiku
      for (const k of ["intro", "featured", "cta", "ctaLabel", "help", "helpLink"] as const) expect(m.pricing[k], k).toBeTruthy();
      expect(m.pricing.ctaLabel).toContain("{name}");
      expect(m.settings.serviceDescHint).toContain("Klasik");
    }
  });

  test("migrácia 0090: stĺpec, CHECK, RPC vracia template a oprávnenia ostávajú", () => {
    const sql = readFileSync("supabase/migrations/0090_public_page_template.sql", "utf8");
    expect(sql).toContain("add column if not exists template text not null default 'klasik'");
    expect(sql).toContain("template in ('klasik', 'sport', 'minimal', 'wellness')");
    expect(sql).toContain("'template', p.template");
    expect(sql).toContain("create or replace function public.get_public_trainer_page");
    expect(sql).toContain("revoke execute on function public.get_public_trainer_page(text) from public, anon, authenticated;");
    expect(sql).toContain("grant execute on function public.get_public_trainer_page(text) to service_role;");
    // zvyšok funkcie je zhodný s 0083 (okrem pridaného riadku)
    const old = readFileSync("supabase/migrations/0083_trainer_public_page.sql", "utf8");
    const body = (s: string) => s.slice(s.indexOf("select jsonb_build_object("), s.indexOf("limit 1;")).replace(/\s*'template', p\.template,/, "");
    expect(body(sql)).toBe(body(old));
  });

  test("migrácia 0091: palety, vlastná farba, zvýraznená služba, služba záujemcu; RPC = 0090 + nové kľúče, oprávnenia ostávajú", () => {
    const sql = readFileSync("supabase/migrations/0091_public_page_colors.sql", "utf8").replace(/\r\n/g, "\n");
    expect(sql).toContain("add column if not exists palette text not null default 'ocean'");
    // CHECK palety je zhodný so zoznamom v aplikácii (lib/publicPage/palettes.ts)
    expect(sql).toContain(`check (palette in (${PALETTE_IDS.map((id) => `'${id}'`).join(", ")}))`);
    expect(sql).toContain("add column if not exists page_accent text;");
    expect(sql).toContain("check (page_accent is null or page_accent ~ '^#[0-9a-f]{6}$')");
    expect(sql).toContain("add column if not exists featured boolean not null default false");
    expect(sql).toContain("add column if not exists service_name text not null default ''");
    expect(sql).toContain("check (char_length(service_name) <= 60)");
    // idempotentné CHECKy; žiadny unikátny index na zvýraznenú službu (upsert podľa pozície) ani nový update grant na záujemcov
    for (const c of ["trainer_public_profiles_palette_check", "trainer_public_profiles_page_accent_check", "trainer_leads_service_name_check"]) expect(sql).toContain(`drop constraint if exists ${c};`);
    expect(sql).not.toMatch(/create unique index/i);
    expect(sql).not.toMatch(/grant update/i);
    expect(sql).toContain("revoke execute on function public.get_public_trainer_page(text) from public, anon, authenticated;");
    expect(sql).toContain("grant execute on function public.get_public_trainer_page(text) to service_role;");
    // telo funkcie = 0090 + 'palette', 'page_accent' a 'featured' pri službe (nič iné sa nezmenilo)
    const prev = readFileSync("supabase/migrations/0090_public_page_template.sql", "utf8").replace(/\r\n/g, "\n");
    const body = (s: string) => s.slice(s.indexOf("create or replace function public.get_public_trainer_page"), s.indexOf("limit 1;"));
    const next = body(sql);
    expect(next).toContain("'template', p.template,\n    'palette', p.palette,\n    'page_accent', p.page_accent,");
    expect(next).toContain("'price_text', s.price_text, 'featured', s.featured)");
    expect(next.replace("\n    'palette', p.palette,\n    'page_accent', p.page_accent,", "").replace(", 'featured', s.featured)", ")")).toBe(body(prev));
  });
});

// ------------------------------------------------------------------ skutočná DB

test.describe.serial("šablóny — náhľad, výber a verejná stránka (DB)", () => {
  test.skip(!trainerEmail || !process.env.SUPABASE_SERVICE_ROLE_KEY, "Chýba E2E_TRAINER_EMAIL alebo service role.");

  const admin = trainerEmail ? adminClient() : null;
  let seeded: Seeded | null = null;
  let columnReady = false;

  test.beforeAll(async () => {
    if (!admin || !trainerEmail) return;
    const id = await trainerIdByEmail(admin, trainerEmail);
    columnReady = await templateColumnExists(admin);
    seeded = await seedPublicPage(admin, id, { handle: "qa-sablony" });
  });
  test.afterAll(async () => {
    await seeded?.restore();
  });
  test.beforeEach(async ({ page, baseURL }) => {
    await cachedSessionLogin(page, trainerEmail!, baseURL!);
  });

  async function noOverflow(page: import("@playwright/test").Page) {
    const w = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    expect(w.sw, `scrollWidth ${w.sw} > innerWidth ${w.iw}`).toBeLessThanOrEqual(w.iw);
  }

  for (const id of TEMPLATE_IDS) {
    test(`náhľad ?sablona=${id}: web (lišta, päta), formulár, bez pretečenia pri 320, 390, 768 a 1440`, async ({ page }) => {
      test.slow(); // 4 načítania náhľadu v dashboarde proti dev serveru
      for (const width of [320, 390, 768, 1440]) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(`${PREVIEW}?sablona=${id}`);
        const root = page.getByTestId("public-trainer-page");
        await expect(root).toHaveAttribute("data-template", id);
        await expect(root).toHaveAttribute("data-theme", recipeFor(id).tone);
        await expect(root.getByRole("heading", { level: 1 })).toHaveText("Maja Fitová");
        await expect(root.getByRole("note")).toContainText("zatiaľ nie je uložená");
        // web: lišta s odkazom na #kontakt, päta s „Stránka beží na FitPilot“ (v náhľade bez odkazu)
        await expect(root.locator("header").getByRole("link", { name: /^Chcem trénovať/ })).toHaveAttribute("href", "#kontakt");
        await expect(root.locator("footer")).toContainText("Stránka beží na FitPilot");
        await expect(root.getByTestId("powered-by-link")).toHaveCount(0);
        await expect(root.locator("main")).toBeVisible();
        // referencie len v šablónach, ktoré ich majú v recepte (Klasik nie)
        const withTestimonials = recipeFor(id).sections.some((s) => s.kind === "testimonials");
        if (width >= 900) {
          // na šírke sú odkazy sekcií v lište (len na existujúce sekcie)
          const nav = root.getByRole("navigation", { name: "Hlavná navigácia" });
          for (const l of ["O mne", "Služby", "Galéria", "Kontakt"]) await expect(nav.getByRole("link", { name: l, exact: true })).toBeVisible();
          await expect(nav.getByRole("link", { name: "Referencie", exact: true })).toHaveCount(withTestimonials ? 1 : 0);
        }
        // formulár záujemcu je v náhľade, ale vypnutý
        await expect(root.locator("#kontakt")).toBeVisible();
        await expect(root.locator("#kontakt").getByRole("button", { name: "Odoslať" })).toBeDisabled();
        // siete: v kontakte („Sleduj ma“) alebo v hrdinovi pod tlačidlom — podľa receptu
        const contactSocials = root.locator("#kontakt").getByText("Sleduj ma", { exact: true });
        if (recipeFor(id).socials === "contact") await expect(contactSocials).toBeVisible();
        else await expect(contactSocials).toHaveCount(0);
        // obsah: služby, referencie, galéria, fotka s alt textom
        await expect(root.getByRole("heading", { name: "Služby a ceny" })).toBeVisible();
        if (withTestimonials) await expect(root.getByText("Jana K.")).toBeAttached();
        else {
          await expect(root.getByText("Jana K.")).toHaveCount(0);
          await expect(root.locator("#referencie")).toHaveCount(0);
        }
        await expect(root.locator("img[alt^='Fotka 1 z galérie']")).toHaveCount(1);
        await expect(root.locator("img[alt='Maja Fitová']").first()).toBeAttached();
        await noOverflow(page);
      }
    });
  }

  test("náhľad: neplatná šablóna sa ignoruje, odkaz späť vedie na záložku stránky", async ({ page }) => {
    await page.goto(`${PREVIEW}?sablona=zle`);
    await expect(page.getByTestId("public-trainer-page")).toHaveAttribute("data-template", DEFAULT_TEMPLATE);
    await expect(page.getByRole("link", { name: "Späť do nastavení" })).toHaveAttribute("href", "/dashboard/nastavenia?sekcia=stranka");
  });

  test("výber v nastaveniach: 4 voľby, klávesnica, odkazy na náhľad", async ({ page }) => {
    await page.goto("/dashboard/nastavenia?sekcia=stranka");
    const picker = page.getByTestId("template-picker");
    await expect(picker.getByRole("heading", { name: "Vzhľad stránky" })).toBeVisible();
    const radios = picker.getByRole("group", { name: "Šablóna verejnej stránky" }).getByRole("radio");
    await expect(radios).toHaveCount(4);
    // šablóna s paletou (Klasik) nesie v náhľade aj vybranú paletu (keď migrácia 0091 prebehla)
    for (const id of TEMPLATE_IDS) {
      const href = `/dashboard/nastavenia/stranka-nahlad?sablona=${id}`;
      await expect(page.getByTestId(`template-preview-${id}`)).toHaveAttribute("href", recipeFor(id).colors === "palette" ? new RegExp(`^${href.replace(/[?]/g, "\\?")}(&paleta=ocean)?$`) : href);
    }
    if (!columnReady) {
      // pred migráciou 0090: výber je vypnutý a vysvetlený
      await expect(page.getByTestId("template-picker-note")).toContainText("Šablóny budú dostupné po aktualizácii databázy");
      await expect(radios.first()).toBeDisabled();
      return;
    }
    await expect(picker.getByRole("radio", { name: /Klasik/ })).toBeChecked();
    await picker.getByRole("radio", { name: /Klasik/ }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(picker.getByRole("radio", { name: /Šport/ })).toBeChecked();
  });

  test("uloženie šablóny sa prejaví v náhľade aj na verejnej stránke", async ({ page, baseURL }) => {
    test.skip(!columnReady, "Migrácia 0090 ešte nebehla (stĺpec template chýba) — ukladanie sa neskúša.");
    await admin!.from("trainer_public_profiles").update({ published: true }).eq("trainer_id", seeded!.trainerId);
    await page.goto("/dashboard/nastavenia?sekcia=stranka");
    const picker = page.getByTestId("template-picker");
    await picker.getByRole("radio", { name: /Wellness/ }).check();
    await picker.getByTestId("template-save").click();
    await expect(picker.getByText("Vzhľad stránky je uložený.")).toBeVisible();
    await expect(picker.locator("[data-template-option='wellness']").getByText("Aktívna")).toBeVisible();

    const { data } = await admin!.from("trainer_public_profiles").select("template").eq("trainer_id", seeded!.trainerId).single();
    expect(data?.template).toBe("wellness");

    await page.goto(PREVIEW);
    await expect(page.getByTestId("public-trainer-page")).toHaveAttribute("data-template", "wellness");

    // verejná stránka (bez session) berie šablónu z DB
    // (/t/<handle> presmeruje na poddoménu, preto rovno poddoména — *.localhost smeruje na loopback)
    const res = await page.request.get(`http://${seeded!.handle}.localhost:${new URL(baseURL!).port}/`);
    expect(res.status()).toBe(200);
    const html = await res.text();
    expect(html).toContain('data-template="wellness"');
    // na verejnej stránke je päta s odkazom na FitPilot a odkaz v lište na formulár
    expect(html).toContain('data-testid="powered-by-link"');
    expect(html).toContain('href="#kontakt"');
  });
});

// ------------------------------------------------------------------ Klasik 2.0 (skutočná DB, náhľad)

test.describe.serial("Klasik 2.0 — hrdina so sieťami, cenník a výber služby (DB)", () => {
  test.skip(!trainerEmail || !process.env.SUPABASE_SERVICE_ROLE_KEY, "Chýba E2E_TRAINER_EMAIL alebo service role.");

  const admin = trainerEmail ? adminClient() : null;
  let seeded: Seeded | null = null;
  const POINTS = ["Plán tréningov a jedálnička na mieru", "Týždenná kontrola a úprava plánu", "Správy počas celého týždňa"];
  const SOCIALS = { instagram: "https://instagram.com/qa-trener", facebook: "https://facebook.com/qa-trener", tiktok: "https://tiktok.com/@qa-trener", youtube: "https://youtube.com/@qa-trener", web: "https://example.com" };
  const NETWORK = { instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok", youtube: "YouTube", web: "Web" } as const;

  test.beforeAll(async () => {
    if (!admin || !trainerEmail) return;
    const id = await trainerIdByEmail(admin, trainerEmail);
    // prvá služba má body (3 riadky), druhá jednoriadkový popis a je zvýraznená, tretia bez popisu
    seeded = await seedPublicPage(admin, id, { handle: "qa-klasik2", featured: 1, gallery: 2, serviceDescriptions: [POINTS.join("\n")], socials: SOCIALS });
  });
  test.afterAll(async () => {
    await seeded?.restore();
  });
  test.beforeEach(async ({ page, baseURL }) => {
    await cachedSessionLogin(page, trainerEmail!, baseURL!);
  });

  const klasik = (paleta = "ocean") => `${PREVIEW}?sablona=klasik&paleta=${paleta}`;
  /** Karta služby v cenníku podľa nadpisu. */
  const card = (root: import("@playwright/test").Locator, name: string) => root.locator("#sluzby li").filter({ has: root.page().getByRole("heading", { level: 3, name, exact: true }) });

  test("hrdina: siete hneď pod hlavným tlačidlom (názov siete, nový panel, noopener); kontakt bez „Sleduj ma“", async ({ page }) => {
    await page.goto(klasik());
    const root = page.getByTestId("public-trainer-page");
    await expect(root).toHaveAttribute("data-template", "klasik");
    const hero = root.locator("#top");
    const cta = hero.getByRole("link", { name: /^Chcem trénovať s tebou/ });
    await expect(cta).toHaveAttribute("href", "#kontakt");
    const list = hero.getByRole("list", { name: "Sleduj ma" });
    await expect(list.getByRole("link")).toHaveCount(SOCIAL_KINDS.length);
    for (const k of SOCIAL_KINDS) {
      const a = list.getByRole("link", { name: NETWORK[k], exact: true });
      await expect(a).toBeVisible();
      await expect(a).toHaveAttribute("href", new RegExp(`^${SOCIALS[k].replace(/[.?]/g, "\\$&")}/?$`));
      await expect(a).toHaveAttribute("target", "_blank");
      await expect(a).toHaveAttribute("rel", /\bnoopener\b/);
      // dotykový cieľ aspoň 44 px
      const box = await a.boundingBox();
      expect(Math.min(box!.width, box!.height), k).toBeGreaterThanOrEqual(44);
    }
    // poradie v DOM: hlavné tlačidlo → siete
    const after = await cta.evaluate((el, sel) => {
      const ul = el.closest("section")!.querySelector(sel);
      return !!ul && !!(el.compareDocumentPosition(ul) & Node.DOCUMENT_POSITION_FOLLOWING);
    }, "ul[aria-labelledby='hero-social']");
    expect(after).toBe(true);
    // kontakt bez bloku „Sleduj ma“ (siete sú v hrdinovi a v päte)
    await expect(root.locator("#kontakt").getByText("Sleduj ma", { exact: true })).toHaveCount(0);
    await expect(root.locator("#kontakt").getByRole("link", { name: "Instagram" })).toHaveCount(0);
    await expect(root.locator("footer").getByRole("link", { name: "Instagram" })).toBeVisible();
    // štítky pri fotke len zo skutočných dát (špecializácia, online, miesto) — miesto sa pod nadpisom neopakuje
    for (const text of ["silový tréning", "Online tréning", "Bratislava, Ružinov"]) await expect(hero.locator("li", { hasText: text })).toHaveCount(1);
  });

  test("cenník: zvýraznená služba so štítkom, body z riadkov, jednoriadkový popis ako odsek, cena delená pri lomke", async ({ page }) => {
    await page.goto(klasik());
    const root = page.getByTestId("public-trainer-page");
    const svc = root.locator("#sluzby");
    await expect(svc).toHaveAttribute("data-variant", "pricing");
    await expect(svc.getByText("Vyber si, čo ti sedí — ozvem sa ti a spolu doladíme detaily.")).toBeVisible();
    // zvýraznená (najviac jedna) má textový štítok — nielen farbu
    const featured = svc.locator("li[data-featured]");
    await expect(featured).toHaveCount(1);
    await expect(featured.getByRole("heading", { level: 3 })).toHaveText("Osobný tréning");
    await expect(featured.getByText("Najobľúbenejšia", { exact: true })).toBeVisible();
    // poradie trénera ostáva
    await expect(svc.getByRole("heading", { level: 3 })).toHaveText(["Online vedenie", "Osobný tréning", "Úvodná konzultácia"]);

    // viac riadkov → zoznam bodov (jeden bod na riadok)
    const online = card(root, "Online vedenie");
    await expect(online.getByRole("list").getByRole("listitem")).toHaveText(POINTS);
    // jeden riadok → odsek, žiadny zoznam
    const personal = card(root, "Osobný tréning");
    await expect(personal.getByRole("list")).toHaveCount(0);
    await expect(personal.locator("p", { hasText: "Hodina v štúdiu, technika cvikov a program na mieru." })).toHaveCount(1);
    // bez popisu → ani zoznam, ani odsek
    const intro = card(root, "Úvodná konzultácia");
    await expect(intro.getByRole("list")).toHaveCount(0);

    // cena: suma veľká, časť od lomky menšia; bez lomky celá
    const amount = personal.getByText("35 €", { exact: true });
    const per = personal.getByText("/ hodina", { exact: true });
    await expect(amount).toBeVisible();
    await expect(per).toBeVisible();
    const size = (l: import("@playwright/test").Locator) => l.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(await size(amount)).toBeGreaterThan((await size(per)) * 1.8);
    await expect(online.getByText("od 49 €", { exact: true })).toBeVisible();
    await expect(online.getByText("/ mesiac", { exact: true })).toBeVisible();
    await expect(intro.getByText("zadarmo", { exact: true })).toBeVisible();

    // každá karta má „Chcem toto“ s názvom služby; pod kartami odkaz na formulár
    for (const name of ["Online vedenie", "Osobný tréning", "Úvodná konzultácia"]) {
      const pick = svc.getByRole("link", { name: `Chcem toto: ${name}`, exact: true });
      await expect(pick).toHaveText(/Chcem toto/);
      await expect(pick).toHaveAttribute("href", "#kontakt");
    }
    await expect(svc.getByText("Nevieš si vybrať?")).toBeVisible();
    await expect(svc.getByRole("link", { name: "Napíš mi" })).toHaveAttribute("href", "#kontakt");
    // ostatné šablóny ostávajú pri „Mám záujem“
    await expect(svc.getByRole("link", { name: /^Mám záujem/ })).toHaveCount(0);
  });

  test("„Chcem toto“ → #kontakt, služba vybraná vo formulári aj v štítku", async ({ page }) => {
    await page.goto(klasik());
    const root = page.getByTestId("public-trainer-page");
    await expect(root.getByTestId("lead-service")).toHaveValue("");
    await root.locator("#sluzby").getByRole("link", { name: "Chcem toto: Osobný tréning", exact: true }).click();
    await expect(page).toHaveURL(/#kontakt$/);
    await expect(root.getByTestId("lead-service")).toHaveValue("Osobný tréning");
    await expect(root.getByTestId("lead-service-picked")).toContainText("Vybraná služba: Osobný tréning · 35 € / hodina");
  });

  test("bez pretečenia pri 320, 390, 768, 1024 a 1440 vo svetlej aj tmavej palete", async ({ page }) => {
    test.slow(); // 10 načítaní náhľadu
    for (const paleta of ["ocean", "midnight"]) {
      for (const width of [320, 390, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(klasik(paleta));
        const root = page.getByTestId("public-trainer-page");
        await expect(root).toHaveAttribute("data-theme", paleta === "midnight" ? "dark" : "light");
        await expect(root.locator("#sluzby li[data-featured]")).toBeVisible();
        const w = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
        expect(w.sw, `${paleta} ${width}: scrollWidth ${w.sw} > innerWidth ${w.iw}`).toBeLessThanOrEqual(w.iw);
      }
    }
  });

  test("bez fotky: hrdina v jednom stĺpci, na stred, bez štítkov pri fotke (miesto a online pod nadpisom)", async ({ page }) => {
    const columns = () =>
      page
        .getByTestId("public-trainer-page")
        .locator("#top h1")
        .evaluate((h1) => getComputedStyle(h1.parentElement!.parentElement!).gridTemplateColumns.trim().split(/\s+/).length);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(klasik());
    expect(await columns()).toBe(2);
    await admin!.from("trainer_branding").update({ photo_path: null }).eq("trainer_id", seeded!.trainerId);
    await page.goto(klasik());
    const hero = page.getByTestId("public-trainer-page").locator("#top");
    await expect(hero).toHaveAttribute("data-photo", "no");
    await expect(hero.locator("img")).toHaveCount(0);
    expect(await columns()).toBe(1);
    await expect(hero.locator("h1")).toHaveCSS("text-align", "center");
    await expect(hero.getByText("Bratislava, Ružinov")).toBeVisible();
    await expect(hero.getByText("Online tréning")).toBeVisible();
    await expect(hero.getByRole("list", { name: "Sleduj ma" }).getByRole("link")).toHaveCount(SOCIAL_KINDS.length);
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 800 });
      const w = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
      expect(w.sw).toBeLessThanOrEqual(w.iw);
    }
  });
});
