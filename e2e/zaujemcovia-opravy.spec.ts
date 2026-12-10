// i18n-ignore-file: e2e — texty z UI a vymyslené dáta
import { test, expect, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { mkdirSync } from "node:fs";
import { TERMS_VERSION } from "../lib/legal/terms";
import { cleanPhone } from "../lib/publicPage/leads";
import { sessionLogin } from "./helpers/sessionLogin";
import { seedPublicPage, type Seeded } from "./helpers/publicPageSeed";

/**
 * Opravy okolo záujemcov: názov sekcie, adresa stránky (subdoména ako suffix), lupa pri šablónach, stav záujemcu
 * nezablokuje pozvánku a okamžitá validácia formulára na verejnej stránke. Dočasný tréner (Business) + vlastné dáta.
 * Snímky: ZS_SHOTS=<priečinok>.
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
const SHOTS = process.env.ZS_SHOTS;
// snímky: ZS_W = šírka okna, ZS_DARK=1 = tmavý režim appky, ZS_NOSUBMIT=1 = bez ostrého odoslania (limit na IP)
if (process.env.ZS_W) test.use({ viewport: { width: Number(process.env.ZS_W), height: 900 }, colorScheme: process.env.ZS_DARK ? "dark" : "light" });

test("telefón: pravidlo zhodné so serverom (cleanPhone)", () => {
  for (const ok of ["", "+421 900 123 456", "0900-123-456", "(02) 5555 1234"]) expect(cleanPhone(ok).ok, ok).toBe(true);
  for (const bad of ["abc", "12345", "+421 900 123 456 789 000", "12-ab-34567890"]) expect(cleanPhone(bad).ok, bad).toBe(false);
});

test.describe("záujemcovia: opravy (reálna DB)", () => {
  test.skip(!url || !anon || !serviceRole, "chýbajú Supabase env premenné");
  test.describe.configure({ mode: "serial" });

  let admin: SupabaseClient;
  const stamp = Date.now().toString(36);
  const email = `e2e.zs.${stamp}@fitpilot-testaccount.com`;
  let trainerId = "";
  let seeded: Seeded | null = null;
  let leadId = "";
  const shot = async (page: Page, rawName: string) => {
    const name = process.env.ZS_DARK ? `${rawName}-dark` : rawName;
    if (!SHOTS) return;
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
  };

  test.beforeAll(async () => {
    admin = createClient(url!, serviceRole!, AUTH);
    const r = await admin.auth.admin.createUser({ email, password: "E2e#Zs2026!x", email_confirm: true, user_metadata: { full_name: "E2E ZS Tréner", role: "trainer", terms_version: TERMS_VERSION } });
    if (r.error) throw new Error(r.error.message);
    trainerId = r.data.user!.id;
    await admin.from("trainer_subscriptions").upsert({ trainer_id: trainerId, tier: "business", status: "active", comped: true });
    seeded = await seedPublicPage(admin, trainerId, { handle: `e2e-zs-${stamp}`, gallery: 0, withPhoto: false });
    const ins = await admin
      .from("trainer_leads")
      .insert({ trainer_id: trainerId, goal: "fitness", experience: "beginner", consent_version: "e2e", availability: "", message: "", name: "E2E Záujemca", email: `e2e.lead.${stamp}@example.com` })
      .select("id")
      .single();
    expect(ins.error).toBeNull();
    leadId = ins.data!.id as string;
    const names = ["Silový A", "Silový B", "Mobilita"];
    const tpl = await admin.from("plan_templates").insert(names.map((n) => ({ trainer_id: trainerId, name: `E2E ${n}` })));
    expect(tpl.error).toBeNull();
  });
  test.afterAll(async () => {
    if (!admin) return;
    await admin.from("trainer_leads").delete().eq("trainer_id", trainerId);
    await admin.from("trainer_lead_attempts").delete().eq("trainer_id", trainerId);
    await admin.from("plan_templates").delete().eq("trainer_id", trainerId);
    await seeded?.restore().catch(() => {});
    await admin.from("trainer_public_profiles").delete().eq("trainer_id", trainerId);
    if (trainerId) await admin.auth.admin.deleteUser(trainerId).catch(() => {});
  });

  test("názov sekcie a pole adresy so suffixom subdomény", async ({ page, baseURL }) => {
    test.setTimeout(90_000);
    await sessionLogin(page, email, baseURL!);
    await page.goto("/dashboard/nastavenia?sekcia=stranka");
    await expect(page.getByTestId("public-page-form").getByRole("link", { name: "Záujemcovia zo stránky", exact: true })).toBeVisible();
    // dev: základňa subdomén je „localhost“ → suffix za poľom, bez cestového prefixu
    const suffix = page.getByTestId("handle-suffix");
    await expect(suffix).toHaveText(".localhost");
    await expect(page.locator("#pp-handle")).toHaveValue(seeded!.handle);
    await expect(page.getByTestId("handle-preview")).toContainText(`${seeded!.handle}.localhost`);
    await expect(page.getByTestId("public-page-form")).not.toContainText("/t/");
    const [inputBox, sufBox] = [await page.locator("#pp-handle").boundingBox(), await suffix.boundingBox()];
    expect(sufBox!.x).toBeGreaterThan(inputBox!.x); // suffix je vpravo od poľa
    await page.locator("#pp-handle").locator("xpath=ancestor::div[1]").scrollIntoViewIfNeeded();
    await shot(page, `handle-${page.viewportSize()!.width}${process.env.ZS_DARK ? "-dark" : ""}`);
    await page.goto("/dashboard/nastavenia?sekcia=zaujemcovia");
    await expect(page.getByRole("tab", { name: "Záujemcovia zo stránky" })).toHaveAttribute("aria-selected", "true");
    await shot(page, `nav-zaujemcovia-${page.viewportSize()!.width}`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(overflow).toBe(false);
  });

  test("šablóny: lupa rozbalí pole, filtruje, × / Esc čistí, blur zatvára len prázdne", async ({ page, baseURL }) => {
    test.setTimeout(90_000);
    await sessionLogin(page, email, baseURL!);
    await page.goto("/dashboard/sablony");
    const wrap = page.locator("[data-tour=templates-search]");
    const btn = wrap.getByRole("button");
    const input = wrap.locator("input");
    await expect(btn).toHaveAttribute("aria-expanded", "false");
    await expect(input).toHaveCount(0);
    await shot(page, `sablony-zatvorene-${page.viewportSize()!.width}`);
    await btn.click();
    await expect(input).toBeFocused();
    await expect(btn).toHaveAttribute("aria-expanded", "true");
    await shot(page, `sablony-otvorene-${page.viewportSize()!.width}`);
    await input.fill("mobilita");
    await expect(page.getByText("E2E Mobilita").first()).toBeVisible();
    await expect(page.getByText("E2E Silový A")).toHaveCount(0);
    await page.locator("body").click({ position: { x: 2, y: 2 } });
    await expect(input).toBeVisible();
    await btn.click();
    await expect(input).toHaveCount(0);
    await expect(page.getByText("E2E Silový A").first()).toBeVisible();
    await btn.click();
    await input.fill("x");
    await page.keyboard.press("Escape");
    await expect(input).toHaveCount(0);
    await btn.click();
    await page.locator("body").click({ position: { x: 2, y: 2 } });
    await expect(input).toHaveCount(0);
  });

  test("detail záujemcu: zmena stavu nezablokuje ani nepremenuje tlačidlo pozvánky", async ({ page, baseURL }) => {
    test.setTimeout(90_000);
    await sessionLogin(page, email, baseURL!);
    await page.goto(`/dashboard/zaujemcovia/${leadId}`);
    const invite = page.getByTestId("lead-invite");
    const select = page.getByTestId("lead-status");
    await expect(invite).toHaveText("Poslať pozvánku");
    const inviteEnabled = await invite.isEnabled(); // závisí od nastavenia e-mailov na serveri
    // spomalíme server action, aby bol stav „beží“ pozorovateľný
    await page.route("**/*", async (route) => {
      if (route.request().method() === "POST" && route.request().headers()["next-action"]) await new Promise((r) => setTimeout(r, 1500));
      await route.continue();
    });
    await select.selectOption("contacted");
    await expect(select).toBeDisabled();
    await expect(invite).toHaveText("Poslať pozvánku");
    expect(await invite.isEnabled()).toBe(inviteEnabled);
    await expect(select).toBeEnabled({ timeout: 15_000 });
    await expect(select).toHaveValue("contacted");
    await expect(invite).toHaveText("Poslať pozvánku");
  });

  const combos = [
    { id: "klasik-ocean", template: "klasik", palette: "ocean" },
    { id: "klasik-midnight", template: "klasik", palette: "midnight" },
    { id: "sport", template: "sport" },
    { id: "minimal", template: "minimal" },
    { id: "wellness", template: "wellness" },
  ];
  for (const [i, c] of combos.entries()) {
    test(`verejná stránka (${c.id}): inline chyby e-mailu a telefónu, blokuje odoslanie${i === 0 ? ", platné odošle" : ""}`, async ({ page, baseURL }, info) => {
      test.setTimeout(120_000);
      const handle = `zs${stamp}-${c.id.replace("klasik-", "k")}`;
      const upd = await admin.from("trainer_public_profiles").update({ handle, published: true, template: c.template, ...(c.palette ? { palette: c.palette } : {}) }).eq("trainer_id", trainerId);
      expect(upd.error).toBeNull();
      await page.goto(`http://${handle}.localhost:${new URL(baseURL!).port}/`);
      const root = page.getByTestId("public-trainer-page");
      await expect(root).toHaveAttribute("data-template", c.template);
      const mail = root.locator("#lead-email");
      const phone = root.locator("#lead-phone");
      await mail.scrollIntoViewIfNeeded();
      // blur s neplatným e-mailom
      await mail.fill("nie-je-mail");
      await root.locator("#lead-name").focus();
      await expect(mail).toHaveAttribute("aria-invalid", "true");
      const err = root.getByTestId("lead-email-error");
      await expect(err).toHaveText("Zadaj platný e-mail.");
      await expect(err).toHaveAttribute("role", "alert");
      await expect(mail).toHaveAttribute("aria-describedby", "lead-email-error");
      // telefón
      await phone.fill("abc");
      await mail.focus();
      await expect(root.getByTestId("lead-phone-error")).toBeVisible();
      await expect(phone).toHaveAttribute("aria-invalid", "true");
      // odoslanie je zablokované a fokus ide na prvé neplatné pole
      await root.locator("#lead-name").fill("E2E Návštevník");
      await root.locator("#lead-goal").selectOption("health");
      await root.locator("#lead-exp").selectOption("intermediate");
      await root.locator("input[name=consent]").check();
      await root.getByTestId("lead-submit").click();
      await expect(mail).toBeFocused();
      await expect(root.getByTestId("lead-success")).toHaveCount(0);
      const w = page.viewportSize()!.width;
      await root.getByTestId("lead-form").scrollIntoViewIfNeeded();
      await shot(page, `forma-chyby-${c.id}-${w}`);
      // oprava za pochodu: chyba zmizne pri platnej hodnote
      await mail.fill("e2e.navstevnik@example.com");
      await expect(root.getByTestId("lead-email-error")).toHaveCount(0);
      await expect(mail).not.toHaveAttribute("aria-invalid", "true");
      await phone.fill("+421 900 123 456");
      await expect(root.getByTestId("lead-phone-error")).toHaveCount(0);
      if (i === 0 && info.project.name === "desktop" && !process.env.ZS_NOSUBMIT) {
        await root.getByTestId("lead-submit").click();
        await expect(root.getByTestId("lead-success")).toBeVisible({ timeout: 20_000 });
        const { data } = await admin.from("trainer_leads").select("phone").eq("trainer_id", trainerId).eq("email", "e2e.navstevnik@example.com");
        expect(data).toHaveLength(1);
      }
    });
  }
});
