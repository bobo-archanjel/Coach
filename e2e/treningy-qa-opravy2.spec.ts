import { test, expect } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "crypto";
import { TERMS_VERSION } from "../lib/legal/terms";
import { sessionLogin } from "./helpers/sessionLogin";

/**
 * QA opravy tréningov (kolo 2), reálna DB, dočasný tréner + klient (admin API, na konci sa zmažú):
 *  1) súbežný zápis: „Ukončiť tréning“ po zápise v inom tabe → hláška, formulár aj hodnoty ostanú,
 *  2) komentár k celému tréningu neoznačí skryté komentáre k cvikom ako videné (až po „Zobraziť cviky“),
 *  6) klient na zmazanie má v zozname klientov odznak „Zmaže sa …“.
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
const PASSWORD = "E2e#QaOpravy2026!";

test.describe("tréningy QA opravy 2 (reálna DB)", () => {
  test.skip(!url || !anon || !serviceRole, "chýbajú Supabase env premenné");
  test.describe.configure({ mode: "serial" });

  let admin: SupabaseClient;
  const stamp = Date.now().toString().slice(-7);
  const trainerEmail = `e2e.qa2.trener.${stamp}@fitpilot-testaccount.com`;
  const clientEmail = `e2e.qa2.klient.${stamp}@fitpilot-testaccount.com`;
  let trainerId = "";
  let clientUserId = "";
  let clientId = "";
  let planId = "";
  let dayId = "";
  let day2Id = "";
  let manualClientId = "";
  const exA = { entry_id: randomUUID(), exercise_id: null, exercise_name: "E2E Drep", sets: 2, reps: "8", load_kg: 60, tempo: null, rest_seconds: 90 };
  const exB = { entry_id: randomUUID(), exercise_id: null, exercise_name: "E2E Tlak", sets: 2, reps: "10", load_kg: 40, tempo: null, rest_seconds: 90 };
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Bratislava" }).format(new Date());

  test.beforeAll(async () => {
    admin = createClient(url!, serviceRole!, AUTH);
    const mk = async (email: string, role: string, name: string) => {
      const r = await admin.auth.admin.createUser({
        email,
        password: PASSWORD,
        email_confirm: true,
        user_metadata: { full_name: name, role, terms_version: TERMS_VERSION },
      });
      if (r.error) throw new Error(`createUser ${email}: ${r.error.message}`);
      return r.data.user!.id;
    };
    trainerId = await mk(trainerEmail, "trainer", "E2E QA2 Tréner");
    clientUserId = await mk(clientEmail, "client", "E2E QA2 Klient");
    await admin.from("trainer_subscriptions").upsert({ trainer_id: trainerId, tier: "business", status: "active", comped: true });

    const { data: row } = await admin.from("clients").select("id").eq("user_id", clientUserId).single();
    clientId = row!.id;
    // klient s účtom priradený trénerovi priamo (service role) — párovanie nie je predmetom testu
    const paired = await admin.from("clients").update({ trainer_id: trainerId, paired_at: new Date().toISOString() }).eq("id", clientId);
    expect(paired.error).toBeNull();

    const { data: plan } = await admin
      .from("workout_plans")
      .insert({ client_id: clientId, trainer_id: trainerId, name: `E2E QA2 plán ${stamp}`, published: true })
      .select("id")
      .single();
    planId = plan!.id;
    const { data: day } = await admin
      .from("workout_days")
      .insert({ plan_id: planId, day_number: 1, name: `E2E QA2 deň ${stamp}`, exercises: [exA, exB] })
      .select("id")
      .single();
    dayId = day!.id;
    // druhý deň pre test komentárov (dokončený záznam je zamknutý, nedá sa zmazať — preto vlastný deň)
    const { data: day2 } = await admin
      .from("workout_days")
      .insert({ plan_id: planId, day_number: 2, name: `E2E QA2 deň B ${stamp}`, exercises: [exA, exB] })
      .select("id")
      .single();
    day2Id = day2!.id;
    await admin.from("clients").update({ active_plan_id: planId }).eq("id", clientId);

    const manual = await admin
      .from("clients")
      .insert({ trainer_id: trainerId, full_name: `E2E Na zmazanie ${stamp}`, deletion_requested_at: new Date(Date.now() - 5 * 86_400_000).toISOString(), deletion_requested_by: "trainer" })
      .select("id")
      .single();
    expect(manual.error).toBeNull();
    manualClientId = manual.data!.id;
  });

  test.afterAll(async () => {
    if (manualClientId) await admin.from("clients").delete().eq("id", manualClientId);
    if (planId) await admin.from("workout_plans").delete().eq("id", planId);
    if (clientId) await admin.from("clients").delete().eq("id", clientId);
    if (trainerId) await admin.auth.admin.deleteUser(trainerId).catch(() => {});
    if (clientUserId) await admin.auth.admin.deleteUser(clientUserId).catch(() => {});
  });

  test("súbežný zápis: hláška ostane, formulár aj hodnoty sa nestratia", async ({ page, baseURL }, info) => {
    test.skip(info.project.name !== "desktop", "zápis do DB len raz (desktop)");
    test.setTimeout(120_000);
    await sessionLogin(page, clientEmail, baseURL!);
    await page.goto("/portal");
    await page.getByRole("button", { name: "Začať tréning" }).click();
    const form = page.locator("[data-tour=workout-form]");
    await expect(form).toBeVisible();
    const firstInput = form.locator("input[inputmode='decimal'], input[type='number'], input[inputmode='numeric']").first();
    await firstInput.fill("77");

    // medzitým vznikne záznam pre ten istý deň (druhý tab)
    const ins = await admin
      .from("workout_logs")
      .insert({ client_id: clientId, workout_day_id: dayId, performed_on: today, status: "completed", entries: [] })
      .select("id")
      .single();
    expect(ins.error).toBeNull();

    await page.locator("[data-tour=workout-finish]").click();
    await page.getByRole("button", { name: "Áno, ukončiť" }).click();
    const err = page.getByTestId("finish-error");
    await expect(err).toContainText("už máš dnes zapísaný");
    // formulár a zadaná hodnota ostali
    await expect(form).toBeVisible();
    await expect(firstInput).toHaveValue("77");
    await expect(page.getByTestId("finish-conflict-refresh")).toBeVisible();
    // „Zobraziť zapísaný tréning“ prepne kartu na hotový tréning
    await page.getByTestId("finish-conflict-refresh").click();
    await expect(page.locator("[data-tour=workout-form]")).toHaveCount(0, { timeout: 20_000 });
  });

  test("komentár k celému tréningu neoznačí skryté komentáre k cvikom ako videné", async ({ page, baseURL }, info) => {
    test.skip(info.project.name !== "desktop", "zápis do DB len raz (desktop)");
    test.setTimeout(120_000);
    const probe = await admin.from("workout_log_comments").select("id", { head: true, count: "exact" });
    test.skip(!!probe.error, "Migrácia 0092 ešte nebežala.");
    const entries = [exA, exB].map((e) => ({ entryId: e.entry_id, name: e.exercise_name, sets: [{ reps: 8, weight: e.load_kg }, { reps: 8, weight: e.load_kg }] }));
    const { data: log, error } = await admin
      .from("workout_logs")
      .insert({ client_id: clientId, workout_day_id: day2Id, performed_on: today, status: "completed", entries, rpe: 7 })
      .select("id")
      .single();
    expect(error).toBeNull();
    const logId = log!.id as string;
    await admin.from("workout_log_comments").insert([
      { workout_log_id: logId, trainer_id: trainerId, client_id: clientId, exercise_key: null, body: "E2E celý tréning" },
      { workout_log_id: logId, trainer_id: trainerId, client_id: clientId, exercise_key: exA.entry_id, body: "E2E komentár k cviku" },
    ]);
    const seen = async () =>
      Object.fromEntries(
        ((await admin.from("workout_log_comments").select("exercise_key, seen_at").eq("workout_log_id", logId)).data ?? []).map((r) => [r.exercise_key ?? "whole", !!r.seen_at]),
      );

    // klient si cviky tohto záznamu zbalil skôr (voľba je v prehliadači) → komentáre k cvikom nie sú vidieť
    await page.addInitScript((key) => localStorage.setItem(key, "1"), `fitpilot.done.collapsed.v1:${logId}`);
    await sessionLogin(page, clientEmail, baseURL!);
    await page.goto("/portal");
    await expect(page.getByTestId("client-workout-comment")).toContainText("E2E celý tréning", { timeout: 20_000 });
    await page.waitForTimeout(2500);
    // cvik je zbalený → jeho komentár nikto nevidel, nesmie byť videný
    expect((await seen())[exA.entry_id]).toBe(false);
    await expect(page.getByTestId("client-exercise-comment")).toHaveCount(0);

    await page.getByTestId("done-toggle").click();
    await expect(page.getByTestId("client-exercise-comment")).toContainText("E2E komentár k cviku");
    await expect.poll(async () => (await seen())[exA.entry_id], { timeout: 15_000 }).toBe(true);
    expect((await seen()).whole).toBe(true);
  });

  test("klient na zmazanie má v zozname klientov odznak", async ({ page, baseURL }) => {
    await sessionLogin(page, trainerEmail, baseURL!);
    await page.goto("/dashboard");
    const card = page.locator("article", { hasText: `E2E Na zmazanie ${stamp}` });
    await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(card).toContainText(/Zmaže sa/);
  });
});
