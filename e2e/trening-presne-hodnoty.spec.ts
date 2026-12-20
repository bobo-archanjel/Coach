import { test, expect, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { findIncompleteSets, isSetIncomplete, isWeightedEquipment, removeEmptyIncomplete, setGap } from "../lib/workouts/incompleteSets";
import { sessionLogin } from "./helpers/sessionLogin";

/**
 * Pravidlo „neúplná séria“ — klient pri tréningu bez presných hodnôt musí doplniť opakovania / váhu,
 * alebo sériu odstrániť (lib/workouts/incompleteSets.ts). Unit časť + tok proti reálnej DB (QA klient).
 */
try {
  process.loadEnvFile(".env.local");
} catch {
  /* bez .env.local sa test s DB preskočí */
}
const env = {
  url: process.env.NEXT_PUBLIC_SUPABASE_URL,
  serviceRole: process.env.SUPABASE_SERVICE_ROLE_KEY,
  clientEmail: process.env.E2E_CLIENT_EMAIL,
};
const hasEnv = Object.values(env).every(Boolean);
const SHOTS = process.env.E2E_SHOTS_DIR;

test.describe("neúplná séria — pravidlo", () => {
  test("opakovania: rozsah/max ostanú prázdne → neúplná, číslo → úplná", () => {
    expect(isSetIncomplete({ reps: "", weight: "" }, false)).toBe(true);
    expect(isSetIncomplete({ reps: "8", weight: "" }, false)).toBe(false);
    expect(isSetIncomplete({ reps: "0", weight: "" }, false)).toBe(false);
  });
  test("váha: pri cviku s váhou chýba → neúplná; 0 a desatinná čiarka sú platné", () => {
    expect(setGap({ reps: "10", weight: "" }, true).missingWeight).toBe(true);
    expect(isSetIncomplete({ reps: "10", weight: "0" }, true)).toBe(false);
    expect(isSetIncomplete({ reps: "10", weight: "62,5" }, true)).toBe(false);
  });
  test("vlastný cvik / bez vybavenia: váha nepovinná; čas: prázdne sekundy → neúplná", () => {
    expect(findIncompleteSets([{ weighted: false }], { 0: [{ reps: "12", weight: "" }] })).toEqual([]);
    expect(findIncompleteSets([{}], { 0: [{ reps: "", weight: "20" }] })).toHaveLength(1);
    expect(findIncompleteSets([{}], { 0: [{ reps: "45", weight: "" }] })).toHaveLength(0);
  });
  test("neplatný text sa nepočíta ako chýbajúci (rieši ho validácia)", () => {
    expect(setGap({ reps: "abc", weight: "" }, true).missingReps).toBe(false);
  });
  test("vybavenie s váhou", () => {
    for (const e of ["dumbbell", "barbell", "machine", "cable", "kettlebells", "e-z curl bar", "medicine ball"]) expect(isWeightedEquipment(e)).toBe(true);
    for (const e of ["body only", "bands", "exercise ball", "foam roll", "other", null, undefined]) expect(isWeightedEquipment(e)).toBe(false);
  });
  test("hromadné odstránenie berie len úplne prázdne riadky", () => {
    const rows = { 0: [{ reps: "", weight: "" }, { reps: "5", weight: "" }], 1: [{ reps: "", weight: "" }] };
    const exs = [{ weighted: true }, { weighted: false }];
    const all = findIncompleteSets(exs, rows);
    expect(all).toHaveLength(3);
    expect(findIncompleteSets(exs, rows, { ignoreEmptyFor: new Set([1]) })).toHaveLength(2);
    const cleaned = removeEmptyIncomplete(rows, all);
    expect(cleaned[0]).toEqual([{ reps: "5", weight: "" }]);
    expect(cleaned[1]).toEqual([]);
  });
});

test.describe("neúplná séria — reálna DB (QA klient)", () => {
  test.skip(!hasEnv, "Chýbajú E2E_CLIENT_EMAIL alebo Supabase env (aj service role).");

  let admin: SupabaseClient;
  let planId = "";
  let clientId = "";
  let prevActive: { active_plan_id: string | null; active_day_id: string | null } = { active_plan_id: null, active_day_id: null };

  test.afterAll(async () => {
    if (!admin) return;
    if (clientId) await admin.from("clients").update(prevActive).eq("id", clientId);
    if (planId) {
      const { data: days } = await admin.from("workout_days").select("id").eq("plan_id", planId);
      const dayIds = (days ?? []).map((d) => d.id as string);
      if (dayIds.length) await admin.from("workout_logs").delete().in("workout_day_id", dayIds);
      await admin.from("workout_plans").delete().eq("id", planId);
    }
  });

  const variants = async (page: Page, name: string, sizes: [number, number][]) => {
    if (!SHOTS) return;
    for (const [w, h] of sizes) {
      await page.setViewportSize({ width: w, height: h });
      for (const theme of ["light", "dark"]) {
        await page.evaluate((t) => document.querySelector("[data-v6-root]")?.setAttribute("data-theme", t), theme);
        await page.evaluate(() => document.querySelector("[data-testid=incomplete-notice]")?.scrollIntoView({ block: "start" }));
        await page.screenshot({ path: `${SHOTS}/${name}-${w}-${theme}.png` });
      }
    }
    await page.evaluate(() => document.querySelector("[data-v6-root]")?.setAttribute("data-theme", "light"));
    await page.setViewportSize({ width: 390, height: 844 });
  };
  const shot = async (page: Page, name: string) => {
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
  };

  test("oznam po Začať, blokované ukončenie, odstránenie prázdnych, doplnenie, uloženie, úprava, server", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "zápis do DB len raz");
    test.setTimeout(180_000);
    admin = createClient(env.url!, env.serviceRole!, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: users } = await admin.auth.admin.listUsers({ perPage: 200 });
    const user = users.users.find((u) => u.email === env.clientEmail);
    const { data: me } = await admin.from("clients").select("id, active_plan_id, active_day_id").eq("user_id", user!.id).limit(1).single();
    clientId = me!.id as string;
    prevActive = { active_plan_id: me!.active_plan_id as string | null, active_day_id: me!.active_day_id as string | null };

    const { data: dumb } = await admin.from("exercises").select("id, name").eq("equipment", "dumbbell").limit(1).single();
    const { data: bar } = await admin.from("exercises").select("id, name").eq("equipment", "barbell").limit(1).single();
    const { data: plan } = await admin
      .from("workout_plans")
      .insert({ client_id: clientId, trainer_id: null, name: `E2E presné ${Date.now()}`, published: true })
      .select("id")
      .single();
    planId = plan!.id as string;
    const mk = (id: string, ex: string | null, name: string, sets: number, reps: string, load: number | null) => ({
      entry_id: id, exercise_id: ex, exercise_name: name, sets, reps, load_kg: load, tempo: null, rest_seconds: 60,
    });
    const { data: day } = await admin
      .from("workout_days")
      .insert({
        plan_id: planId,
        day_number: 1,
        name: "E2E Presné",
        exercises: [
          mk("e2e-a", dumb!.id as string, "E2E Činky", 3, "8-10", null),
          mk("e2e-b", bar!.id as string, "E2E Činka presne", 2, "10", 20),
          mk("e2e-c", null, "E2E Vlastná váha", 2, "12", null),
        ],
      })
      .select("id")
      .single();
    await admin.from("clients").update({ active_plan_id: planId, active_day_id: day!.id }).eq("id", clientId);

    await sessionLogin(page, env.clientEmail!, "http://localhost:3060");
    await page.goto("/portal");
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.getByRole("button", { name: "Začať tréning" }).click();

    // 1. oznam hneď po začatí: 3 série činky bez opakovaní aj váhy; ostatné cviky sú úplné
    const notice = page.getByTestId("incomplete-notice");
    await expect(notice).toContainText("Pri 3 sériách");
    await expect(notice).not.toHaveAttribute("data-attempted", "");
    await expect(page.locator("[data-incomplete]")).toHaveCount(3);
    await variants(page, "01-oznam-po-zacati", [[390, 844], [320, 640], [1440, 900]]);

    // 2. server: séria bez opakovaní (len váha) sa odmietne preloženou chybou
    await page.evaluate(() => {
      const form = document.querySelector<HTMLFormElement>('form[data-tour="workout-form"]')!;
      form.querySelector<HTMLInputElement>('input[name="entries"]')!.value = JSON.stringify([
        { entryId: "e2e-a", name: "E2E Činky", sets: [{ reps: null, weight: 20 }] },
      ]);
      form.requestSubmit();
    });
    await expect(page.getByTestId("finish-error")).toContainText("nemá zapísané opakovania");

    // 3. ukončenie je blokované: žiadne potvrdenie, hláška, zvýraznené polia
    await page.getByRole("button", { name: "Ukončiť tréning" }).click();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(notice).toHaveAttribute("data-attempted", "");
    await expect(notice).toContainText("Doplň opakovania alebo váhu pri 3 sériách");
    await expect(page.locator('input[data-missing="reps"]')).toHaveCount(3);
    await expect(page.locator('input[data-missing="weight"]')).toHaveCount(3);
    await expect(page.locator('input[data-missing="reps"]').first()).toBeFocused();
    await variants(page, "02-blokovane-ukoncenie", [[390, 844], [320, 640], [1440, 900]]);

    // 4. čiastočne vyplnená séria ostane, prázdne sa odstránia
    await page.getByLabel("E2E Činky, séria 1, opakovania").fill("9");
    await page.getByTestId("incomplete-remove-empty").click();
    await expect(page.getByLabel("E2E Činky, séria 2, opakovania")).toHaveCount(0);
    await expect(notice).toContainText("Doplň opakovania alebo váhu pri 1 sérii");
    await expect(notice).toContainText("Čiastočne vyplnené");
    await expect(page.getByTestId("incomplete-remove-empty")).toHaveCount(0);
    await page.getByRole("button", { name: "Ukončiť tréning" }).click();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);

    // 5. doplnenie váhy → oznam zmizne → potvrdenie
    await page.getByLabel("E2E Činky, séria 1, váha v kg").fill("22,5");
    await expect(notice).toHaveCount(0);
    await page.getByRole("button", { name: "Ukončiť tréning" }).click();
    await page.getByRole("button", { name: "Áno, ukončiť" }).click();
    await expect(page.getByRole("button", { name: /Upraviť hodnoty/ })).toBeVisible({ timeout: 20_000 });

    // záznam: cvik na činky s reps+váhou, presné hodnoty podľa plánu aj bez odškrtnutia (zámer ostáva)
    const { data: logs } = await admin.from("workout_logs").select("entries").eq("workout_day_id", day!.id);
    const entries = logs![0].entries as { name: string; sets: { reps: number | null; weight: number | null }[] }[];
    const by = (n: string) => entries.find((e) => e.name === n)!;
    expect(by("E2E Činky").sets).toEqual([{ reps: 9, weight: 22.5 }]);
    expect(by("E2E Činka presne").sets).toEqual([{ reps: 10, weight: 20 }, { reps: 10, weight: 20 }]);
    expect(by("E2E Vlastná váha").sets).toEqual([{ reps: 12, weight: null }, { reps: 12, weight: null }]);

    // „Tréning v číslach“ (modál po ukončení) zavrieť
    const summary = page.getByTestId("finish-summary");
    if (await summary.isVisible().catch(() => false)) await summary.getByRole("button").last().click();
    await expect(summary).toHaveCount(0);

    // 6. úprava hodnôt: vymazané opakovania → uloženie blokované
    await page.getByRole("button", { name: /Upraviť hodnoty/ }).click();
    await page.getByLabel("E2E Činky, séria 1, opakovania").fill("");
    await page.getByRole("button", { name: "Uložiť zmeny" }).click();
    await expect(page.getByTestId("incomplete-notice")).toContainText("Doplň opakovania alebo váhu pri 1 sérii");
    await expect(page.getByTestId("incomplete-notice")).toContainText("a potom ulož");
    await shot(page, "03-uprava-blokovana");
    const { data: after } = await admin.from("workout_logs").select("entries").eq("workout_day_id", day!.id);
    expect((after![0].entries as { name: string; sets: unknown[] }[]).find((e) => e.name === "E2E Činky")!.sets).toHaveLength(1);
  });
});
