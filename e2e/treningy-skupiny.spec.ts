import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { sessionLogin } from "./helpers/sessionLogin";

/**
 * Tréning klienta: plány rozdelené prepínačom Od trénera · Vlastné · Šablóny
 * (app/portal/trening/TrainingSection + PlansTabsGroup) a prepínač Od trénera | Vlastné
 * v okne „Zmeniť plán“ na Dnes (PlanSwitchSheet). DEV náhľady + reálny zápis na QA klientovi.
 */
try {
  process.loadEnvFile(".env.local");
} catch {
  /* bez .env.local sa reálna časť preskočí */
}
const env = {
  url: process.env.NEXT_PUBLIC_SUPABASE_URL,
  serviceRole: process.env.SUPABASE_SERVICE_ROLE_KEY,
  clientEmail: process.env.E2E_CLIENT_EMAIL,
};
const hasEnv = Object.values(env).every(Boolean);

test.describe("tréning: skupiny plánov — náhľady", () => {
  test.skip(process.env.NODE_ENV === "production", "DEV náhľady len v next dev");

  test("predvolená skupina = skupina aktívneho plánu", async ({ page }) => {
    // náhľad ok: aktívny je plán od trénera
    await page.goto("/portal/trening?preview=ok");
    await expect(page.getByRole("radio", { name: /Od trénera/ })).toHaveAttribute("aria-checked", "true");
    await expect(page.locator("#plan-plan-trainer")).toBeVisible();
    // náhľad own: aktívny je vlastný plán
    await page.goto("/portal/trening?preview=own");
    await expect(page.getByRole("radio", { name: /Vlastné/ })).toHaveAttribute("aria-checked", "true");
    await expect(page.locator("#plan-plan-own")).toBeVisible();
  });

  test("?plan= vlastného plánu prepne na Vlastné", async ({ page }) => {
    await page.goto("/portal/trening?preview=ok&plan=plan-own-done");
    await expect(page.getByRole("radio", { name: /Vlastné/ })).toHaveAttribute("aria-checked", "true");
    await expect(page.locator("#plan-plan-own-done")).toBeVisible();
    await expect(page.locator("#plan-plan-trainer")).toHaveCount(0);
    // a plán od trénera naspäť na Od trénera
    await page.goto("/portal/trening?preview=ok&plan=plan-done");
    await expect(page.getByRole("radio", { name: /Od trénera/ })).toHaveAttribute("aria-checked", "true");
  });

  test("klient bez trénera nevidí „Od trénera“", async ({ page }) => {
    await page.goto("/portal/trening?preview=own");
    await expect(page.getByRole("radio", { name: /Od trénera/ })).toHaveCount(0);
    await expect(page.getByRole("radio")).toHaveCount(2);
    await expect(page.getByRole("radio", { name: /Šablóny/ })).toBeVisible();
  });

  test("prepínač sa zmestí do šírky (3 voľby aj na 320 px)", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto("/portal/trening?preview=ok");
    const group = page.getByRole("radiogroup");
    const box = await group.boundingBox();
    expect(box!.x + box!.width).toBeLessThanOrEqual(320 - 8);
    for (const r of await page.getByRole("radio").all()) {
      const b = await r.boundingBox();
      expect(b!.x + b!.width).toBeLessThanOrEqual(box!.x + box!.width + 1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });

  test("Dnes: okno Zmeniť plán má prepínač Od trénera | Vlastné", async ({ page }) => {
    await page.goto("/portal?preview=ok");
    await page.getByRole("button", { name: "Zmeniť plán", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Aktívny tréningový plán" });
    const trainer = sheet.getByRole("radio", { name: /Od trénera/ });
    const own = sheet.getByRole("radio", { name: /Vlastné/ });
    await expect(trainer).toHaveAttribute("aria-checked", "true");
    await expect(trainer).toContainText("3");
    await expect(own).toContainText("1");
    await expect(sheet.getByRole("button", { name: /Silový 3× týždenne/ })).toBeFocused();
    await own.click();
    await expect(own).toHaveAttribute("aria-checked", "true");
    await expect(sheet.getByRole("button", { name: /Môj ranný tréning/ })).toBeEnabled();
    await expect(sheet.getByRole("button", { name: /Silový 3× týždenne/ })).toHaveCount(0);
  });
});

test.describe("tréning: nový vlastný plán skončí v skupine Vlastné — reálna DB (QA klient)", () => {
  test.skip(!hasEnv, "Chýbajú E2E_CLIENT_EMAIL alebo Supabase env (aj service role).");
  const planName = `E2E Skupina ${Date.now().toString().slice(-6)}`;
  const admin = hasEnv ? createClient(env.url!, env.serviceRole!, { auth: { persistSession: false, autoRefreshToken: false } }) : null;

  test.afterAll(async () => {
    await admin?.from("workout_plans").delete().eq("name", planName);
  });

  test("po uložení nového vlastného plánu sa ukáže Vlastné", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "Zápis do DB len raz (desktop).");
    test.setTimeout(90_000);
    await sessionLogin(page, env.clientEmail!, testInfo.project.use.baseURL!);
    await page.goto("/portal/trening");
    // začať z inej skupiny než Vlastné
    const trainerTab = page.getByRole("radio", { name: /Od trénera/ });
    if (await trainerTab.count()) await trainerTab.click();
    await page.getByRole("button", { name: "Vlastný tréning" }).first().click();
    const builder = page.getByRole("region", { name: "Nový vlastný tréning" });
    await builder.getByLabel("Názov tréningového plánu").fill(planName);
    await builder.getByLabel("Názov vlastného cviku").fill("E2E Výpad");
    await builder.getByRole("button", { name: "+ Pridať do tréningu" }).click();
    await builder.getByRole("button", { name: "Uložiť", exact: true }).click();
    await expect(builder).toBeHidden({ timeout: 15_000 });
    await expect(page.getByRole("radio", { name: /Vlastné/ })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("heading", { level: 3, name: planName })).toBeVisible();
  });
});
