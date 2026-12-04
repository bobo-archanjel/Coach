// i18n-ignore-file: testy farieb verejnej stránky, zvýraznenej služby a výberu služby vo formulári — texty z UI a vymyslené dáta
import { test, expect, type Page } from "@playwright/test";
import { HEX_RE, contrastRatio } from "../lib/branding/colors";
import { DEFAULT_PALETTE, PALETTES, PALETTE_IDS, coercePalette, isPaletteId, pageAccentTone, pageColorVars, parseRgba, textBackdrop, type PaletteId } from "../lib/publicPage/palettes";
import { TEMPLATES, TEMPLATE_IDS, recipeFor } from "../lib/publicPage/templates";
import { isMissingColumnError, omitKeys, withColumnFallback } from "../lib/columnFallback";
import skPublic from "../messages/sk/publicPage.json";
import csPublic from "../messages/cs/publicPage.json";
import { cachedSessionLogin } from "./helpers/sessionLogin";
import { adminClient, colorColumnsExist, seedPublicPage, trainerIdByEmail, type Seeded } from "./helpers/publicPageSeed";

/**
 * Farby verejnej stránky (migrácia 0091): 8 paliet + voliteľná vlastná farba tlačidiel (zatiaľ šablóna Klasik),
 * „Najobľúbenejšia“ služba a výber služby vo formulári záujemcu (všetky šablóny). Čisté testy paliet a kontrastu
 * + testy so skutočnou DB (QA tréner s Business; dočasné dáta sa po teste vrátia do pôvodného stavu, vytvorení
 * záujemcovia a záznamy limitov sa zmažú).
 *   E2E_TRAINER_EMAIL
 * Bez migrácie 0091 (stĺpce chýbajú) sa testy ukladania farieb, zvýraznenia a služby záujemcu preskočia;
 * náhľad s ?paleta= / ?akcent= a výber služby vo formulári fungujú aj bez nej.
 */
try {
  process.loadEnvFile(".env.local");
} catch {
  /* bez .env.local sa DB testy preskočia */
}
const trainerEmail = process.env.E2E_TRAINER_EMAIL;
const PREVIEW = "/dashboard/nastavenia/stranka-nahlad";
const NOT_MIGRATED = "Migrácia 0091 ešte nebehla (stĺpce chýbajú) — test sa preskočí.";

/** Extrémne vlastné farby: svetlé, tmavé, sivá, neón, takmer farba pozadia palety. */
const CUSTOM = ["#ffffff", "#000000", "#808080", "#ffe14d", "#39ff14", "#0f172a", "#e9f0fb", "#07070c", "#ff5a36", "#12abef"];
const VAR_KEYS = ["--bg", "--ink", "--ink-2", "--ink-3", "--glass-rgb", "--glass-op", "--a", "--a-ink", "--a-on", "--a-soft", "--a-glow", ...[1, 2, 3, 4, 5, 6].map((i) => `--blob-${i}`)];
/** Hodnoty premenných sú len hex, rgba(…), „r g b“ alebo číslo — nikdy voľný text. */
const SAFE_VALUE = /^(#[0-9a-f]{6}|rgba\(\d{1,3}, \d{1,3}, \d{1,3}, (0|1|0?\.\d+)\)|\d{1,3} \d{1,3} \d{1,3}|0?\.\d+|1)$/;
const blobsOf = (vars: Record<string, string>) => [1, 2, 3, 4, 5, 6].map((i) => vars[`--blob-${i}`]);
/** Odkaz pri službe, ktorý ju vyberie vo formulári: cenník Klasiku „Chcem toto“, ostatné šablóny „Mám záujem“. */
const pickLabel = (template: (typeof TEMPLATE_IDS)[number], name: string) =>
  recipeFor(template).sections.some((s) => s.kind === "services" && s.variant === "pricing") ? `Chcem toto: ${name}` : `Mám záujem: ${name}`;

// ------------------------------------------------------------------ čisté testy

test.describe("palety stránky", () => {
  test("id, predvolená paleta a kontrola hodnoty", () => {
    expect([...PALETTE_IDS]).toEqual(["ocean", "aurora", "sunset", "forest", "berry", "sand", "midnight", "neon"]);
    expect(DEFAULT_PALETTE).toBe("ocean");
    for (const id of PALETTE_IDS) expect(isPaletteId(id), id).toBe(true);
    for (const bad of ["", "Ocean", "ocean ", "retro", null, undefined, 1, {}, ["neon"]]) expect(isPaletteId(bad), String(bad)).toBe(false);
    expect(coercePalette("neon")).toBe("neon");
    expect(coercePalette("zle")).toBe("ocean");
    expect(coercePalette(undefined)).toBe("ocean");
    expect(Object.keys(PALETTES).sort()).toEqual([...PALETTE_IDS].sort());
  });

  test("každá paleta: platné hodnoty, tón a čitateľné texty (≥ 4.5:1 voči pozadiu aj pod škvrnou)", () => {
    for (const id of PALETTE_IDS) {
      const p = PALETTES[id];
      expect(p.id).toBe(id);
      expect(p.tone, id).toBe(id === "midnight" || id === "neon" ? "dark" : "light");
      for (const hex of [p.bg, p.ink, p.ink2, p.ink3, p.accent]) expect(hex, id).toMatch(HEX_RE);
      expect(p.glassRgb, id).toMatch(/^\d{1,3} \d{1,3} \d{1,3}$/);
      expect(p.glassOp, id).toBeGreaterThan(0);
      expect(p.glassOp, id).toBeLessThan(1);
      expect(p.blobs, id).toHaveLength(6);
      for (const b of p.blobs) expect(parseRgba(b), `${id}: ${b}`).not.toBeNull();
      const backdrop = textBackdrop(p);
      for (const [name, ink] of [["ink", p.ink], ["ink2", p.ink2], ["ink3", p.ink3]] as const) {
        expect(contrastRatio(ink, p.bg), `${id}.${name} vs pozadie`).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(ink, backdrop), `${id}.${name} vs podklad pod škvrnou`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  test("pageColorVars: všetky premenné, bezpečné hodnoty a kontrast akcentu pre každú paletu aj vlastnú farbu", () => {
    for (const id of PALETTE_IDS) {
      for (const custom of [null, ...CUSTOM]) {
        const v = pageColorVars(id, custom);
        const label = `${id} + ${custom ?? "farba palety"}`;
        expect(Object.keys(v).sort(), label).toEqual([...VAR_KEYS].sort());
        for (const [k, val] of Object.entries(v)) expect(val, `${label} ${k}`).toMatch(SAFE_VALUE);
        const bg = PALETTES[id].bg;
        // text v akcente ≥ 4.5:1 voči pozadiu aj voči tónovanému podkladu pod škvrnou; text na výplni ≥ 4.5:1; výplň ≥ 3:1
        expect(contrastRatio(v["--a-ink"], bg), `${label} --a-ink`).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(v["--a-ink"], textBackdrop(PALETTES[id], blobsOf(v))), `${label} --a-ink pod škvrnou`).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(v["--a-on"], v["--a"]), `${label} --a-on`).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(v["--a"], bg), `${label} --a`).toBeGreaterThanOrEqual(3);
        expect(v["--bg"]).toBe(bg);
      }
    }
  });

  test("vlastná farba: normalizácia, neplatná = farba palety, zafarbí jednu škvrnu", () => {
    for (const id of PALETTE_IDS) {
      const base = pageColorVars(id, null);
      // farba palety bez úprav, keď je dosť kontrastná
      expect(pageAccentTone(PALETTES[id], null).base).toBe(PALETTES[id].accent);
      for (const bad of ["red", "#12345", "#gggggg", "javascript:alert(1)", "", "   ", "#12abef;x", "url(x)"]) expect(pageColorVars(id, bad), `${id} ${bad}`).toEqual(base);
      expect(pageColorVars(id, "#ABCDEF")).toEqual(pageColorVars(id, "abcdef"));
      const custom = pageColorVars(id, "#12abef");
      expect(custom["--blob-6"], id).toMatch(/^rgba\(18, 171, 239, /);
      expect(blobsOf(custom).slice(0, 5)).toEqual(blobsOf(base).slice(0, 5));
      expect(custom["--a"]).not.toBe(base["--a"]);
    }
    // neplatná paleta = predvolená
    expect(pageColorVars("zle" as PaletteId, null)).toEqual(pageColorVars("ocean", null));
  });

  test("šablóny: farby z palety má zatiaľ len Klasik, ostatné berú farbu značky", () => {
    expect(TEMPLATES.klasik.colors).toBe("palette");
    for (const id of TEMPLATE_IDS.filter((x) => x !== "klasik")) expect(recipeFor(id).colors, id).toBe("brand");
  });

  test("preklady: názov každej palety a nové texty v sk aj cs", () => {
    for (const m of [skPublic, csPublic]) {
      for (const id of PALETTE_IDS) expect(m.templates.palettes[id], id).toBeTruthy();
      for (const k of ["colorsTitle", "colorsHint", "colorsOnlyPalette", "colorsNotReady", "paletteLegend", "customAccent", "usePaletteAccent", "previewBannerPalette"] as const) expect(m.templates[k], k).toBeTruthy();
      for (const k of ["service", "serviceNone", "servicePicked"] as const) expect(m.lead[k], k).toBeTruthy();
      expect(m.leads.service).toBeTruthy();
      expect(m.serviceCtaLabel).toContain("{name}");
      for (const k of ["serviceFeatured", "serviceFeaturedHint", "serviceDescHint", "loadFailed"] as const) expect(m.settings[k], k).toBeTruthy();
      for (const k of ["paletteInvalid", "pageAccentInvalid", "colorsUnavailable"] as const) expect(m.settings.errors[k], k).toBeTruthy();
    }
  });
});

test.describe("stĺpce z novšej migrácie (fallback)", () => {
  const missing = { code: "42703", message: "column trainer_services.featured does not exist" };

  test("chýbajúci stĺpec: 42703 aj PGRST204; iné chyby nie", () => {
    expect(isMissingColumnError(missing)).toBe(true);
    expect(isMissingColumnError({ code: "PGRST204", message: "Could not find the 'featured' column of 'trainer_services' in the schema cache" })).toBe(true);
    for (const e of [null, undefined, {}, { code: "23505" }, { code: "42501" }, { code: "PGRST116" }]) expect(isMissingColumnError(e), JSON.stringify(e)).toBe(false);
  });

  test("dopyt sa zopakuje s kratším zoznamom len pri chýbajúcom stĺpci", async () => {
    const calls: string[] = [];
    const run = (answers: Record<string, { error: { code?: string } | null; data?: unknown }>) => async (cols: string) => {
      calls.push(cols);
      return answers[cols];
    };
    // 1) všetko existuje → jeden dopyt, level 0
    let r = await withColumnFallback(["a, b, c", "a, b", "a"], run({ "a, b, c": { error: null, data: [1] } }));
    expect([r.level, calls]).toEqual([0, ["a, b, c"]]);
    // 2) chýba c, potom aj b → posledný zoznam
    calls.length = 0;
    r = await withColumnFallback(["a, b, c", "a, b", "a"], run({ "a, b, c": { error: missing }, "a, b": { error: { code: "PGRST204" } }, a: { error: null, data: [2] } }));
    expect([r.level, r.res.data, calls]).toEqual([2, [2], ["a, b, c", "a, b", "a"]]);
    // 3) iná chyba (výpadok, RLS) → žiadne ďalšie pokusy, chyba sa vráti volajúcemu (nie prázdne dáta)
    calls.length = 0;
    r = await withColumnFallback(["a, b", "a"], run({ "a, b": { error: { code: "57014" } } }));
    expect([r.level, r.res.error, calls]).toEqual([0, { code: "57014" }, ["a, b"]]);
    // 4) chýba aj v poslednom zozname → chyba sa vráti
    calls.length = 0;
    r = await withColumnFallback(["a, b", "a"], run({ "a, b": { error: missing }, a: { error: missing } }));
    expect([r.level, r.res.error]).toEqual([1, missing]);
  });

  test("zápis bez nových stĺpcov: rovnaké kľúče vo všetkých riadkoch, ostatné hodnoty nezmenené", () => {
    const rows = [
      { trainer_id: "t", position: 0, name: "A", featured: false },
      { trainer_id: "t", position: 1, name: "B", featured: true },
    ];
    expect(omitKeys(rows, ["featured"])).toEqual([
      { trainer_id: "t", position: 0, name: "A" },
      { trainer_id: "t", position: 1, name: "B" },
    ]);
    expect(rows[1].featured).toBe(true);
  });
});

// ------------------------------------------------------------------ skutočná DB

test.describe.serial("farby, zvýraznená služba a služba záujemcu (DB)", () => {
  test.skip(!trainerEmail || !process.env.SUPABASE_SERVICE_ROLE_KEY, "Chýba E2E_TRAINER_EMAIL alebo service role.");

  const admin = trainerEmail ? adminClient() : null;
  // jedinečná adresa → verejná stránka sa nenačíta zo starej cache iného behu
  const handle = `qa-farby-${Date.now().toString(36)}`;
  const startedAt = new Date().toISOString();
  let seeded: Seeded | null = null;
  let cols = { colors: false, featured: false, leadService: false };
  const createdLeads: string[] = [];

  test.beforeAll(async () => {
    if (!admin || !trainerEmail) return;
    const id = await trainerIdByEmail(admin, trainerEmail);
    cols = await colorColumnsExist(admin);
    seeded = await seedPublicPage(admin, id, { handle, gallery: 1 });
  });
  test.afterAll(async () => {
    if (!admin) return;
    if (createdLeads.length) await admin.from("trainer_leads").delete().in("id", createdLeads);
    if (seeded) {
      // záujemcovia a záznamy limitov z odoslania formulára v tomto behu
      await admin.from("trainer_leads").delete().eq("trainer_id", seeded.trainerId).gte("created_at", startedAt);
      await admin.from("trainer_lead_attempts").delete().eq("trainer_id", seeded.trainerId).gte("created_at", startedAt);
    }
    await seeded?.restore();
  });
  test.beforeEach(async ({ page, baseURL }) => {
    await cachedSessionLogin(page, trainerEmail!, baseURL!);
  });

  const cssVar = (page: Page, name: string) => page.getByTestId("public-trainer-page").evaluate((el, n) => getComputedStyle(el).getPropertyValue(n).trim(), name);
  async function resetLook() {
    await admin!.from("trainer_public_profiles").update(cols.colors ? { template: "klasik", palette: "ocean", page_accent: null } : { template: "klasik" }).eq("trainer_id", seeded!.trainerId);
  }

  test("Vzhľad stránky: 8 paliet pri Klasiku, klávesnica, vlastná farba, náhľad s neuloženým výberom a uloženie", async ({ page }) => {
    test.skip(!cols.colors, NOT_MIGRATED);
    test.slow(); // uloženie + náhľad proti dev serveru a skutočnej DB
    await resetLook();
    await page.goto("/dashboard/nastavenia?sekcia=stranka");
    const picker = page.getByTestId("template-picker");
    await expect(picker.getByRole("heading", { name: "Vzhľad stránky" })).toBeVisible();
    const colors = picker.getByTestId("page-colors");
    await expect(colors.getByRole("heading", { name: "Farby stránky" })).toBeVisible();
    const palettes = colors.getByRole("group", { name: "Farebná paleta" }).getByRole("radio");
    await expect(palettes).toHaveCount(8);
    await expect(colors.getByRole("radio", { name: /Oceán/ })).toBeChecked();
    // klávesnica: šípka posunie výber v skupine
    await colors.getByRole("radio", { name: /Oceán/ }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(colors.getByRole("radio", { name: /Polárna žiara/ })).toBeChecked();
    // nič sa ešte neuložilo → tlačidlo je zapnuté (zmena), náhľad nesie neuložený výber
    await colors.locator("[data-palette-option='midnight']").click();
    await expect(colors.getByRole("radio", { name: /Polnoc/ })).toBeChecked();
    await page.getByTestId("page-accent-toggle").check();
    await page.getByTestId("page-accent-hex").fill("#12ABEF");
    // mobil: textové pole skryje spodnú lištu (KeyboardState) — po blur() sa vráti skôr, než sa klikne na Uložiť
    await page.getByTestId("page-accent-hex").blur();
    await expect(page.getByTestId("page-colors-preview")).toHaveAttribute("href", `${PREVIEW}?sablona=klasik&paleta=midnight&akcent=12abef`);
    await expect(page.getByTestId("template-preview-klasik")).toHaveAttribute("href", `${PREVIEW}?sablona=klasik&paleta=midnight&akcent=12abef`);
    await expect(page.getByTestId("template-preview-sport")).toHaveAttribute("href", `${PREVIEW}?sablona=sport`);

    await picker.getByTestId("template-save").click();
    await expect(picker.getByText("Vzhľad stránky je uložený.")).toBeVisible();
    await expect(page.getByTestId("template-save")).toBeDisabled();
    const { data } = await admin!.from("trainer_public_profiles").select("template, palette, page_accent").eq("trainer_id", seeded!.trainerId).single();
    expect(data).toEqual({ template: "klasik", palette: "midnight", page_accent: "#12abef" });

    // náhľad bez parametrov berie uložené farby: tmavý tón, data-palette a premenné z palety + vlastnej farby
    await page.goto(PREVIEW);
    const root = page.getByTestId("public-trainer-page");
    await expect(root).toHaveAttribute("data-palette", "midnight");
    await expect(root).toHaveAttribute("data-theme", "dark");
    const want = pageColorVars("midnight", "#12abef");
    expect(await cssVar(page, "--a")).toBe(want["--a"]);
    expect(await cssVar(page, "--bg")).toBe(want["--bg"]);
    expect(await cssVar(page, "--blob-6")).toBe(want["--blob-6"]);
  });

  test("Vzhľad stránky: „Použiť farbu palety“ zruší vlastnú farbu, iná šablóna skryje palety a farby nezmení", async ({ page }) => {
    test.skip(!cols.colors, NOT_MIGRATED);
    test.slow();
    // stav z predchádzajúceho testu: klasik + midnight + #12abef
    await admin!.from("trainer_public_profiles").update({ template: "klasik", palette: "midnight", page_accent: "#12abef" }).eq("trainer_id", seeded!.trainerId);
    // „Použiť farbu palety“ → bez vlastnej farby; náhľad to vie ukázať ešte pred uložením (akcent=paleta)
    await page.goto("/dashboard/nastavenia?sekcia=stranka");
    const picker = page.getByTestId("template-picker");
    const colors = picker.getByTestId("page-colors");
    await expect(page.getByTestId("page-accent-toggle")).toBeChecked();
    await page.getByTestId("page-accent-reset").click();
    await expect(page.getByTestId("page-accent-toggle")).not.toBeChecked();
    await expect(page.getByTestId("page-colors-preview")).toHaveAttribute("href", `${PREVIEW}?sablona=klasik&paleta=midnight&akcent=paleta`);
    await picker.getByTestId("template-save").click();
    await expect(picker.getByText("Vzhľad stránky je uložený.")).toBeVisible();
    const after = await admin!.from("trainer_public_profiles").select("palette, page_accent").eq("trainer_id", seeded!.trainerId).single();
    expect(after.data).toEqual({ palette: "midnight", page_accent: null });

    // iná šablóna: blok paliet sa skryje (poznámka), uloženie šablóny farby nezmení
    await picker.getByRole("radio", { name: /Bold/ }).check();
    await expect(colors.getByRole("radio")).toHaveCount(0);
    await expect(page.getByTestId("page-colors-klasik-only")).toContainText("Klasik");
    await picker.getByTestId("template-save").click();
    await expect(picker.getByText("Vzhľad stránky je uložený.")).toBeVisible();
    const sport = await admin!.from("trainer_public_profiles").select("template, palette, page_accent").eq("trainer_id", seeded!.trainerId).single();
    expect(sport.data).toEqual({ template: "sport", palette: "midnight", page_accent: null });
    await page.goto(PREVIEW);
    await expect(page.getByTestId("public-trainer-page")).toHaveAttribute("data-template", "sport");
    await expect(page.getByTestId("public-trainer-page")).not.toHaveAttribute("data-palette", /.*/);
  });

  test("náhľad: ?paleta= a ?akcent= sa overia a použijú (bez uloženia), banner spomenie paletu", async ({ page }) => {
    await resetLook();
    const root = page.getByTestId("public-trainer-page");
    await page.goto(`${PREVIEW}?sablona=klasik&paleta=sunset&akcent=ff0066`);
    await expect(root).toHaveAttribute("data-palette", "sunset");
    await expect(root).toHaveAttribute("data-theme", "light");
    await expect(root.getByRole("note")).toContainText("v palete „Západ slnka“");
    await expect(root.getByRole("note")).toContainText("zatiaľ nie je uložená");
    expect(await cssVar(page, "--a")).toBe(pageColorVars("sunset", "#ff0066")["--a"]);

    // tmavá paleta → tmavý tón
    await page.goto(`${PREVIEW}?sablona=klasik&paleta=neon`);
    await expect(root).toHaveAttribute("data-theme", "dark");
    expect(await cssVar(page, "--a")).toBe(pageColorVars("neon", null)["--a"]);

    // neplatné hodnoty sa ignorujú (uložená paleta ocean bez vlastnej farby)
    await page.goto(`${PREVIEW}?sablona=klasik&paleta=zle&akcent=javascript:alert(1)`);
    await expect(root).toHaveAttribute("data-palette", "ocean");
    expect(await cssVar(page, "--a")).toBe(pageColorVars("ocean", null)["--a"]);

    // šablóna bez palety: farby značky, žiadne data-palette
    await page.goto(`${PREVIEW}?sablona=sport&paleta=neon`);
    await expect(root).toHaveAttribute("data-template", "sport");
    await expect(root).not.toHaveAttribute("data-palette", /.*/);
    const w = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    expect(w.sw).toBeLessThanOrEqual(w.iw);
  });

  test("Najobľúbenejšia: jedna zaškrtnutá odškrtne ostatné, uloží sa a stránka ju označí; hint k bodom popisu", async ({ page }) => {
    test.skip(!cols.featured, NOT_MIGRATED);
    test.slow();
    await resetLook();
    await page.goto("/dashboard/nastavenia?sekcia=stranka");
    const group = page.getByRole("group", { name: "Služby" });
    await expect(group.getByText("Každú výhodu napíš na nový riadok — šablóna Klasik ich ukáže ako zoznam so ✓.").first()).toBeVisible();
    await expect(group.getByText("Jednu službu môžeš označiť ako „Najobľúbenejšia“")).toBeVisible();
    const f = (i: number) => page.getByTestId(`service-featured-${i}`);
    await f(1).check();
    await expect(f(0)).not.toBeChecked();
    await expect(f(2)).not.toBeChecked();
    await f(2).check();
    await expect(f(1)).not.toBeChecked();
    await expect(f(2)).toBeChecked();
    await page.getByTestId("public-page-save").click();
    await expect(page.getByRole("status").filter({ hasText: "Stránka je uložená." })).toBeVisible({ timeout: 20_000 });
    const { data } = await admin!.from("trainer_services").select("position, featured").eq("trainer_id", seeded!.trainerId).order("position");
    expect(data).toEqual([
      { position: 0, featured: false },
      { position: 1, featured: false },
      { position: 2, featured: true },
    ]);

    await page.goto(PREVIEW);
    const featured = page.getByTestId("public-trainer-page").locator("#sluzby li[data-featured]");
    await expect(featured).toHaveCount(1);
    await expect(featured).toContainText("Úvodná konzultácia");

    // odškrtnutie → žiadna zvýraznená
    await page.goto("/dashboard/nastavenia?sekcia=stranka");
    await expect(f(2)).toBeChecked();
    await f(2).uncheck();
    await page.getByTestId("public-page-save").click();
    await expect(page.getByRole("status").filter({ hasText: "Stránka je uložená." })).toBeVisible({ timeout: 20_000 });
    const none = await admin!.from("trainer_services").select("featured").eq("trainer_id", seeded!.trainerId);
    expect((none.data ?? []).every((r) => r.featured === false)).toBe(true);
  });

  test("referencie: editor nie je v nastaveniach a uloženie stránky nechá existujúce riadky trainer_testimonials nedotknuté", async ({ page }) => {
    await resetLook();
    const ins = await admin!.from("trainer_testimonials").insert({ trainer_id: seeded!.trainerId, position: 0, author: "Jana K.", body: "Stará referencia, ktorú appka už nezobrazuje." });
    expect(ins.error).toBeNull();
    try {
      await page.goto("/dashboard/nastavenia?sekcia=stranka");
      await expect(page.getByRole("heading", { name: "Referencie od klientov" })).toHaveCount(0);
      await expect(page.getByTestId("testimonials-hidden-note")).toHaveCount(0);
      await page.getByTestId("public-page-save").click();
      await expect(page.getByRole("status").filter({ hasText: "Stránka je uložená." })).toBeVisible({ timeout: 20_000 });
      const rows = await admin!.from("trainer_testimonials").select("position, author, body").eq("trainer_id", seeded!.trainerId);
      expect(rows.data).toEqual([{ position: 0, author: "Jana K.", body: "Stará referencia, ktorú appka už nezobrazuje." }]);
    } finally {
      await admin!.from("trainer_testimonials").delete().eq("trainer_id", seeded!.trainerId);
    }
  });

  test("záujemca so službou: zoznam ukáže službu namiesto cieľa, detail riadok „Služba“; bez služby nič", async ({ page }) => {
    test.skip(!cols.leadService, NOT_MIGRATED);
    test.slow();
    const base = { trainer_id: seeded!.trainerId, goal: "fitness", experience: "beginner", consent_version: "e2e", availability: "", message: "" };
    const { data: rows, error } = await admin!
      .from("trainer_leads")
      .insert([
        { ...base, name: "QA Farby So Službou", email: `qa.farby.s+${Date.now()}@example.com`, service_name: "Osobný tréning" },
        { ...base, name: "QA Farby Bez Služby", email: `qa.farby.b+${Date.now()}@example.com`, service_name: "" },
      ])
      .select("id, name");
    expect(error).toBeNull();
    for (const r of rows ?? []) createdLeads.push(r.id as string);
    const withId = (rows ?? []).find((r) => r.name === "QA Farby So Službou")!.id as string;
    const withoutId = (rows ?? []).find((r) => r.name === "QA Farby Bez Služby")!.id as string;

    await page.goto("/dashboard/nastavenia?sekcia=zaujemcovia");
    const rowWith = page.getByTestId("lead-row").filter({ hasText: "QA Farby So Službou" });
    await expect(rowWith).toContainText("Osobný tréning");
    const rowWithout = page.getByTestId("lead-row").filter({ hasText: "QA Farby Bez Služby" });
    await expect(rowWithout).toContainText("Kondícia");

    await page.goto(`/dashboard/zaujemcovia/${withId}`);
    const detail = page.getByTestId("lead-detail");
    await expect(detail.getByText("Služba", { exact: true })).toBeVisible();
    await expect(detail.getByTestId("lead-service")).toHaveText("Osobný tréning");
    await page.goto(`/dashboard/zaujemcovia/${withoutId}`);
    await expect(page.getByTestId("lead-detail")).toBeVisible();
    await expect(page.getByTestId("lead-detail").getByTestId("lead-service")).toHaveCount(0);
  });

  for (const id of TEMPLATE_IDS) {
    test(`náhľad ${id} (vypnutý formulár): odkaz pri službe vyberie službu vo formulári`, async ({ page }) => {
      await page.goto(`${PREVIEW}?sablona=${id}`);
      const root = page.getByTestId("public-trainer-page");
      await expect(root).toHaveAttribute("data-template", id);
      const select = root.getByTestId("lead-service");
      // možnosti: „Ešte neviem — poraď mi“ + „názov · cena“
      await expect(select.locator("option")).toHaveText(["Ešte neviem — poraď mi", "Online vedenie · od 49 € / mesiac", "Osobný tréning · 35 € / hodina", "Úvodná konzultácia · zadarmo"]);
      await expect(select).toHaveValue("");
      await expect(root.getByTestId("lead-service-picked")).toHaveCount(0);
      await root.locator("#sluzby").getByRole("link", { name: pickLabel(id, "Osobný tréning") }).click();
      await expect(root.getByTestId("lead-service-picked")).toContainText("Vybraná služba: Osobný tréning · 35 € / hodina");
      await expect(select).toHaveValue("Osobný tréning");
      await expect(select).toBeDisabled();
    });
  }

  test("verejná stránka: „Chcem toto“ vyberie službu, výber sa dá zmeniť; odoslanie uloží službu (desktop)", async ({ page, baseURL }, testInfo) => {
    test.slow();
    // verejná stránka sa kešuje (5 min / do uloženia v nastaveniach) — preto len jedno načítanie za beh, šablóna klasik
    await admin!.from("trainer_public_profiles").update({ published: true, template: "klasik" }).eq("trainer_id", seeded!.trainerId);
    await page.goto(`http://${handle}.localhost:${new URL(baseURL!).port}/`);
    const root = page.getByTestId("public-trainer-page");
    await expect(root).toHaveAttribute("data-template", "klasik");
    const select = root.getByTestId("lead-service");
    await expect(select).toBeEnabled();
    await root.locator("#sluzby").getByRole("link", { name: pickLabel("klasik", "Osobný tréning") }).click();
    await expect(page).toHaveURL(/#kontakt$/);
    await expect(select).toHaveValue("Osobný tréning");
    await expect(root.getByTestId("lead-service-picked")).toContainText("Osobný tréning");
    // ručná zmena aj „Ešte neviem“
    await select.selectOption("Online vedenie");
    await expect(root.getByTestId("lead-service-picked")).toContainText("Online vedenie");
    await select.selectOption("");
    await expect(root.getByTestId("lead-service-picked")).toHaveCount(0);

    // odoslanie len raz za beh (desktop) — limity formulára sú na IP
    if (testInfo.project.name !== "desktop") return;
    await root.locator("#sluzby").getByRole("link", { name: pickLabel("klasik", "Úvodná konzultácia") }).click();
    await expect(select).toHaveValue("Úvodná konzultácia");
    const email = `qa.farby.form+${Date.now()}@example.com`;
    await root.locator("#lead-name").fill("QA Farby Formulár");
    await root.locator("#lead-email").fill(email);
    await root.locator("#lead-goal").selectOption("health");
    await root.locator("#lead-exp").selectOption("intermediate");
    await root.locator("input[name=consent]").check();
    await root.getByTestId("lead-submit").click();
    await expect(root.getByTestId("lead-success")).toBeVisible({ timeout: 20_000 });
    const { data } = await admin!.from("trainer_leads").select(cols.leadService ? "id, name, service_name" : "id, name").eq("trainer_id", seeded!.trainerId).eq("email", email);
    expect(data ?? []).toHaveLength(1);
    const lead = (data ?? [])[0] as unknown as { id: string; service_name?: string };
    createdLeads.push(lead.id);
    if (cols.leadService) expect(lead.service_name).toBe("Úvodná konzultácia");
  });
});
