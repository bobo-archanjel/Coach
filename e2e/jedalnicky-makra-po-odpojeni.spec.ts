import { test, expect } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { sessionLogin } from "./helpers/sessionLogin";
import { TERMS_VERSION } from "../lib/legal/terms";

/**
 * QA opravy jedálničkov (migrácia 0101):
 *  - po odpojení klienta (nutrition_profiles.trainer_id = null) klient vidí makrá ako „Pôvodne od trénera“ (appka, bez migrácie),
 *  - po opätovnom pridaní tréner makro cieľ prečíta aj uloží (osirelý riadok sa prevezme) — vyžaduje 0101,
 *  - tréner nevidí food_logs spred (opätovného) spárovania, klient svoje áno — vyžaduje 0101,
 *  - účet klienta po „purge“ (clients riadok zmazaný) sa pri otvorení Profilu obnoví (nový riadok + kód).
 * Dočasní používatelia cez admin API, na konci sa zmažú.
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
const PASSWORD = "E2e#MakraOdpojenie2026!";
const BASE = "http://localhost:3060";

const today = () => new Date().toLocaleDateString("sv", { timeZone: "Europe/Bratislava" });
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toLocaleDateString("sv", { timeZone: "Europe/Bratislava" });

/** Prihlásený API klient bez hesla (CAPTCHA): magic link cez service role + verifyOtp. */
async function apiAs(admin: SupabaseClient, email: string): Promise<SupabaseClient> {
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error || !data.properties?.hashed_token) throw new Error(`generateLink: ${error?.message}`);
  const api = createClient(url!, anon!, AUTH);
  const v = await api.auth.verifyOtp({ token_hash: data.properties.hashed_token, type: "magiclink" });
  if (v.error) throw new Error(`verifyOtp: ${v.error.message}`);
  return api;
}

test.describe("jedálničky: makrá po odpojení, súkromie denníka, obnova účtu (reálna DB)", () => {
  test.skip(!url || !anon || !serviceRole, "chýbajú Supabase env premenné");
  test.describe.configure({ mode: "serial" });

  let admin: SupabaseClient;
  let trainerApi: SupabaseClient;
  let clientApi: SupabaseClient;
  let migrated = false;
  const stamp = Date.now().toString().slice(-7);
  const trainerEmail = `e2e.makraodp.trener.${stamp}@fitpilot-testaccount.com`;
  const clientEmail = `e2e.makraodp.klient.${stamp}@fitpilot-testaccount.com`;
  const lostEmail = `e2e.makraodp.purge.${stamp}@fitpilot-testaccount.com`;
  let trainerId = "";
  let clientUserId = "";
  let clientRowId = "";
  let lostUserId = "";

  const macros = (kcal: number) => ({
    sex: "muz", age: 30, weight_kg: 80, height_cm: 180, activity_level: "stredna", goal: "udrzanie",
    bmr: 1700, tdee: 2400, calories_target: kcal, protein_g: 150, carbs_g: 250, fat_g: 70,
  });
  const meta = (full_name: string, role: string) => ({ full_name, role, terms_version: TERMS_VERSION });

  test.beforeAll(async () => {
    admin = createClient(url!, serviceRole!, AUTH);
    // migrácia 0101 = stĺpec meal_plans.published_at
    const probe = await admin.from("meal_plans").select("published_at").limit(1);
    migrated = !probe.error;

    const t = await admin.auth.admin.createUser({ email: trainerEmail, password: PASSWORD, email_confirm: true, user_metadata: meta("E2E Makra Tréner", "trainer") });
    const c = await admin.auth.admin.createUser({ email: clientEmail, password: PASSWORD, email_confirm: true, user_metadata: meta("E2E Makra Klient", "client") });
    const l = await admin.auth.admin.createUser({ email: lostEmail, password: PASSWORD, email_confirm: true, user_metadata: meta("E2E Purge Klient", "client") });
    if (t.error || c.error || l.error) throw new Error(`createUser: ${t.error?.message ?? c.error?.message ?? l.error?.message}`);
    trainerId = t.data.user!.id;
    clientUserId = c.data.user!.id;
    lostUserId = l.data.user!.id;
    await admin.from("trainer_subscriptions").upsert({ trainer_id: trainerId, tier: "business", status: "active", comped: true });

    trainerApi = await apiAs(admin, trainerEmail);
    clientApi = await apiAs(admin, clientEmail);

    const { data: row } = await admin.from("clients").select("id, invite_code").eq("user_id", clientUserId).single();
    clientRowId = row!.id;
    expect((await trainerApi.rpc("add_client_by_code", { p_code: row!.invite_code })).error).toBeNull();
    const saved = await trainerApi.from("nutrition_profiles").upsert({ client_id: clientRowId, trainer_id: trainerId, ...macros(2400) }, { onConflict: "client_id" });
    expect(saved.error).toBeNull();
  });

  test.afterAll(async () => {
    if (trainerId) await admin.auth.admin.deleteUser(trainerId).catch(() => {});
    await admin.from("clients").delete().in("user_id", [clientUserId, lostUserId].filter(Boolean));
    for (const id of [clientUserId, lostUserId]) if (id) await admin.auth.admin.deleteUser(id).catch(() => {});
  });

  test("po odpojení klient vidí makrá ako „Pôvodne od trénera“", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "zápis do DB len raz (desktop)");
    const rm = await trainerApi.rpc("remove_client_from_portfolio", { p_client_id: clientRowId });
    expect(rm.error).toBeNull();
    // osirelé makrá (0089) — pre istotu aj priamo, ak by ich staršia verzia RPC nenulovala
    await admin.from("nutrition_profiles").update({ trainer_id: null }).eq("client_id", clientRowId);

    await sessionLogin(page, clientEmail, BASE);
    await page.goto("/portal/strava");
    await expect(page.getByTestId("macro-source")).toHaveText("Pôvodne od trénera");
  });

  test("po opätovnom pridaní tréner makrá prečíta a uloží (osirelý riadok prevezme)", async ({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "zápis do DB len raz (desktop)");
    test.skip(!migrated, "migrácia 0101 na tejto DB ešte nebežala");
    const { data: row } = await admin.from("clients").select("invite_code").eq("id", clientRowId).single();
    expect((await trainerApi.rpc("add_client_by_code", { p_code: row!.invite_code })).error).toBeNull();

    // formulár trénera sa predvyplní z osirelého riadku
    const read = await trainerApi.from("nutrition_profiles").select("calories_target, trainer_id").eq("client_id", clientRowId).maybeSingle();
    expect(read.data?.calories_target).toBe(2400);

    // uloženie (upsert ako saveNutritionProfileAction) prejde a riadok prevezme
    const saved = await trainerApi.from("nutrition_profiles").upsert({ client_id: clientRowId, trainer_id: trainerId, ...macros(2200) }, { onConflict: "client_id" });
    expect(saved.error).toBeNull();
    const after = await admin.from("nutrition_profiles").select("calories_target, trainer_id").eq("client_id", clientRowId).single();
    expect(after.data).toMatchObject({ calories_target: 2200, trainer_id: trainerId });

    // ručné makrá (update ako saveManualMacrosAction) aj na znovu osirelom riadku
    await admin.from("nutrition_profiles").update({ trainer_id: null }).eq("client_id", clientRowId);
    const manual = await trainerApi.from("nutrition_profiles").update({ trainer_id: trainerId, calories_target: 2100 }).eq("client_id", clientRowId).select("id");
    expect(manual.error).toBeNull();
    expect(manual.data).toHaveLength(1);
  });

  test("cudzí tréner osirelý riadok nevidí ani neprepíše", async ({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "zápis do DB len raz (desktop)");
    test.skip(!migrated, "migrácia 0101 na tejto DB ešte nebežala");
    await admin.from("nutrition_profiles").update({ trainer_id: null }).eq("client_id", clientRowId);
    const o = await admin.auth.admin.createUser({ email: `e2e.makraodp.cudzi.${stamp}@fitpilot-testaccount.com`, password: PASSWORD, email_confirm: true, user_metadata: meta("E2E Cudzí Tréner", "trainer") });
    try {
      const other = await apiAs(admin, `e2e.makraodp.cudzi.${stamp}@fitpilot-testaccount.com`);
      const read = await other.from("nutrition_profiles").select("id").eq("client_id", clientRowId);
      expect(read.data ?? []).toHaveLength(0);
      const upd = await other.from("nutrition_profiles").update({ trainer_id: o.data.user!.id, calories_target: 999 }).eq("client_id", clientRowId).select("id");
      expect(upd.data ?? []).toHaveLength(0);
    } finally {
      await admin.auth.admin.deleteUser(o.data.user!.id).catch(() => {});
    }
  });

  test("tréner nevidí food_logs spred spárovania, klient všetky svoje", async ({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "zápis do DB len raz (desktop)");
    test.skip(!migrated, "migrácia 0101 na tejto DB ešte nebežala");
    const log = (eaten_on: string, food_name: string) => ({ client_id: clientRowId, eaten_on, meal_slot: "obed", food_name, grams: 100 });
    const ins = await admin.from("food_logs").insert([log(daysAgo(10), "E2E staré jedlo"), log(today(), "E2E dnešné jedlo")]);
    expect(ins.error).toBeNull();

    const trainerSees = await trainerApi.from("food_logs").select("food_name").eq("client_id", clientRowId);
    expect((trainerSees.data ?? []).map((r) => r.food_name)).toEqual(["E2E dnešné jedlo"]);
    const clientSees = await clientApi.from("food_logs").select("food_name").eq("client_id", clientRowId);
    expect((clientSees.data ?? []).map((r) => r.food_name).sort()).toEqual(["E2E dnešné jedlo", "E2E staré jedlo"]);
  });

  test("účet po purge (bez clients riadku) sa v Profile obnoví s kódom", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "zápis do DB len raz (desktop)");
    await admin.from("clients").delete().eq("user_id", lostUserId);
    expect((await admin.from("clients").select("id").eq("user_id", lostUserId)).data).toHaveLength(0);

    await sessionLogin(page, lostEmail, BASE);
    await page.goto("/portal/profil");
    await expect(page.getByText("Kód sa práve pripravuje")).toHaveCount(0);
    await expect.poll(async () => (await admin.from("clients").select("id, invite_code").eq("user_id", lostUserId)).data?.length).toBe(1);
    const { data } = await admin.from("clients").select("invite_code").eq("user_id", lostUserId).single();
    expect(data!.invite_code).toBeTruthy();
    await expect(page.getByText(data!.invite_code as string).first()).toBeVisible();

    // Denník a Chat použiteľné
    await page.goto("/portal/strava");
    await expect(page.locator("body")).not.toContainText("Application error");
    const res = await page.goto("/portal/chat");
    expect(res?.status()).toBeLessThan(400);
  });
});
