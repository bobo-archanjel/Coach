import { test, expect } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "crypto";
import { sessionLogin, apiSession } from "./helpers/sessionLogin";

/**
 * Komentáre trénera k dokončenému tréningu klienta (migrácia 0092): tréner pridá komentár k celému
 * tréningu aj ku cviku, klient ho vidí + upozornenie v zvončeku, úprava, zmazanie. Hodnoty klienta sa
 * nemenia. Reálna DB: QA tréner + QA klient; vlastný plán a dokončený záznam vytvorí service role
 * a v `finally` ich zmaže. Bez migrácie 0092 sa test preskočí (tabuľka neexistuje).
 */

try {
  process.loadEnvFile(".env.local");
} catch {
  /* bez .env.local sa test preskočí */
}
const trainerEmail = process.env.E2E_TRAINER_EMAIL;
const clientEmail = process.env.E2E_CLIENT_EMAIL;
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const hasEnv = !!(trainerEmail && clientEmail && process.env.SUPABASE_SERVICE_ROLE_KEY && url);

test.describe("komentáre trénera k tréningu", () => {
  test.skip(!hasEnv, "Chýbajú E2E_TRAINER_EMAIL / E2E_CLIENT_EMAIL alebo Supabase env.");

  test("tréner komentuje, klient vidí + zvonček, úprava, zmazanie", async ({ page, baseURL }) => {
    test.setTimeout(240_000);
    const admin: SupabaseClient = createClient(url!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const probe = await admin.from("workout_log_comments").select("id", { head: true, count: "exact" });
    test.skip(!!probe.error, "Migrácia 0092_workout_log_comments.sql ešte nie je spustená — tabuľka workout_log_comments neexistuje.");

    const trainer = await apiSession(trainerEmail!);
    const client = await apiSession(clientEmail!);
    const { data: clientRow } = await client.api
      .from("clients")
      .select("id, trainer_id")
      .eq("user_id", client.userId)
      .order("created_at")
      .limit(1)
      .single();
    expect(clientRow?.trainer_id).toBe(trainer.userId);
    const clientId = clientRow!.id as string;

    const stamp = Date.now();
    const dayName = `E2E Komentár ${stamp}`;
    let planId = "";
    let logId = "";
    try {
      // --- dáta: publikovaný plán trénera + dokončený záznam klienta (service role)
      const { data: plan } = await admin
        .from("workout_plans")
        .insert({ client_id: clientId, trainer_id: trainer.userId, name: `E2E plán ${stamp}`, published: true })
        .select("id")
        .single();
      planId = plan!.id as string;
      const exA = { entry_id: randomUUID(), exercise_id: null, exercise_name: "E2E Drep", sets: 2, reps: "8", load_kg: 60, tempo: null, rest_seconds: 90 };
      const exB = { entry_id: randomUUID(), exercise_id: null, exercise_name: "E2E Tlak", sets: 2, reps: "10", load_kg: 40, tempo: null, rest_seconds: 90 };
      const { data: day } = await admin
        .from("workout_days")
        .insert({ plan_id: planId, day_number: 1, name: dayName, exercises: [exA, exB] })
        .select("id")
        .single();
      const dayId = day!.id as string;
      const entries = [exA, exB].map((e) => ({ entryId: e.entry_id, name: e.exercise_name, sets: [{ reps: Number(e.reps), weight: e.load_kg }, { reps: Number(e.reps), weight: e.load_kg }] }));
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Bratislava" }).format(new Date());
      const { data: log, error: logErr } = await admin
        .from("workout_logs")
        .insert({ client_id: clientId, workout_day_id: dayId, performed_on: today, status: "completed", entries, rpe: 7, note: "E2E poznámka klienta" })
        .select("id, entries, note")
        .single();
      expect(logErr).toBeNull();
      logId = log!.id as string;

      // --- tréner: komentár k celému tréningu
      await sessionLogin(page, trainerEmail!, baseURL!);
      await page.goto(`/dashboard/klienti/${clientId}`);
      await page.getByRole("button", { name: new RegExp(dayName) }).first().click();
      const dialog = page.getByTestId("done-day-dialog");
      await expect(dialog.getByTestId("workout-comment-add")).toBeVisible();
      await dialog.getByTestId("workout-comment-add").click();
      await dialog.getByTestId("comment-input").fill("Skvelý tréning,\ndrž tempo.");
      await expect(dialog.getByText("26/1000")).toBeVisible();
      await dialog.getByTestId("comment-save").click();
      const whole = dialog.getByTestId("workout-comment");
      await expect(whole.getByTestId("comment-body")).toHaveText("Skvelý tréning,\ndrž tempo.");

      // komentár ku cviku
      const drep = dialog.getByTestId("completed-exercise").filter({ hasText: "E2E Drep" });
      await drep.getByTestId("exercise-comment-add").click();
      await drep.getByTestId("comment-input").fill("Chrbát rovno.");
      await drep.getByTestId("comment-save").click();
      await expect(drep.getByTestId("comment-body")).toHaveText("Chrbát rovno.");
      // cvik bez komentára ponúka pridanie
      await expect(dialog.getByTestId("completed-exercise").filter({ hasText: "E2E Tlak" }).getByTestId("exercise-comment-add")).toBeVisible();

      // hodnoty klienta sa nezmenili
      const { data: after } = await admin.from("workout_logs").select("entries, note").eq("id", logId).single();
      expect(after?.entries).toEqual(log!.entries);
      expect(after?.note).toBe("E2E poznámka klienta");

      // po obnovení: komentáre ostali, deň má bublinu
      await page.reload();
      await expect(page.getByTestId("day-comment-marker").first()).toBeVisible();

      // --- klient: zvonček + zobrazenie
      await page.context().clearCookies();
      await sessionLogin(page, clientEmail!, baseURL!);
      await page.goto("/portal");
      const bell = page.getByRole("button", { name: /^Upozornenia/ }).first();
      await bell.click();
      const panel = page.getByRole("region", { name: "Upozornenia" }).first();
      const bellItem = panel.getByRole("link", { name: new RegExp(`Tréner okomentoval tvoj tréning ${dayName}`) });
      await expect(bellItem).toBeVisible({ timeout: 20_000 });
      await bellItem.click();
      await page.waitForURL(/\/portal\/trening\?plan=.*day=/);
      const cWhole = page.getByTestId("client-workout-comment");
      await expect(cWhole).toContainText("Skvelý tréning,");
      await expect(cWhole).toContainText("Komentár od");
      await expect(page.getByTestId("completed-exercise").filter({ hasText: "E2E Drep" }).getByTestId("client-exercise-comment")).toContainText("Chrbát rovno.");
      // klient nemá nástroje na úpravu komentára
      await expect(page.getByTestId("comment-edit")).toHaveCount(0);
      // otvorením sa komentáre označia ako videné → upozornenie zmizne
      await expect.poll(async () => {
        const { data } = await admin.from("workout_log_comments").select("seen_at").eq("workout_log_id", logId);
        return (data ?? []).length === 2 && (data ?? []).every((r) => r.seen_at);
      }, { timeout: 15_000 }).toBe(true);
      await page.goto("/portal");
      await page.getByRole("button", { name: /^Upozornenia/ }).first().click();
      await expect(page.getByRole("link", { name: new RegExp(`Tréner okomentoval tvoj tréning ${dayName}`) })).toHaveCount(0);
      // priamy zápis klienta do komentára RLS odmietne
      const bad = await client.api.from("workout_log_comments").update({ body: "hack" }).eq("workout_log_id", logId).select("id");
      expect(bad.data ?? []).toHaveLength(0);

      // --- tréner: úprava a zmazanie
      await page.context().clearCookies();
      await sessionLogin(page, trainerEmail!, baseURL!);
      await page.goto(`/dashboard/klienti/${clientId}`);
      await page.getByRole("button", { name: new RegExp(dayName) }).first().click();
      const d2 = page.getByTestId("done-day-dialog");
      await d2.getByTestId("workout-comment").getByTestId("comment-edit").click();
      await d2.getByTestId("comment-input").fill("Upravený komentár.");
      await d2.getByTestId("comment-save").click();
      await expect(d2.getByTestId("workout-comment").getByTestId("comment-body")).toHaveText("Upravený komentár.");
      await expect(d2.getByTestId("workout-comment")).toContainText("upravené");
      // text dlhší než limit sa neuloží
      await d2.getByTestId("completed-exercise").filter({ hasText: "E2E Tlak" }).getByTestId("exercise-comment-add").click();
      await d2.getByTestId("completed-exercise").filter({ hasText: "E2E Tlak" }).getByTestId("comment-input").fill("x".repeat(301));
      await expect(d2.getByTestId("completed-exercise").filter({ hasText: "E2E Tlak" }).getByTestId("comment-save")).toBeDisabled();
      await d2.getByTestId("completed-exercise").filter({ hasText: "E2E Tlak" }).getByRole("button", { name: "Zrušiť" }).click();

      await d2.getByTestId("workout-comment").getByTestId("comment-delete").click();
      await d2.getByTestId("comment-delete-confirm").click();
      await expect(d2.getByTestId("workout-comment-add")).toBeVisible();
      await d2.getByTestId("completed-exercise").filter({ hasText: "E2E Drep" }).getByTestId("comment-delete").click();
      await d2.getByTestId("comment-delete-confirm").click();
      await expect(d2.getByTestId("completed-exercise").filter({ hasText: "E2E Drep" }).getByTestId("exercise-comment-add")).toBeVisible();
      const { data: left } = await admin.from("workout_log_comments").select("id").eq("workout_log_id", logId);
      expect(left).toHaveLength(0);
    } finally {
      if (logId) {
        await admin.from("workout_log_comments").delete().eq("workout_log_id", logId);
        await admin.from("workout_logs").delete().eq("id", logId);
      }
      if (planId) await admin.from("workout_plans").delete().eq("id", planId);
    }
  });
});
