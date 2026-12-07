import { test, expect } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { sessionLogin } from "./helpers/sessionLogin";
import { TERMS_VERSION } from "../lib/legal/terms";

/**
 * Merania klienta (karta Dnes): hodnota mimo rozsahu sa neorezáva ale odmietne s hláškou, prázdny formulár
 * ukáže hlášku, druhé meranie ten istý deň DOPLNÍ prvé (nevymaže), meranie sa dá upraviť a zmazať.
 * Dočasný klient bez trénera (admin API), na konci sa zmaže. Mazanie vyžaduje migráciu 0103 (inak sa preskočí).
 */
try {
  process.loadEnvFile(".env.local");
} catch {
  /* bez .env.local sa test preskočí */
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
const DAY = "2026-11-20";

test.describe("merania klienta — validácia, doplnenie, úprava, mazanie", () => {
  test.skip(!url || !serviceRole, "chýbajú Supabase env premenné");
  test.describe.configure({ mode: "serial" });
  let admin: SupabaseClient;
  const email = `e2e.merania.${Date.now().toString().slice(-7)}@fitpilot-testaccount.com`;
  let userId = "";
  let clientId = "";

  test.beforeAll(async () => {
    admin = createClient(url!, serviceRole!, { auth: { persistSession: false, autoRefreshToken: false } });
    const u = await admin.auth.admin.createUser({
      email,
      password: "E2e#Merania2026!",
      email_confirm: true,
      user_metadata: { full_name: "E2E Merania", role: "client", terms_version: TERMS_VERSION },
    });
    if (u.error) throw new Error(u.error.message);
    userId = u.data.user!.id;
    clientId = (await admin.from("clients").select("id").eq("user_id", userId).single()).data!.id;
  });

  test.afterAll(async () => {
    if (clientId) await admin.from("clients").delete().eq("id", clientId);
    if (userId) await admin.auth.admin.deleteUser(userId).catch(() => {});
  });

  const row = async () => (await admin.from("body_metrics").select("weight_kg, waist_cm").eq("client_id", clientId).eq("measured_on", DAY)).data ?? [];

  test("rozsah, prázdny formulár, doplnenie, úprava a mazanie", async ({ page, baseURL }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "DB zápis stačí overiť raz");
    page.on("dialog", (d) => d.accept());
    await sessionLogin(page, email, baseURL!);
    await page.goto("/portal");
    // oslavný modal (odznaky) vyskočí v nepredvídateľnom čase — zavrie sa automaticky, kedykoľvek prekáža
    await page.addLocatorHandler(page.getByTestId("unlock-modal"), async (m) => {
      await m.click({ position: { x: 5, y: 5 } });
    });
    const closeModal = async () => {};
    const open = async () => {
      await closeModal();
      await page.getByRole("button", { name: "+ Zapísať meranie" }).click();
    };
    const save = () => page.getByRole("button", { name: "Uložiť meranie" }).click();

    // prázdny formulár → hláška
    await open();
    await save();
    await expect(page.getByText("Zadaj aspoň jednu hodnotu.")).toBeVisible();

    // mimo rozsahu → chyba s názvom poľa a rozsahom, nič sa neuloží
    await page.locator('input[name="measured_on"]').fill(DAY);
    await page.locator('input[name="weight_kg"]').fill("5");
    await save();
    await expect(page.getByText("Váha: povolený rozsah je 20–400 kg.")).toBeVisible();
    expect(await row()).toHaveLength(0);

    // platná váha, potom pás v ten istý deň → váha ostane
    await page.locator('input[name="weight_kg"]').fill("80.5");
    await save();
    await expect(page.getByTestId("metric-history")).toContainText("80,5 kg");
    await expect.poll(row).toEqual([{ weight_kg: 80.5, waist_cm: null }]);

    await open();
    await page.locator('input[name="measured_on"]').fill(DAY);
    await page.getByRole("button", { name: /Aj obvody/ }).click();
    await page.locator('input[name="waist_cm"]').fill("90");
    await save();
    await expect.poll(row).toEqual([{ weight_kg: 80.5, waist_cm: 90 }]);

    // úprava: predvyplnené hodnoty, uloženie prepíše
    await closeModal();
    await page.getByTestId("metric-edit").first().click();
    await expect(page.locator('input[name="weight_kg"]')).toHaveValue("80.5");
    await page.locator('input[name="weight_kg"]').fill("79");
    await save();
    await expect.poll(row).toEqual([{ weight_kg: 79, waist_cm: 90 }]);

    // mazanie (RLS DELETE z 0103)
    const mig = !(await admin.from("trainer_notifications").select("id").limit(1)).error;
    test.skip(!mig, "migrácia 0103 (DELETE politika) ešte nebežala");
    await closeModal();
    await page.getByTestId("metric-delete").first().click();
    await expect.poll(row).toHaveLength(0);
  });
});
