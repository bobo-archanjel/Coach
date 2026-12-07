// i18n-ignore-file: QA opravy klientov (B) — formulár pridania klienta, limit tarify, zoznam, heslo
import { test, expect } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { TERMS_VERSION } from "../lib/legal/terms";
import { checkPassword } from "../lib/passwordStrength";
import { sessionLogin } from "./helpers/sessionLogin";

/**
 * - heslo: časti mena (krstné/priezvisko, bez diakritiky) a e-mail pred @ sú zakázané,
 * - ručný formulár „Ešte nemá účet“: po serverovej chybe ostanú zadané hodnoty a stará chyba zmizne pri úprave,
 * - pri limite klientov ostáva viditeľné tlačidlo „+ Nová výzva pre klientov“,
 * - dev náhľad zoznamu: odznaky na 320 px nestláčajú meno.
 */

test.describe("heslo — časti mena a e-mail", () => {
  const has = (pw: string, ctx: string[]) => checkPassword(pw, ctx).issues.includes("context");

  test("celé meno aj jeho časti (bez diakritiky, bez ohľadu na veľkosť)", () => {
    expect(has("Novak2026x", ["Ľubomír Novák"])).toBe(true); // priezvisko
    expect(has("lubomir2026x", ["Ľubomír Novák"])).toBe(true); // krstné bez diakritiky
    expect(has("MOJ-NOVAK-77", ["Ľubomír Novák"])).toBe(true);
    expect(has("lubomirnovak9", ["Ľubomír Novák"])).toBe(true);
  });
  test("časti kratšie než 3 znaky sa ignorujú", () => {
    expect(has("Jo2026heslo", ["Jo Ba"])).toBe(false);
    expect(has("abcd1234xyz", ["Ján Ba"])).toBe(false);
  });
  test("e-mail: lokálna časť áno, doména nie", () => {
    expect(has("peter.horvath1", ["peter.horvath@gmail.com"])).toBe(true);
    expect(has("Horvath#2026!", ["peter.horvath@gmail.com"])).toBe(true);
    expect(has("Gmail#2026xyz", ["peter.horvath@gmail.com"])).toBe(false);
    expect(has("Horvath#2026!", ["peter.horvath"])).toBe(true);
  });
  test("existujúce správanie ostáva", () => {
    expect(checkPassword("Zvolena#Heslo42").ok).toBe(true);
    expect(checkPassword("password123").issues).toContain("common");
    expect(checkPassword("kratke1").issues).toContain("length");
    expect(checkPassword("Zvolena#Heslo42", ["Ľubomír Novák"]).ok).toBe(true);
  });
});

test.describe("zoznam klientov — mobil 320 (náhľad)", () => {
  test.skip(process.env.NODE_ENV === "production", "DEV náhľady len v next dev");
  test("odznak ukončenej spolupráce nestláča meno", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto("/dashboard?preview=deletion");
    const card = page.locator('[data-tour="clients-card"]').filter({ hasText: "Odídený Ivan" });
    await expect(card).toBeVisible();
    const name = await card.locator("a").first().boundingBox();
    const badge = await card.getByText("spolupráca ukončená").first().boundingBox();
    expect(name!.width).toBeGreaterThan(120);
    expect(badge!.y).toBeGreaterThanOrEqual(name!.y + name!.height - 1); // pod menom, nie vedľa
  });
});

try {
  process.loadEnvFile(".env.local");
} catch {
  /* bez .env.local sa test s DB preskočí */
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
const AUTH = { auth: { persistSession: false, autoRefreshToken: false } };

test.describe("pridanie klienta — formulár (reálna DB)", () => {
  test.skip(!url || !anon || !serviceRole, "chýbajú Supabase env premenné");
  test.describe.configure({ mode: "serial", timeout: 120_000 });

  let admin: SupabaseClient;
  const stamp = Date.now().toString().slice(-7);
  const mail = (k: string) => `e2e.pridanie.${k}.${stamp}@fitpilot-testaccount.com`;
  const ids: Record<string, string> = {};

  async function trainer(key: string, sub: Record<string, unknown>) {
    const r = await admin.auth.admin.createUser({
      email: mail(key),
      password: "E2e#Pridanie2026!x",
      email_confirm: true,
      user_metadata: { full_name: `E2E Pridanie ${key}`, role: "trainer", terms_version: TERMS_VERSION },
    });
    if (r.error) throw new Error(r.error.message);
    ids[key] = r.data.user!.id;
    await admin.from("trainer_subscriptions").upsert({ trainer_id: ids[key], status: "active", comped: true, ...sub });
  }

  test.beforeAll(async () => {
    admin = createClient(url!, serviceRole!, AUTH);
    await trainer("biz", { tier: "business" });
    await trainer("limit", { tier: "starter", client_limit: 1 });
    await admin.from("clients").insert({ trainer_id: ids.limit, full_name: "E2E Jediný klient" });
  });

  test.afterAll(async () => {
    for (const id of Object.values(ids)) {
      await admin.from("clients").delete().eq("trainer_id", id);
      await admin.auth.admin.deleteUser(id).catch(() => {});
    }
  });

  test("po chybe ostanú zadané hodnoty, stará chyba zmizne pri úprave, po úspechu sa formulár vyčistí", async ({ page, baseURL }) => {
    await sessionLogin(page, mail("biz"), baseURL!);
    await page.goto("/dashboard");
    await page.getByRole("button", { name: "+ Nový klient" }).click();
    await page.getByRole("tab", { name: "Ešte nemá účet" }).click();

    const name = page.getByLabel("Meno a priezvisko");
    const goal = page.getByLabel("Cieľ (napr. chudnutie)");
    await expect(name).toHaveAttribute("maxlength", "120");
    await expect(goal).toHaveAttribute("maxlength", "300");
    await expect(page.getByLabel("Vek")).toHaveAttribute("min", "10");

    await name.fill(`E2E Chybný ${stamp}`);
    await goal.fill("Chudnutie");
    await page.getByLabel("Vek").fill("9");
    await page.getByLabel("Váha (kg)").fill("600");
    await page.getByRole("button", { name: "Vytvoriť záznam" }).click();

    const error = page.locator("p").filter({ hasText: /vek|Vek/ }).first();
    await expect(error).toBeVisible();
    await expect(name).toHaveValue(`E2E Chybný ${stamp}`);
    await expect(goal).toHaveValue("Chudnutie");
    await expect(page.getByLabel("Váha (kg)")).toHaveValue("600");

    // úprava poľa skryje starú chybu
    await page.getByLabel("Vek").fill("30");
    await expect(error).toHaveCount(0);

    await page.getByLabel("Váha (kg)").fill("80");
    await page.getByRole("button", { name: "Vytvoriť záznam" }).click();
    // úspech → panel sa zavrie, po znovuotvorení je formulár prázdny
    await expect(page.getByRole("button", { name: "+ Nový klient" })).toBeVisible();
    await page.getByRole("button", { name: "+ Nový klient" }).click();
    await page.getByRole("tab", { name: "Ešte nemá účet" }).click();
    await expect(page.getByLabel("Meno a priezvisko")).toHaveValue("");
  });

  test("pri limite klientov ostáva tlačidlo novej výzvy", async ({ page, baseURL }) => {
    await sessionLogin(page, mail("limit"), baseURL!);
    await page.goto("/dashboard");
    await expect(page.getByTestId("client-limit-locked")).toBeVisible();
    await expect(page.getByTestId("new-challenge-link")).toBeVisible();
  });
});
