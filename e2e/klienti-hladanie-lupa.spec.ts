import { test, expect } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { TERMS_VERSION } from "../lib/legal/terms";
import { sessionLogin } from "./helpers/sessionLogin";

/**
 * Hľadanie v zozname klientov: predvolene len lupa, po kliknutí sa rozbalí pole (s fokusom),
 * × ho zavrie a vyčistí, blur s prázdnym dopytom ho zavrie. Dočasný tréner + 7 klientov bez účtu.
 */

try {
  process.loadEnvFile(".env.local");
} catch {
  /* bez .env.local sa test preskočí */
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
const AUTH = { auth: { persistSession: false, autoRefreshToken: false } };

test.describe("klienti: hľadanie cez lupu (reálna DB)", () => {
  test.skip(!url || !anon || !serviceRole, "chýbajú Supabase env premenné");
  test.describe.configure({ mode: "serial" });

  let admin: SupabaseClient;
  const stamp = Date.now().toString().slice(-7);
  const trainerEmail = `e2e.lupa.trener.${stamp}@fitpilot-testaccount.com`;
  let trainerId = "";

  test.beforeAll(async () => {
    admin = createClient(url!, serviceRole!, AUTH);
    const r = await admin.auth.admin.createUser({
      email: trainerEmail,
      password: "E2e#Lupa2026!x",
      email_confirm: true,
      user_metadata: { full_name: "E2E Lupa Tréner", role: "trainer", terms_version: TERMS_VERSION },
    });
    if (r.error) throw new Error(r.error.message);
    trainerId = r.data.user!.id;
    await admin.from("trainer_subscriptions").upsert({ trainer_id: trainerId, tier: "business", status: "active", comped: true });
    const names = ["Adam Lupa", "Beata Lupa", "Cyril Lupa", "Dana Lupa", "Emil Lupa", "Filip Lupa", "Šťastná Lupa"];
    const ins = await admin.from("clients").insert(names.map((n) => ({ trainer_id: trainerId, full_name: n })));
    expect(ins.error).toBeNull();
  });

  test.afterAll(async () => {
    if (trainerId) {
      await admin.from("clients").delete().eq("trainer_id", trainerId);
      await admin.auth.admin.deleteUser(trainerId).catch(() => {});
    }
  });

  test("lupa rozbalí pole, filtruje, × čistí, blur zatvára len prázdne", async ({ page, baseURL }) => {
    test.setTimeout(90_000);
    await sessionLogin(page, trainerEmail, baseURL!);
    await page.goto("/dashboard");
    const wrap = page.locator("[data-tour=clients-search]");
    const btn = wrap.getByRole("button", { name: "Hľadať klienta" });
    const input = wrap.locator("input");

    await expect(btn).toBeVisible();
    await expect(btn).toHaveAttribute("aria-expanded", "false");
    await expect(input).toHaveCount(0);

    await btn.click();
    await expect(input).toBeVisible();
    await expect(input).toBeFocused();
    await expect(btn).toHaveAttribute("aria-expanded", "true");

    await input.fill("stastna");
    await expect(page.getByRole("article")).toHaveCount(1);

    // s dopytom blur pole nezavrie
    await page.locator("body").click({ position: { x: 2, y: 2 } });
    await expect(input).toBeVisible();

    // × vyčistí a zavrie
    await btn.click();
    await expect(input).toHaveCount(0);
    await expect(page.getByRole("article")).toHaveCount(7);

    // Escape
    await btn.click();
    await input.fill("adam");
    await page.keyboard.press("Escape");
    await expect(input).toHaveCount(0);
    await expect(page.getByRole("article")).toHaveCount(7);

    // blur s prázdnym dopytom zavrie
    await btn.click();
    await expect(input).toBeFocused();
    await page.locator("body").click({ position: { x: 2, y: 2 } });
    await expect(input).toHaveCount(0);
  });
});
