// i18n-ignore-file: e2e — QA účet
import { test, expect } from "@playwright/test";
import { sessionLogin } from "./helpers/sessionLogin";
import { adminClient, seedPublicPage, trainerIdByEmail, type Seeded } from "./helpers/publicPageSeed";

/**
 * Mobil: kým je fokus v textovom poli, spodná lišta je skrytá (klávesnica, app/components/KeyboardState.tsx). Ťuk na
 * tlačidlo pri spodnom okraji hneď po písaní ju vracia — ale až po dokončení ťuku, nie pod prstom (predtým klik
 * dopadol na lištu a uloženie sa nestalo). QA tréner, verejná stránka sa po teste vráti.
 */
try {
  process.loadEnvFile(".env.local");
} catch {
  /* bez .env.local sa test preskočí */
}
const trainerEmail = process.env.E2E_TRAINER_EMAIL;

test("ťuk na „Uložiť stránku“ hneď po písaní uloží a lišta sa potom vráti", async ({ page, baseURL }, info) => {
  test.skip(info.project.name !== "mobile", "Lišta sa skrýva len na dotykových zariadeniach.");
  test.skip(!trainerEmail || !process.env.SUPABASE_SERVICE_ROLE_KEY, "Chýba E2E_TRAINER_EMAIL alebo Supabase service role.");
  test.setTimeout(90_000);
  const admin = adminClient();
  let seeded: Seeded | null = null;
  try {
    seeded = await seedPublicPage(admin, await trainerIdByEmail(admin, trainerEmail!), { handle: `qa-lista-${Date.now().toString(36)}`, gallery: 0, withPhoto: false });
    await sessionLogin(page, trainerEmail!, baseURL!);
    await page.goto("/dashboard/nastavenia?sekcia=stranka");
    const kbOpen = () => page.evaluate(() => document.documentElement.hasAttribute("data-keyboard-open"));
    const nav = page.getByRole("navigation").filter({ has: page.getByRole("link", { name: "Klienti" }) });

    // aktivácia (dlhšia stránka a obnovené dáta — v tomto stave sa chyba prejavila; viď popis vyššie)
    await page.getByRole("button", { name: "Aktivovať stránku" }).click();
    await expect(page.getByTestId("public-page-state")).toHaveText("Aktívna", { timeout: 15_000 });
    await page.locator("#pp-headline").fill("Nadpis po písaní");
    expect(await kbOpen()).toBe(true);
    // ťuk hneď po písaní: klik sám doroluje k tlačidlu na konci stránky (pri dolnom okraji, kde býva lišta)
    const save = page.getByTestId("public-page-save");
    await save.click();
    await expect(page.getByText("Stránka je uložená.")).toBeVisible({ timeout: 20_000 });
    const box = (await save.boundingBox())!;
    expect(box.y + box.height, "tlačidlo bolo pri dolnom okraji, kde býva lišta").toBeGreaterThan(page.viewportSize()!.height - 160);
    expect(await page.evaluate(() => location.pathname)).toBe("/dashboard/nastavenia");
    await expect
      .poll(async () => (await admin.from("trainer_public_profiles").select("headline").eq("trainer_id", seeded!.trainerId).single()).data?.headline)
      .toBe("Nadpis po písaní");
    // po ťuku sa lišta vráti
    await expect.poll(kbOpen).toBe(false);
    await expect(nav).toBeVisible();
  } finally {
    await seeded?.restore();
  }
});
