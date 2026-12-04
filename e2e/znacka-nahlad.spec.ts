// i18n-ignore-file: test záložky Značka (náhľad loga, uloženie, fotka pozvánky) — texty z UI a vymyslené dáta
import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { sessionLogin } from "./helpers/sessionLogin";
import { adminClient, trainerIdByEmail } from "./helpers/publicPageSeed";

/**
 * Značka: náhľad loga pred uložením (data URL, CSP nepovoľuje blob:), stav po neúspešnom a úspešnom uložení,
 * zvýraznené tlačidlo, žiadny falošný odkaz v náhľade a vlastná fotka pozvánky (0098) — celé proti skutočnej DB.
 * QA tréner musí skončiť bez riadku trainer_branding a bez súborov v buckete `branding/<trainerId>/`.
 */
try {
  process.loadEnvFile(".env.local");
} catch {
  /* bez .env.local sa DB test preskočí */
}
const trainerEmail = process.env.E2E_TRAINER_EMAIL;
const SHOTS = process.env.ZNACKA_SHOTS ?? "";
const ZNACKA = "/dashboard/nastavenia?sekcia=znacka";

const loaded = (page: Page, sel: string) =>
  page.locator(sel).evaluateAll((els) => els.length > 0 && els.every((e) => (e as HTMLImageElement).complete && (e as HTMLImageElement).naturalWidth > 0));

test.describe.serial("Značka: náhľad loga a fotka pozvánky (DB)", () => {
  test.skip(!trainerEmail || !process.env.SUPABASE_SERVICE_ROLE_KEY, "Chýba E2E_TRAINER_EMAIL alebo service role.");
  const admin = trainerEmail ? adminClient() : null;
  let trainerId = "";

  const row = async () => {
    const { data, error } = await admin!.from("trainer_branding").select("*").eq("trainer_id", trainerId).maybeSingle();
    if (error) throw new Error(error.message);
    return data as Record<string, string | null> | null;
  };
  const files = async () => {
    const { data } = await admin!.storage.from("branding").list(trainerId, { limit: 500 });
    return (data ?? []).map((o) => `${trainerId}/${o.name}`);
  };
  const cleanup = async () => {
    await admin!.from("trainer_branding").delete().eq("trainer_id", trainerId);
    const f = await files();
    if (f.length) await admin!.storage.from("branding").remove(f);
  };

  test.beforeAll(async () => {
    trainerId = await trainerIdByEmail(admin!, trainerEmail!);
    // vychádzame z čistého stavu (QA tréner nemá mať žiadnu značku)
    await cleanup();
  });
  test.afterAll(async () => {
    await cleanup();
  });
  test.beforeEach(async ({ page, baseURL }) => {
    await sessionLogin(page, trainerEmail!, baseURL!);
  });

  test("logo: náhľad sa načíta pred uložením, prežije zlyhané uloženie a po úspechu sa stav vyčistí", async ({ page }) => {
    try {
      await page.goto(ZNACKA);
      await expect(page.getByTestId("branding-save")).toHaveClass(/btn-primary/);
      await expect(page.getByText("Zobraziť všetko")).toHaveCount(0);

      const png = await sharp({ create: { width: 300, height: 300, channels: 4, background: { r: 220, g: 60, b: 60, alpha: 1 } } }).png().toBuffer();
      await page.locator("#logo").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: png });
      // miniatúra, náhľad telefónu aj ikona/splash v náhľade appky — všetko data: URL a skutočne načítané
      await expect.poll(() => page.locator('[data-testid="branding-form"] img[src^="data:"]').count()).toBe(1);
      await expect.poll(() => page.locator('[data-testid="branding-preview"] img[src^="data:"]').count()).toBe(1);
      await expect.poll(() => page.locator('img[src^="data:image/png"]').count()).toBeGreaterThanOrEqual(3);
      await expect.poll(() => loaded(page, 'img[src^="data:image/png"]')).toBe(true);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/logo-picked-${test.info().project.name}.png`, fullPage: true });

      // zlyhané uloženie (názov dlhší ako limit; maxlength obídený len v teste)
      await page.locator("#brand_name").evaluate((el) => el.removeAttribute("maxlength"));
      await page.locator("#brand_name").fill("X".repeat(60));
      await page.getByTestId("branding-save").click();
      await expect(page.getByTestId("branding-form").getByRole("alert")).toContainText("príliš dlhý", { timeout: 20_000 });
      expect(await page.locator("#logo").evaluate((el) => (el as HTMLInputElement).files?.length ?? 0)).toBe(1);
      await expect.poll(() => loaded(page, '[data-testid="branding-preview"] img[src^="data:"]')).toBe(true);
      expect(await row()).toBeNull();

      // opakovanie: logo sa uloží (nie potichu bez súboru)
      await page.locator("#brand_name").fill("Maja QA");
      await page.getByTestId("branding-save").click();
      await expect(page.getByRole("status").filter({ hasText: "Značka je uložená." })).toBeVisible({ timeout: 30_000 });
      const saved = await row();
      expect(saved?.logo_path).toMatch(/\/logo-/);
      expect(saved?.invite_photo_path ?? null).toBeNull();
      // po úspechu: výber súboru vyčistený, náhľad už z úložiska (nie data:), príznaky odstránenia preč
      expect(await page.locator("#logo").evaluate((el) => (el as HTMLInputElement).files?.length ?? 0)).toBe(0);
      await expect.poll(() => page.locator('[data-testid="branding-form"] img[src^="data:"]').count()).toBe(0);
      await expect(page.locator('[data-testid="branding-form"] img[src*="/logo-"]').first()).toBeAttached({ timeout: 20_000 });
      await expect(page.locator('input[name="remove_logo"]')).toHaveCount(0);
    } finally {
      await cleanup();
    }
  });

  test("„Použiť logo FitPilot“ odstráni bežné aj tmavé logo, ikony appky aj súbory", async ({ page }) => {
    test.setTimeout(120_000);
    try {
      await page.goto(ZNACKA);
      await expect(page.getByTestId("branding-logo-default")).toHaveCount(0);
      const png = (r: number, g: number, b: number) => sharp({ create: { width: 300, height: 300, channels: 4, background: { r, g, b, alpha: 1 } } }).png().toBuffer();
      await page.locator("#logo").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: await png(220, 60, 60) });
      await page.locator("#logo_dark").setInputFiles({ name: "dark.png", mimeType: "image/png", buffer: await png(240, 240, 240) });
      await page.locator("#brand_name").fill("Maja QA");
      await page.getByTestId("branding-save").click();
      await expect(page.getByRole("status").filter({ hasText: "Značka je uložená." })).toBeVisible({ timeout: 30_000 });
      const before = await row();
      expect(before?.logo_path).toMatch(/\/logo-/);
      expect(before?.logo_dark_path).toMatch(/\/logodark-/);
      expect(before?.icon_apple_path).toBeTruthy();
      expect((await files()).length).toBeGreaterThanOrEqual(6);

      await page.getByTestId("branding-logo-default").click();
      // náhľad hneď ukáže logo FitPilot (brand/logo-mark), nie obrázok trénera
      const previewImg = page.getByTestId("branding-preview").locator("img");
      await expect(previewImg).toHaveCount(1);
      await expect(previewImg).toHaveAttribute("src", /logo-mark/);
      await expect(page.getByTestId("branding-logo-default")).toHaveCount(0);
      await page.getByTestId("branding-save").click();
      await expect.poll(async () => (await row())?.logo_path ?? null, { timeout: 30_000 }).toBeNull();
      const after = await row();
      expect([after?.logo_dark_path, after?.icon_192_path, after?.icon_512_path, after?.icon_maskable_path, after?.icon_apple_path]).toEqual([null, null, null, null, null]);
      expect(after?.brand_name).toBe("Maja QA");
      await expect.poll(files, { timeout: 15_000 }).toEqual([]);
    } finally {
      await cleanup();
    }
  });

  test("fotka pozvánky: nahranie, zobrazenie na pozvánke (nie fotka stránky), odstránenie, cudzia cesta sa odmietne", async ({ page }) => {
    try {
      // fotka verejnej stránky (photo_path) nesmie sa na pozvánke ukázať — založíme riadok aj so súborom
      const stranka = `${trainerId}/photo-${randomUUID()}.webp`;
      const webp = await sharp({ create: { width: 400, height: 500, channels: 3, background: { r: 30, g: 140, b: 90 } } }).webp().toBuffer();
      const up = await admin!.storage.from("branding").upload(stranka, webp, { contentType: "image/webp" });
      expect(up.error).toBeNull();
      const ins = await admin!.from("trainer_branding").insert({ trainer_id: trainerId, brand_name: "Maja QA", invite_slug: "ab12cd34ef56ab12cd34", photo_path: stranka });
      expect(ins.error).toBeNull();
      const colCheck = await admin!.from("trainer_branding").select("invite_photo_path").limit(1);
      expect(colCheck.error, "migrácia 0098 nie je spustená (stĺpec invite_photo_path chýba)").toBeNull();

      await page.goto(ZNACKA);
      const block = page.getByTestId("invite-photo");
      await expect(block.getByText("Fotka na pozvánke")).toBeVisible();
      await expect(block.getByTestId("invite-photo-img")).toHaveCount(0);
      // pole nie je súčasťou formulára značky (žiadny name)
      expect(await block.locator("input[type=file]").getAttribute("name")).toBeNull();
      const jpg = await sharp({ create: { width: 900, height: 1200, channels: 3, background: { r: 200, g: 90, b: 60 } } }).jpeg().toBuffer();
      await block.locator("#invite_photo_file").setInputFiles({ name: "pozvanka.jpg", mimeType: "image/jpeg", buffer: jpg });
      await expect(block.getByTestId("invite-photo-img")).toBeVisible({ timeout: 30_000 });
      if (SHOTS) await block.screenshot({ path: `${SHOTS}/invite-photo-${test.info().project.name}.png` });
      const r1 = await row();
      expect(r1?.invite_photo_path).toMatch(new RegExp(`^${trainerId}/invite-[0-9a-f-]{36}\\.webp$`));
      expect(r1?.photo_path).toBe(stranka); // fotka stránky nedotknutá
      expect(await files()).toContain(r1!.invite_photo_path);
      await expect.poll(() => loaded(page, '[data-testid="invite-photo-img"]'), { timeout: 15_000 }).toBe(true);

      // pozvánka: ukáže fotku pozvánky, nie fotku stránky
      await page.goto(`/pozvanka/${r1!.invite_slug}`);
      await expect(page.getByTestId("invite-landing")).toBeVisible();
      const name = r1!.invite_photo_path!.split("/")[1];
      await expect(page.locator(`[data-testid="invite-landing"] img[src*="${name}"]`)).toHaveCount(1);
      await expect(page.locator(`[data-testid="invite-landing"] img[src*="${stranka.split("/")[1]}"]`)).toHaveCount(0);

      // uloženie značky fotku pozvánky nemení
      await page.goto(ZNACKA);
      await page.locator("#brand_name").fill("Maja QA 2");
      await page.getByTestId("branding-save").click();
      await expect(page.getByRole("status").filter({ hasText: "Značka je uložená." })).toBeVisible({ timeout: 30_000 });
      expect((await row())?.invite_photo_path).toBe(r1!.invite_photo_path);

      // nahradenie zmaže starý súbor
      await page.getByTestId("invite-photo").locator("#invite_photo_file").setInputFiles({ name: "p2.jpg", mimeType: "image/jpeg", buffer: jpg });
      await expect.poll(async () => (await row())?.invite_photo_path, { timeout: 30_000 }).not.toBe(r1!.invite_photo_path);
      // starý súbor sa maže až po zápise do DB — chvíľu počkať
      await expect.poll(files, { timeout: 15_000 }).not.toContain(r1!.invite_photo_path);
      const r2 = await row();

      // odstránenie: stĺpec aj súbor preč, pozvánka bez fotky
      await page.goto(ZNACKA);
      await page.getByTestId("invite-photo-remove").click();
      await expect.poll(async () => (await row())?.invite_photo_path ?? null, { timeout: 30_000 }).toBeNull();
      await expect.poll(files, { timeout: 15_000 }).not.toContain(r2!.invite_photo_path);
      expect(await files()).toContain(stranka);
      await page.goto(`/pozvanka/${r1!.invite_slug}`);
      await expect(page.locator('[data-testid="invite-landing"] img[src*="/storage/v1/"]')).toHaveCount(0);

      // cesta do cudzieho priečinka sa v DB odmietne (CHECK z 0098)
      const foreign = await admin!.from("trainer_branding").update({ invite_photo_path: `${randomUUID()}/invite-${randomUUID()}.webp` }).eq("trainer_id", trainerId);
      expect(foreign.error?.code).toBe("23514");
    } finally {
      await cleanup();
    }
  });

  test("náhľad: karta Dnes s ukážkovým tréningom, farba podľa neuloženého akcentu, nič fokusovateľné, bez pretečenia", async ({ page }) => {
    const focusables = (sel: string) =>
      page.locator(sel).evaluate((el) => el.querySelectorAll("a[href], button, input, select, textarea, [tabindex]:not([tabindex='-1']), [contenteditable]").length);
    const hasOverflow = () => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    for (const w of [320, 390, 1440]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.goto(ZNACKA);
      const card = page.getByTestId("branding-preview").getByTestId("branding-today-card");
      await expect(card).toBeVisible();
      await expect(card.getByText("Ďalší tréning")).toBeVisible();
      await expect(card.getByRole("heading", { name: "Horná polovica tela" })).toBeVisible();
      await expect(card.getByText("Silový základ")).toBeVisible();
      await expect(card.getByText("3 cviky", { exact: true })).toBeVisible();
      await expect(card.getByTestId("progress-ring")).toHaveAttribute("data-total", "3");
      await expect(card.locator("li")).toHaveCount(3);
      await expect(card.getByText("Tlak s činkou na lavičke")).toBeVisible();
      await expect(card.getByText("4 × 8")).toBeVisible();
      await expect(card.getByText("Začať tréning")).toBeVisible();
      await expect(page.getByRole("link", { name: "Pozrieť ako klient" })).toHaveCount(0);
      expect(await focusables('[data-testid="branding-preview"]')).toBe(0);
      expect(await hasOverflow(), `pretečenie pri ${w}px`).toBe(false);
      const box = await card.boundingBox();
      const phone = await page.getByTestId("branding-preview").boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(phone!.x + phone!.width + 0.5);
    }
    // pás karty sleduje vybraný (neuložený) akcent
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(ZNACKA);
    const band = page.getByTestId("branding-today-card").locator("> div").first();
    const before = await band.evaluate((el) => getComputedStyle(el).backgroundImage);
    await page.locator('input[type="color"]').fill("#2f6fed");
    await expect.poll(() => band.evaluate((el) => getComputedStyle(el).backgroundImage)).not.toBe(before);
    expect(await band.evaluate((el) => getComputedStyle(el).backgroundImage)).toContain("rgb(47, 111, 237)");
    expect(await row()).toBeNull();
  });

  test("„Predvolená farba FitPilot“ prepne náhľad na predvolené farby, aj keď je dashboard v uloženej farbe trénera", async ({ page, baseURL }) => {
    const TOKENS = ["--accent", "--accent-text", "--accent-soft", "--accent-grad", "--accent-glow", "--on-accent", "--iron-red", "--iron-red-dim", "--iron-red-deep"];
    const tokens = () =>
      page.getByTestId("branding-preview").evaluate((el, names) => names.map((n) => getComputedStyle(el).getPropertyValue(n).trim().replace(/\s+/g, " ")), TOKENS);
    try {
      // najprv bez značky: dashboard má predvolené farby FitPilot → koreň (data-v6-root) je vzor
      const expected: Record<string, string[]> = {};
      for (const theme of ["light", "dark"] as const) {
        await page.context().addCookies([{ name: "fp-v6-theme", value: theme, url: baseURL! }]);
        await page.goto(ZNACKA);
        expected[theme] = await page
          .locator("[data-v6-root]")
          .first()
          .evaluate((el, names) => names.map((n) => getComputedStyle(el).getPropertyValue(n).trim().replace(/\s+/g, " ")), TOKENS);
        expect(expected[theme].every(Boolean)).toBe(true);
      }
      const ins = await admin!.from("trainer_branding").insert({ trainer_id: trainerId, brand_name: "Maja QA", invite_slug: "ab12cd34ef56ab12cd34", accent_color: "#2f6fed" });
      expect(ins.error).toBeNull();
      for (const theme of ["light", "dark"] as const) {
        await page.context().addCookies([{ name: "fp-v6-theme", value: theme, url: baseURL! }]);
        await page.goto(ZNACKA);
        expect((await tokens())[0]).not.toBe(expected[theme][0]); // uložená modrá
        await page.getByRole("button", { name: "Predvolená farba FitPilot" }).click();
        await expect.poll(tokens, { message: `predvolené farby (${theme})` }).toEqual(expected[theme]);
        await expect(page.locator('input[name="accent"]')).toHaveValue("");
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/predvolena-${theme}-${test.info().project.name}.png`, fullPage: true });
      }
    } finally {
      await cleanup();
    }
  });

  test("snímky: záložka Značka s vybraným neuloženým logom (390 a 1440, svetlá a tmavá)", async ({ page, baseURL }) => {
    test.skip(!SHOTS || test.info().project.name !== "desktop", "len na požiadanie (ZNACKA_SHOTS) a v desktop projekte");
    const png = await sharp({ create: { width: 300, height: 300, channels: 4, background: { r: 220, g: 60, b: 60, alpha: 1 } } }).png().toBuffer();
    try {
      for (const theme of ["light", "dark"] as const) {
        await page.context().addCookies([{ name: "fp-v6-theme", value: theme, url: baseURL! }]);
        for (const w of [390, 1440]) {
          await page.setViewportSize({ width: w, height: w === 390 ? 844 : 1000 });
          await page.goto(ZNACKA);
          await page.locator("#logo").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: png });
          await expect.poll(() => loaded(page, 'img[src^="data:image/png"]')).toBe(true);
          await page.screenshot({ path: `${SHOTS}/znacka-${w}-${theme}.png`, fullPage: true });
          await page.getByTestId("branding-save").screenshot({ path: `${SHOTS}/save-${w}-${theme}.png` });
          await page.locator('input[type="color"]').fill("#2f6fed");
          await page.screenshot({ path: `${SHOTS}/znacka-${w}-${theme}-modra.png`, fullPage: true });
        }
      }
    } finally {
      await cleanup();
    }
  });
});
