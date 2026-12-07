import { test, expect, type Browser, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { sessionLogin } from "./helpers/sessionLogin";
import { TERMS_VERSION } from "../lib/legal/terms";

/**
 * Zvončeky vo výžive (reálna DB, dočasný tréner + klient, len desktop, sériovo):
 *  klient: nový jedálniček (published_at, odkaz ?plan=), >10 skrytých nezatieni nový, upravený zverejnený jedálniček
 *  (tréner uloží v builderi → content_updated_at), upravené makrá od trénera;
 *  tréner: klient si nastavil vlastné makrá, klient nezapisuje stravu.
 * Časti závislé od 0101 (published_at, content_updated_at) sa bez migrácie preskočia.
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
const PASSWORD = "E2e#ZvoncekStrava2026!";
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

test.describe("zvončeky výživy (reálna DB)", () => {
  test.skip(!url || !anon || !serviceRole, "chýbajú Supabase env premenné");
  test.describe.configure({ mode: "serial" });

  let admin: SupabaseClient;
  let migrated = false;
  const stamp = Date.now().toString().slice(-7);
  const trainerEmail = `e2e.zvstrava.trener.${stamp}@fitpilot-testaccount.com`;
  const clientEmail = `e2e.zvstrava.klient.${stamp}@fitpilot-testaccount.com`;
  const clientName = `E2E Strava Klient ${stamp}`;
  let trainerId = "";
  let clientUserId = "";
  let clientId = "";
  let baseURL = "";
  let clientPage: Page;
  let trainerPage: Page;
  const planIds: string[] = [];

  const meta = (full_name: string, role: string) => ({ full_name, role, terms_version: TERMS_VERSION });
  const macros = (kcal: number) => ({
    sex: "muz", age: 30, weight_kg: 80, height_cm: 180, activity_level: "stredna", goal: "udrzanie",
    bmr: 1700, tdee: 2400, calories_target: kcal, protein_g: 150, carbs_g: 250, fat_g: 70,
  });

  /** Zverejnený jedálniček trénera; `createdDaysAgo` = vytvorený dávno, zverejnený až teraz. */
  async function plan(name: string, createdDaysAgo = 0, published = true): Promise<string> {
    const { data, error } = await admin
      .from("meal_plans")
      .insert({ client_id: clientId, trainer_id: trainerId, name, published: false, created_at: ago(createdDaysAgo) })
      .select("id")
      .single();
    if (error) throw new Error(`meal_plans insert: ${error.message}`);
    await admin.from("meal_days").insert({ plan_id: data.id, day_number: 1, name: "Deň 1", meals: [] });
    if (published) await admin.from("meal_plans").update({ published: true }).eq("id", data.id);
    planIds.push(data.id);
    return data.id;
  }

  const clientBell = async () => (await clientPage.request.get("/api/portal/attention")).json().then((r) => r.data);
  const trainerBell = async () => (await trainerPage.request.get("/api/dashboard/attention")).json().then((r) => r.data);

  async function openBell(page: Page, path: string) {
    await page.goto(path);
    await page.getByRole("button", { name: /^Upozornenia/ }).click();
    return page.getByRole("region", { name: "Upozornenia" });
  }

  test.beforeAll(async ({ browser }: { browser: Browser }, testInfo) => {
    if (testInfo.project.name !== "desktop") return;
    admin = createClient(url!, serviceRole!, AUTH);
    migrated = !(await admin.from("meal_plans").select("published_at, content_updated_at").limit(1)).error;
    const t = await admin.auth.admin.createUser({ email: trainerEmail, password: PASSWORD, email_confirm: true, user_metadata: meta("E2E Zvonček Tréner", "trainer") });
    const c = await admin.auth.admin.createUser({ email: clientEmail, password: PASSWORD, email_confirm: true, user_metadata: meta(clientName, "client") });
    if (t.error || c.error) throw new Error(`createUser: ${t.error?.message ?? c.error?.message}`);
    trainerId = t.data.user!.id;
    clientUserId = c.data.user!.id;
    await admin.from("trainer_subscriptions").upsert({ trainer_id: trainerId, tier: "business", status: "active", comped: true });
    const { data: row } = await admin.from("clients").select("id, invite_code").eq("user_id", clientUserId).single();
    clientId = row!.id;
    // spárovanie ako pri pridaní kódom (service role: priamo nastaviť trénera)
    const linked = await admin.from("clients").update({ trainer_id: trainerId, full_name: clientName }).eq("id", clientId);
    expect(linked.error).toBeNull();

    baseURL = String(testInfo.project.use.baseURL ?? "http://localhost:3060");
    clientPage = await (await browser.newContext({ baseURL })).newPage();
    trainerPage = await (await browser.newContext({ baseURL })).newPage();
    await sessionLogin(clientPage, clientEmail, baseURL);
    await sessionLogin(trainerPage, trainerEmail, baseURL);
  });

  test.afterAll(async () => {
    if (!admin) return;
    if (trainerId) await admin.auth.admin.deleteUser(trainerId).catch(() => {});
    if (clientId) await admin.from("clients").delete().eq("id", clientId);
    if (planIds.length) await admin.from("meal_plans").delete().in("id", planIds);
    if (clientUserId) await admin.auth.admin.deleteUser(clientUserId).catch(() => {});
  });

  test("1+2: jedálniček vytvorený dávno, zverejnený dnes → zvonček; odkaz otvorí ten plán, aktívny sa nemení", async ({}, info) => {
    test.skip(info.project.name !== "desktop", "zápis do DB len raz (desktop)");
    test.skip(!migrated, "migrácia 0101 (published_at) na tejto DB ešte nebežala");
    const older = await plan(`E2E Starší ${stamp}`, 1);
    const fresh = await plan(`E2E Nový ${stamp}`, 30);
    // nový je v zvončeku napriek created_at spred 30 dní
    const data = await clientBell();
    expect(data.newMealPlans.map((p: { id: string }) => p.id)).toContain(fresh);

    // tréner mal aj iný jedálniček dnes zverejnený → zoznam s odkazmi na každý plán
    const panel = await openBell(clientPage, "/portal");
    await expect(panel.getByRole("link", { name: `E2E Nový ${stamp}` })).toHaveAttribute("href", `/portal/strava?plan=${fresh}`);
    await expect(panel.getByRole("link", { name: `E2E Starší ${stamp}` })).toHaveAttribute("href", `/portal/strava?plan=${older}`);

    await panel.getByRole("link", { name: `E2E Nový ${stamp}` }).click();
    await clientPage.waitForURL(/\/portal\/strava/);
    await expect(clientPage.getByText(`E2E Nový ${stamp}`).first()).toBeVisible();
    await expect(clientPage.getByText(`E2E Starší ${stamp}`)).toHaveCount(0);
    // zobrazený, nie nastavený ako aktívny
    const active = await admin.from("clients").select("active_meal_plan_id").eq("id", clientId).single();
    expect(active.data?.active_meal_plan_id).toBeNull();
    // otvorením sa upozornenie skrylo a po obnovení sa nevráti
    await expect.poll(async () => (await clientBell()).newMealPlans.map((p: { id: string }) => p.id)).not.toContain(fresh);
    await clientPage.reload();
    expect((await clientBell()).newMealPlans.map((p: { id: string }) => p.id)).not.toContain(fresh);
    expect((await clientBell()).newMealPlans.map((p: { id: string }) => p.id)).toContain(older);
  });

  test("3: viac než 10 skrytých jedálničkov nezatieni nový", async ({}, info) => {
    test.skip(info.project.name !== "desktop", "zápis do DB len raz (desktop)");
    const many: string[] = [];
    for (let i = 0; i < 12; i++) many.push(await plan(`E2E Skrytý ${i} ${stamp}`));
    await admin.from("client_notification_dismissals").upsert(many.map((id) => ({ client_id: clientId, key: `meal:${id}`, dismissed_until: null })));
    const fresh = await plan(`E2E Po skrytých ${stamp}`);
    const ids = (await clientBell()).newMealPlans.map((p: { id: string }) => p.id);
    expect(ids).toContain(fresh);
    for (const id of many) expect(ids).not.toContain(id);
  });

  test("5: tréner upraví zverejnený jedálniček → zvonček klienta; koncept a prvé zverejnenie nie", async ({}, info) => {
    test.skip(info.project.name !== "desktop", "zápis do DB len raz (desktop)");
    test.skip(!migrated, "migrácia 0101 (content_updated_at) na tejto DB ešte nebežala");
    const id = await plan(`E2E Upravovaný ${stamp}`);
    // prvé zverejnenie = žiadna úprava
    expect((await admin.from("meal_plans").select("content_updated_at").eq("id", id).single()).data?.content_updated_at).toBeNull();
    expect((await clientBell()).editedMealPlans.map((p: { id: string }) => p.id)).not.toContain(id);

    // zverejnený a hneď upravený ukáže len „nový“ — klient ho najprv „videl“ (skryl)
    expect((await clientBell()).newMealPlans.map((p: { id: string }) => p.id)).toContain(id);
    await admin.from("client_notification_dismissals").upsert({ client_id: clientId, key: `meal:${id}`, dismissed_until: null });
    const stampOf = async () => (await admin.from("meal_plans").select("content_updated_at").eq("id", id).single()).data?.content_updated_at ?? null;
    const save = async () => {
      const before = await stampOf();
      await trainerPage.goto(`/dashboard/jedalnicky/jedalnicek/${id}`);
      await trainerPage.getByRole("button", { name: "Duplikovať" }).click();
      await trainerPage.getByRole("button", { name: "Uložiť zmeny" }).click();
      await expect.poll(stampOf, { timeout: 15_000 }).not.toBe(before);
    };
    await save();
    const row = (await admin.from("meal_plans").select("content_updated_at").eq("id", id).single()).data;
    expect(row?.content_updated_at).not.toBeNull();
    expect((await clientBell()).editedMealPlans.map((p: { id: string }) => p.id)).toContain(id);

    // odkaz → ten plán; skrytie pretrvá po obnovení
    const panel = await openBell(clientPage, "/portal");
    const link = panel.getByRole("link", { name: `Tréner upravil jedálniček: E2E Upravovaný ${stamp}` });
    await expect(link).toHaveAttribute("href", `/portal/strava?plan=${id}`);
    await panel.getByText(`Tréner upravil jedálniček: E2E Upravovaný ${stamp}`).locator("..").getByRole("button", { name: "Skryť" }).click();
    await clientPage.reload();
    expect((await clientBell()).editedMealPlans.map((p: { id: string }) => p.id)).not.toContain(id);

    // ďalšia úprava vyskočí znova (kľúč nesie čas úpravy)
    await clientPage.waitForTimeout(1_200);
    await save();
    expect((await clientBell()).editedMealPlans.map((p: { id: string }) => p.id)).toContain(id);
  });

  test("4: tréner upravil makrá → zvonček klienta, skrytie pretrvá, nová úprava vyskočí", async ({}, info) => {
    test.skip(info.project.name !== "desktop", "zápis do DB len raz (desktop)");
    expect((await admin.from("nutrition_profiles").upsert({ client_id: clientId, trainer_id: trainerId, ...macros(2400) }, { onConflict: "client_id" })).error).toBeNull();
    expect((await clientBell()).macro).toMatchObject({ caloriesTarget: 2400 });

    const panel = await openBell(clientPage, "/portal");
    const link = panel.getByRole("link", { name: /Tréner ti upravil makro cieľ: 2.400 kcal/ });
    await expect(link).toHaveAttribute("href", "/portal/strava");
    await link.click();
    await clientPage.waitForURL(/\/portal\/strava/);
    await expect.poll(async () => (await clientBell()).macro).toBeNull();
    await clientPage.reload();
    expect((await clientBell()).macro).toBeNull();

    await clientPage.waitForTimeout(1_200);
    await admin.from("nutrition_profiles").update({ calories_target: 2300 }).eq("client_id", clientId);
    expect((await clientBell()).macro).toMatchObject({ caloriesTarget: 2300 });
    // riadok, ktorý nepatrí trénerovi (odpojený / cudzí), sa neukáže
    await admin.from("nutrition_profiles").update({ trainer_id: null }).eq("client_id", clientId);
    expect((await clientBell()).macro).toBeNull();
    await admin.from("nutrition_profiles").update({ trainer_id: trainerId }).eq("client_id", clientId);
  });

  test("6: klient si nastavil vlastné makrá → zvonček trénera", async ({}, info) => {
    test.skip(info.project.name !== "desktop", "zápis do DB len raz (desktop)");
    const ins = await admin.from("client_macro_goals").upsert({ client_id: clientId, ...macros(2100), active: true }, { onConflict: "client_id" });
    test.skip(!!ins.error, "migrácia 0089 (client_macro_goals) na tejto DB ešte nebežala");
    expect((await trainerBell()).ownMacros).toEqual([expect.objectContaining({ id: clientId, name: clientName, caloriesTarget: 2100 })]);

    const panel = await openBell(trainerPage, "/dashboard");
    await expect(panel.getByText("1 klient si nastavil/-a vlastné makrá")).toBeVisible();
    // čerstvo spárovaný testovací klient je vo zvončeku aj ako „nový klient“ — vyber odkaz na výživu
    const link = panel.locator(`a[href$="?sekcia=jedalnicky"]`, { hasText: clientName });
    await expect(link).toHaveAttribute("href", `/dashboard/klienti/${clientId}?sekcia=jedalnicky`);
    await link.click();
    await trainerPage.waitForURL(/sekcia=jedalnicky/);
    // otvorenie klienta upozornenie skryje; po obnovení sa nevráti
    await trainerPage.reload();
    await expect.poll(async () => (await trainerBell()).ownMacros).toEqual([]);

    // vypnuté vlastné makrá = nič; nová úprava vyskočí znova
    await admin.from("client_macro_goals").update({ active: false }).eq("client_id", clientId);
    expect((await trainerBell()).ownMacros).toEqual([]);
    await trainerPage.waitForTimeout(1_200);
    await admin.from("client_macro_goals").update({ active: true, calories_target: 2200 }).eq("client_id", clientId);
    expect((await trainerBell()).ownMacros).toHaveLength(1);
    await admin.from("client_macro_goals").delete().eq("client_id", clientId);
  });

  test("7: klient nezapisuje stravu ≥ 5 dní → zvonček trénera, zápis ho zruší, skrytie na 7 dní", async ({}, info) => {
    test.skip(info.project.name !== "desktop", "zápis do DB len raz (desktop)");
    // klient s makrami od trénera, ktoré dostal pred 8 dňmi, a bez zápisu
    await admin.from("meal_plans").delete().in("id", planIds);
    await admin.from("nutrition_profiles").update({ created_at: ago(8) }).eq("client_id", clientId);
    const bell = await trainerBell();
    expect(bell.noFoodLog).toEqual([expect.objectContaining({ id: clientId, name: clientName, days: 8 })]);

    const panel = await openBell(trainerPage, "/dashboard");
    await expect(panel.getByText("1 klient nezapisuje stravu")).toBeVisible();
    await expect(panel.getByText("8 dní bez zápisu jedla")).toBeVisible();
    await expect(panel.getByRole("link", { name: clientName }).first()).toHaveAttribute("href", `/dashboard/klienti/${clientId}?sekcia=jedalnicky`);

    // skrytie (×) pretrvá po obnovení
    // noFoodLog je vo zvončeku pred „novým klientom“ s rovnakým menom
    await panel.getByRole("button", { name: new RegExp(`^Skryť ${clientName}`) }).first().click();
    await trainerPage.reload();
    expect((await trainerBell()).noFoodLog).toEqual([]);
    const dismissal = await admin.from("notification_dismissals").select("key, dismissed_until").eq("trainer_id", trainerId).like("key", "nolog:%");
    expect(dismissal.data).toHaveLength(1);
    expect(Date.parse(dismissal.data![0].dismissed_until) - Date.now()).toBeGreaterThan(6 * DAY);

    // zápis jedla → klient vypadne aj bez skrytia
    await admin.from("notification_dismissals").delete().eq("trainer_id", trainerId);
    expect((await trainerBell()).noFoodLog).toHaveLength(1);
    await admin.from("food_logs").insert({ client_id: clientId, food_name: `E2E jedlo ${stamp}`, meal_slot: "obed", grams: 100 });
    expect((await trainerBell()).noFoodLog).toEqual([]);
    // starý zápis (6 dní) → opäť mešká
    await admin.from("food_logs").delete().eq("client_id", clientId);
    await admin.from("food_logs").insert({ client_id: clientId, food_name: `E2E jedlo ${stamp}`, meal_slot: "obed", grams: 100, eaten_on: ago(6).slice(0, 10) });
    expect((await trainerBell()).noFoodLog).toEqual([expect.objectContaining({ id: clientId })]);
    // ukončená spolupráca = nie je aktuálna starostlivosť
    await admin.from("clients").update({ ended_at: new Date().toISOString() }).eq("id", clientId);
    expect((await trainerBell()).noFoodLog).toEqual([]);
  });
});
