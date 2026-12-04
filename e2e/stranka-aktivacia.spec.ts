// i18n-ignore-file: e2e — reálna DB, QA účet, slovenské texty rozhrania
import { test, expect } from "@playwright/test";
import { cachedSessionLogin } from "./helpers/sessionLogin";
import { adminClient, seedPublicPage, trainerIdByEmail, type Seeded } from "./helpers/publicPageSeed";

/**
 * Verejná stránka v nastaveniach: aktivácia / deaktivácia tlačidlom dole (uloženie ju nemení), „Zobraziť stránku online“,
 * odkaz Záujemcovia prepne záložku a stav záujemcu sa mení v dropdowne. QA tréner, všetko sa po teste vráti.
 */
try {
  process.loadEnvFile(".env.local");
} catch {
  /* bez .env.local sa testy preskočia */
}
const trainerEmail = process.env.E2E_TRAINER_EMAIL;
const ready = Boolean(trainerEmail && process.env.SUPABASE_SERVICE_ROLE_KEY);
const SHOTS = process.env.AKTIVACIA_SHOTS ?? "";

test.describe("verejná stránka — aktivácia a záujemcovia (DB)", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(!ready, "Chýba E2E_TRAINER_EMAIL alebo Supabase service role.");
  const admin = ready ? adminClient() : null;
  let seeded: Seeded | null = null;
  let leadId = "";

  test.beforeAll(async ({}, info) => {
    seeded = await seedPublicPage(admin!, await trainerIdByEmail(admin!, trainerEmail!), {
      // nová adresa pri každom behu: verejná stránka je 5 min v cache a priamy zápis do DB (seed/restore) ju nevyprázdni
      handle: `qa-aktiv-${info.project.name[0]}-${Date.now().toString(36)}`, gallery: 0, withPhoto: false });
    const { data, error } = await admin!
      .from("trainer_leads")
      .insert({ trainer_id: seeded.trainerId, goal: "fitness", experience: "beginner", consent_version: "e2e", availability: "", message: "", name: "QA Stav", email: `qa.stav+${Date.now()}@example.com` })
      .select("id")
      .single();
    expect(error).toBeNull();
    leadId = data!.id as string;
  });
  test.afterAll(async () => {
    if (leadId) await admin!.from("trainer_leads").delete().eq("id", leadId);
    await seeded?.restore();
  });
  test.beforeEach(async ({ page, baseURL }) => {
    await cachedSessionLogin(page, trainerEmail!, baseURL!);
  });

  /**
   * Uloženie po písaní: najprv pole opustiť (= zatvoriť klávesnicu), potom kliknúť. Kým je fokus v poli, appka na mobile
   * skrýva spodnú lištu (KeyboardState); ťuk na tlačidlo pri dolnom okraji ju vráti hneď medzi stlačením a pustením, takže
   * klik dopadne na lištu. Je to staršie správanie appky (nahlásené), nie súčasť tohto testu.
   */
  async function saveAfterTyping(page: import("@playwright/test").Page) {
    await page.locator(":focus").blur();
    await page.getByTestId("public-page-save").click();
  }

  const published = async () => (await admin!.from("trainer_public_profiles").select("published, headline").eq("trainer_id", seeded!.trainerId).single()).data as { published: boolean; headline: string };

  test("aktivovať → online → uloženie ju nechá aktívnu → deaktivovať → 404; checkbox už nie je", async ({ page, request, baseURL }, info) => {
    test.setTimeout(120_000);
    // verejná adresa = subdoména (/t/<handle> na ňu presmeruje)
    const url = `http://${seeded!.handle}.localhost:${new URL(baseURL!).port}/`;
    await page.goto("/dashboard/nastavenia?sekcia=stranka");
    await expect(page.getByTestId("public-page-state")).toHaveText("Neaktívna");
    await expect(page.getByTestId("public-page-publish")).toHaveCount(0);
    await expect(page.getByTestId("public-page-view")).toHaveCount(0);
    expect((await request.get(url)).status()).toBe(404);

    await page.getByRole("button", { name: "Aktivovať stránku" }).click();
    await expect(page.getByTestId("public-page-state")).toHaveText("Aktívna", { timeout: 15_000 });
    await expect(page.getByTestId("public-page-view")).toHaveText("Zobraziť stránku online");
    expect((await published()).published).toBe(true);
    await expect.poll(async () => (await request.get(url)).status(), { timeout: 20_000 }).toBe(200);
    // galéria je nad tlačidlami
    const [gal, saveBtn] = await Promise.all([page.getByTestId("public-gallery").boundingBox(), page.getByTestId("public-page-save").boundingBox()]);
    expect(gal!.y + gal!.height).toBeLessThanOrEqual(saveBtn!.y);
    // Uložiť a Deaktivovať sú vedľa seba aj na úzkom mobile a nič nepretečie
    const viewport = page.viewportSize()!;
    for (const width of [viewport.width, 320]) {
      await page.setViewportSize({ width, height: viewport.height });
      const [save, off] = await Promise.all([page.getByTestId("public-page-save").boundingBox(), page.getByTestId("public-page-deactivate").boundingBox()]);
      expect(Math.abs(save!.y + save!.height / 2 - (off!.y + off!.height / 2)), `riadok @${width}`).toBeLessThan(2);
      expect(off!.x, `poradie @${width}`).toBeGreaterThan(save!.x + save!.width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `pretečenie @${width}`).toBeLessThanOrEqual(width);
    }
    if (SHOTS) await page.locator("form:has([data-testid=public-page-save])").screenshot({ path: `${SHOTS}/uzka-${info.project.name}.png` });
    await page.setViewportSize(viewport);
    if (SHOTS) await page.locator("form:has([data-testid=public-page-save])").screenshot({ path: `${SHOTS}/aktivna-${info.project.name}.png` });

    // uloženie stránky zverejnenie nemení
    await page.locator("#pp-headline").fill("Nový nadpis");
    await saveAfterTyping(page);
    await expect(page.getByText("Stránka je uložená.")).toBeVisible({ timeout: 20_000 });
    expect(await published()).toEqual({ published: true, headline: "Nový nadpis" });

    await page.getByRole("button", { name: "Deaktivovať stránku" }).click();
    await expect(page.getByTestId("public-page-state")).toHaveText("Neaktívna", { timeout: 15_000 });
    expect((await published()).published).toBe(false);
    await expect.poll(async () => (await request.get(url)).status(), { timeout: 20_000 }).toBe(404);
    await expect(page.getByTestId("public-page-view")).toHaveCount(0);
    if (SHOTS) await page.locator("form:has([data-testid=public-page-save])").screenshot({ path: `${SHOTS}/neaktivna-${info.project.name}.png` });
    await page.locator("#pp-headline").fill("Iný nadpis");
    await saveAfterTyping(page);
    await expect.poll(published, { timeout: 20_000 }).toEqual({ published: false, headline: "Iný nadpis" });
  });

  test("odkaz Záujemcovia prepne záložku — aj opakovane a po ručnom prepnutí", async ({ page }) => {
    test.setTimeout(90_000);
    const tab = (name: string) => page.getByRole("tab", { name, exact: true });
    const go = async () => {
      await page.getByTestId("public-page-form").getByRole("link", { name: "Záujemcovia" }).click();
      await expect(tab("Záujemcovia")).toHaveAttribute("aria-selected", "true", { timeout: 15_000 });
      await expect(page.getByTestId("leads-list")).toBeVisible();
      await expect(page).toHaveURL(/sekcia=zaujemcovia/);
    };
    await page.goto("/dashboard/nastavenia?sekcia=stranka");
    await go();
    await tab("Verejná stránka").click();
    await go();
    // otvorené rovno na Záujemcoch → ručne na stránku → odkaz späť (adresa serveru sa nezmenila)
    await page.goto("/dashboard/nastavenia?sekcia=zaujemcovia");
    await tab("Verejná stránka").click();
    await expect(page.getByTestId("public-page-form")).toBeVisible();
    await go();
  });

  test("stav záujemcu sa mení v dropdowne a uloží sa; „Pozvaný“ sa nedá vybrať", async ({ page }, info) => {
    await page.goto(`/dashboard/zaujemcovia/${leadId}`);
    const select = page.getByRole("combobox", { name: "Zmeniť stav" });
    await expect(select).toHaveValue("new");
    await expect(select.locator("option")).toHaveText(["Nový", "Kontaktovaný", "Pozvaný", "Uzavretý"]);
    await expect(select.locator('option[value="invited"]')).toBeDisabled();
    await select.selectOption("contacted");
    await expect.poll(async () => (await admin!.from("trainer_leads").select("status").eq("id", leadId).single()).data?.status).toBe("contacted");
    await expect(select).toBeEnabled();
    await expect(select).toHaveValue("contacted");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/zaujemca-${info.project.name}.png`, fullPage: true });
    await page.reload();
    await expect(select).toHaveValue("contacted");
  });
});
