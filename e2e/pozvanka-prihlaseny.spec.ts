// i18n-ignore-file: QA opravy klientov (B) — pozvánka pre prihlásených, karta pozvánky, registrácia z pozvánky, prvý render portálu
import { test, expect } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
import { TERMS_VERSION } from "../lib/legal/terms";
import { sessionLogin } from "./helpers/sessionLogin";

/**
 * /pozvanka/<odkaz> podľa stavu návštevníka (hosť / klient bez trénera / klient s trénerom / tréner),
 * /prihlasenie pre prihláseného (presmerovanie), podnadpis registrácie z pozvánky,
 * karta pozvánky s definitívnou chybou ostane až do „Zavrieť“,
 * prvý render portálu po zmazaní riadku klienta nehlási „nie je prepojený“.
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

test.describe("pozvánka pre prihlásených (reálna DB)", () => {
  test.skip(!url || !anon || !serviceRole, "chýbajú Supabase env premenné");
  test.describe.configure({ mode: "serial", timeout: 120_000 });

  let admin: SupabaseClient;
  let brandingMissing = false;
  const stamp = Date.now().toString().slice(-7);
  const slug = randomBytes(10).toString("hex");
  const mail = (k: string) => `e2e.pozvanka.${k}.${stamp}@fitpilot-testaccount.com`;
  const ids: Record<string, string> = {};

  async function user(key: string, role: "trainer" | "client") {
    const r = await admin.auth.admin.createUser({
      email: mail(key),
      password: "E2e#Pozvanka2026!x",
      email_confirm: true,
      user_metadata: { full_name: `E2E Pozvanka ${key}`, role, terms_version: TERMS_VERSION },
    });
    if (r.error) throw new Error(r.error.message);
    ids[key] = r.data.user!.id;
  }

  test.beforeAll(async () => {
    admin = createClient(url!, serviceRole!, AUTH);
    await user("trener", "trainer");
    await admin.from("trainer_subscriptions").upsert({ trainer_id: ids.trener, tier: "business", status: "active", comped: true });
    const b = await admin.from("trainer_branding").insert({ trainer_id: ids.trener, invite_slug: slug, brand_name: "E2E Značka" });
    brandingMissing = Boolean(b.error);
    if (brandingMissing) return;
    for (const k of ["volny", "svojtrener", "chyba", "purge"]) await user(k, "client");
    // klient s trénerom
    await admin.from("clients").update({ trainer_id: ids.trener }).eq("user_id", ids.svojtrener);
  });

  test.afterAll(async () => {
    await admin.from("trainer_branding").delete().eq("trainer_id", ids.trener ?? "");
    for (const id of Object.values(ids)) {
      await admin.from("clients").delete().eq("user_id", id);
      await admin.from("clients").delete().eq("trainer_id", id);
      await admin.auth.admin.deleteUser(id).catch(() => {});
    }
  });

  test("hosť: Vytvoriť účet; registrácia z pozvánky ukáže značku trénera", async ({ page, context, baseURL }) => {
    test.skip(brandingMissing, "tabuľka trainer_branding nie je dostupná");
    await page.goto(`/pozvanka/${slug}`);
    await expect(page.getByTestId("invite-cta")).toHaveText("Vytvoriť účet");
    // cookie fp_invite nastavil middleware → podnadpis registrácie
    await page.goto("/prihlasenie#register");
    await expect(page.getByTestId("client-sub")).toContainText("od E2E Značka");
    await expect(page.getByTestId("client-sub")).not.toContainText("pošli");
    // bez pozvánky pôvodný text
    await context.clearCookies();
    await page.goto("/prihlasenie?bez=pozvanky#register");
    await expect(page.getByTestId("client-sub")).toContainText("vlastný kód");
    void baseURL;
  });

  test("klient bez trénera: Pripojiť sa → portál s kartou; prihlásený na /prihlasenie ide do portálu", async ({ page, baseURL }) => {
    test.skip(brandingMissing, "tabuľka trainer_branding nie je dostupná");
    await sessionLogin(page, mail("volny"), baseURL!);
    await page.goto(`/pozvanka/${slug}`);
    await expect(page.getByTestId("invite-cta")).toHaveCount(0);
    await page.getByTestId("invite-cta-join").click();
    await expect(page).toHaveURL(/\/portal/);
    await expect(page.getByTestId("invite-card")).toBeVisible({ timeout: 30_000 });
    await page.goto("/prihlasenie");
    await expect(page).toHaveURL(/\/portal/);
  });

  test("klient s trénerom: vysvetlenie + odkaz na Profil; tréner: poznámka + odkaz na dashboard", async ({ page, baseURL }) => {
    test.skip(brandingMissing, "tabuľka trainer_branding nie je dostupná");
    await sessionLogin(page, mail("svojtrener"), baseURL!);
    await page.goto(`/pozvanka/${slug}`);
    await expect(page.getByTestId("invite-has-trainer")).toBeVisible();
    await expect(page.getByTestId("invite-cta-profile")).toHaveAttribute("href", "/portal/profil");
    await page.context().clearCookies();
    await sessionLogin(page, mail("trener"), baseURL!);
    await page.goto(`/pozvanka/${slug}`);
    await expect(page.getByTestId("invite-is-trainer")).toBeVisible();
    await expect(page.getByTestId("invite-cta-dashboard")).toHaveAttribute("href", "/dashboard");
    await page.goto("/prihlasenie");
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test("karta pozvánky: definitívna chyba ostane viditeľná až do Zavrieť", async ({ page, baseURL }) => {
    test.skip(brandingMissing, "tabuľka trainer_branding nie je dostupná");
    const probe = await admin.rpc("claim_invite", { p_slug: "0".repeat(20) });
    test.skip(Boolean(probe.error && /Could not find|PGRST202/i.test(probe.error.message)), "claim_invite (0077) nie je v DB");
    await sessionLogin(page, mail("chyba"), baseURL!);
    await page.goto(`/pozvanka/${slug}`); // nastaví cookie
    await page.goto("/portal");
    const card = page.getByTestId("invite-card");
    await expect(card).toBeVisible();
    // odkaz medzitým prestane platiť
    await admin.from("trainer_branding").update({ invite_slug: null }).eq("trainer_id", ids.trener);
    await page.getByTestId("invite-join").click();
    await expect(card.getByRole("alert")).toBeVisible();
    await page.waitForTimeout(1500); // dosť času na prípadný refresh, ktorý by kartu odstránil
    await expect(card).toBeVisible();
    await page.getByTestId("invite-close").click();
    await expect(card).toHaveCount(0);
  });

  test("po zmazaní riadku klienta prvý render portálu už nehlási „nie je prepojený“", async ({ page, baseURL }) => {
    test.skip(brandingMissing, "tabuľka trainer_branding nie je dostupná");
    await sessionLogin(page, mail("purge"), baseURL!);
    await admin.from("clients").delete().eq("user_id", ids.purge);
    await page.goto("/portal");
    await expect(page.getByText("Tvoj účet ešte nie je prepojený s trénerom")).toHaveCount(0);
    const { data } = await admin.from("clients").select("id").eq("user_id", ids.purge);
    expect(data?.length).toBe(1);
  });
});
