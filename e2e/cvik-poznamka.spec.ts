import { test, expect } from "@playwright/test";
import { randomUUID } from "crypto";
import { sessionLogin, apiSession } from "./helpers/sessionLogin";

/**
 * Poznámka k cviku (v dátach `tempo`): tréner ju pridá rýchlo cez „+ Poznámka“ v zozname
 * cvikov (viac riadkov, bez otvorenia celej úpravy, ostatné polia ostanú), klient ju počas
 * tréningu vidí ako „Tip od trénera“. Reálna DB: QA tréner + QA klient, dočasný plán sa zmaže.
 */

try {
  process.loadEnvFile(".env.local");
} catch {
  /* bez .env.local sa test preskočí */
}
const trainerEmail = process.env.E2E_TRAINER_EMAIL;
const clientEmail = process.env.E2E_CLIENT_EMAIL;
const hasEnv = !!(trainerEmail && clientEmail && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL);

const NOTE = "Pomaly dole, 3 sekundy.\nÚzky úchop, lakte pri tele.";

test.describe("poznámka k cviku", () => {
  test.skip(!hasEnv, "Chýbajú E2E_TRAINER_EMAIL / E2E_CLIENT_EMAIL alebo Supabase env.");

  test("tréner: + Poznámka (viac riadkov) → v zozname; klient: Tip od trénera", async ({ page, baseURL }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "zápis do DB len raz (desktop)");
    test.setTimeout(120_000);
    const trainer = await apiSession(trainerEmail!);
    const client = await apiSession(clientEmail!);
    const { data: clientRow } = await client.api
      .from("clients")
      .select("id, trainer_id, active_plan_id, active_day_id")
      .eq("user_id", client.userId)
      .order("created_at")
      .limit(1)
      .single();
    expect(clientRow?.trainer_id).toBe(trainer.userId);
    const restore = { planId: clientRow!.active_plan_id, dayId: clientRow!.active_day_id };
    let planId = "";
    try {
      const stamp = Date.now();
      const { data: plan } = await trainer.api
        .from("workout_plans")
        .insert({ client_id: clientRow!.id, trainer_id: trainer.userId, name: `E2E poznámka ${stamp}`, published: false })
        .select("id")
        .single();
      planId = plan!.id;
      const entry = { entry_id: randomUUID(), exercise_id: null, exercise_name: "E2E Zhyb", sets: 3, reps: "8", load_kg: 12.5, tempo: null, rest_seconds: 75 };
      const { data: day } = await trainer.api
        .from("workout_days")
        .insert({ plan_id: planId, day_number: 1, name: `E2E Deň ${stamp}`, exercises: [entry] })
        .select("id")
        .single();

      // --- tréner
      await sessionLogin(page, trainerEmail!, baseURL!);
      await page.goto(`/dashboard/treningy/${planId}`);
      const row = page.locator('[data-tour="plan-exercise"]').filter({ hasText: "E2E Zhyb" });
      await row.getByRole("button", { name: "+ Poznámka" }).click();
      const area = row.getByLabel("Poznámka", { exact: true });
      await area.fill(NOTE);
      await expect(row.getByText(`${NOTE.length} / 500`)).toBeVisible();
      await page.screenshot({ path: `${process.env.E2E_SHOTS ?? testInfo.outputDir}/trainer-editor-${testInfo.project.name}.png` });
      await row.getByRole("button", { name: "Uložiť", exact: true }).click();
      await expect(row.getByRole("button", { name: "Upraviť poznámku" })).toBeVisible({ timeout: 15_000 });
      await expect(row.getByText("Úzky úchop, lakte pri tele.")).toBeVisible();
      await page.screenshot({ path: `${process.env.E2E_SHOTS ?? testInfo.outputDir}/trainer-saved-${testInfo.project.name}.png` });

      for (const [w, h] of [[1440, 900], [390, 844]] as const) {
        await page.setViewportSize({ width: w, height: h });
        await page.screenshot({ path: `${process.env.E2E_SHOTS ?? testInfo.outputDir}/trainer-saved-${w}.png` });
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await row.getByRole("button", { name: "Upraviť poznámku" }).click();
      await page.screenshot({ path: `${process.env.E2E_SHOTS ?? testInfo.outputDir}/trainer-editor-390.png` });
      await row.getByRole("button", { name: "Zrušiť" }).click();

      // ostatné polia ostali, poznámka s riadkom
      const { data: saved } = await trainer.api.from("workout_days").select("exercises").eq("id", day!.id).single();
      const e = (saved!.exercises as Record<string, unknown>[])[0];
      expect(e).toMatchObject({ sets: 3, reps: "8", load_kg: 12.5, rest_seconds: 75, tempo: NOTE });

      // --- klient (plán sa až teraz zverejní)
      await trainer.api.from("workout_plans").update({ published: true }).eq("id", planId);
      await client.api.rpc("set_active_plan", { p_plan_id: planId, p_day_id: day!.id });
      const cp = await page.context().browser()!.newContext({ baseURL: baseURL!, viewport: { width: 390, height: 844 } });
      const cpage = await cp.newPage();
      await sessionLogin(cpage, clientEmail!, baseURL!);
      await cpage.goto("/portal");
      await cpage.getByRole("button", { name: "Začať tréning" }).click();
      const tip = cpage.getByTestId("trainer-tip");
      await expect(tip).toContainText("Tip od trénera");
      await expect(tip).toContainText("Úzky úchop, lakte pri tele.");
      await cpage.screenshot({ path: `${process.env.E2E_SHOTS ?? testInfo.outputDir}/client-tip-light.png` });
      await cpage.emulateMedia({ colorScheme: "dark" });
      await cpage.screenshot({ path: `${process.env.E2E_SHOTS ?? testInfo.outputDir}/client-tip-dark.png` });
      // dlhá poznámka: zbalená na 3 riadky, „Viac“ ju rozbalí
      const long = Array.from({ length: 6 }, (_, i) => `Riadok ${i + 1}: drž lopatky stiahnuté a kontrolu v spodnej polohe.`).join("\n");
      await trainer.api.from("workout_days").update({ exercises: [{ ...entry, tempo: long }] }).eq("id", day!.id);
      await cpage.reload();
      const tip2 = cpage.getByTestId("trainer-tip");
      await expect(tip2.getByRole("button", { name: "Viac" })).toBeVisible();
      await cpage.screenshot({ path: `${process.env.E2E_SHOTS ?? testInfo.outputDir}/client-tip-long-collapsed.png` });
      await tip2.getByRole("button", { name: "Viac" }).click();
      await expect(tip2.getByText("Riadok 6")).toBeVisible();
      await expect(tip2.getByRole("button", { name: "Menej" })).toBeVisible();
      await cp.close();
    } finally {
      if (planId) await trainer.api.from("workout_plans").delete().eq("id", planId);
      await client.api.rpc("set_active_plan", { p_plan_id: restore.planId, p_day_id: restore.dayId });
    }
  });
});
