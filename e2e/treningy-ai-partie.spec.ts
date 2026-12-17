import { test, expect, type Page } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sessionLogin, apiSession } from "./helpers/sessionLogin";
import { DAY_CATEGORY_MUSCLE_GROUPS, type DayCategory } from "../lib/ai/planCategories";

/**
 * AI generátor plánu: partia ku každému dňu (feature/ai-treningy-partie).
 * Formulár (počet dní ↔ riadky, zachovanie ručne zvolenej partie, mobil bez pretečenia),
 * odoslanie cez DEV fixtúru (hlavička `x-e2e-ai-fixture`, žiadne AI volanie), neplatná
 * partia zo servera → chyba, a JEDNO reálne AI volanie (zapnuté len s E2E_AI_REAL=1).
 */

try {
  process.loadEnvFile(".env.local");
} catch {
  /* bez .env.local sa test preskočí */
}
const env = {
  url: process.env.NEXT_PUBLIC_SUPABASE_URL,
  anon: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  serviceRole: process.env.SUPABASE_SERVICE_ROLE_KEY,
  trainerEmail: process.env.E2E_TRAINER_EMAIL,
  clientEmail: process.env.E2E_CLIENT_EMAIL,
};
const hasEnv = Object.values(env).every(Boolean);

async function openForm(page: Page, clientName: string) {
  await sessionLogin(page, env.trainerEmail!, test.info().project.use.baseURL!);
  await page.goto("/dashboard/treningy");
  const form = page.getByRole("form", { name: "AI generátor plánu" });
  // jediný klient trénera sa predvolí sám (bez výberu)
  const pick = form.getByRole("button", { name: "Vyber klientov" });
  if (await pick.isVisible().catch(() => false)) {
    await pick.click();
    await form.getByRole("group", { name: "Klienti" }).getByRole("checkbox", { name: clientName }).click();
    await form.getByRole("button", { name: "Hotovo" }).click();
  }
  return form;
}

test.describe("AI generátor: partia ku každému dňu", () => {
  test.skip(!hasEnv, "Chýbajú E2E_* údaje QA účtov alebo Supabase env.");

  let trainer: { api: SupabaseClient; userId: string };
  let qaClient: { id: string; full_name: string };

  test.beforeAll(async () => {
    trainer = await apiSession(env.trainerEmail!);
    const client = await apiSession(env.clientEmail!);
    const { data: row } = await client.api.from("clients").select("id, full_name").eq("user_id", client.userId).order("created_at").limit(1).single();
    qaClient = { id: row!.id, full_name: row!.full_name };
  });

  test.afterAll(async () => {
    if (!trainer || !qaClient) return;
    await trainer.api.from("workout_plans").delete().eq("client_id", qaClient.id).like("name", "E2E AI · %");
  });

  test("počet dní mení riadky, zachová ručne zvolenú partiu, bez pretečenia", async ({ page }) => {
    test.setTimeout(90_000);
    const form = await openForm(page, qaClient.full_name);
    const cats = form.locator('select[name="day_category"]');
    const count = form.getByLabel("Počet tréningových dní v týždni");

    await expect(count).toHaveValue("3");
    await expect(cats).toHaveCount(3);
    await expect(cats.nth(0)).toHaveValue("push");
    await expect(cats.nth(2)).toHaveValue("legs");

    // nezmenené predvolené rozdelenie → predvolené pre nový počet
    await count.selectOption("2");
    await expect(cats.nth(0)).toHaveValue("upper");
    await expect(cats.nth(1)).toHaveValue("lower");
    await count.selectOption("3");
    await expect(cats.nth(1)).toHaveValue("pull");

    await cats.nth(1).selectOption("arms");
    await count.selectOption("5");
    await expect(cats).toHaveCount(5);
    await expect(cats.nth(1)).toHaveValue("arms"); // ručná voľba ostala
    await expect(cats.nth(3)).toHaveValue("upper"); // doplnené z predvoleného splitu
    await expect(cats.nth(4)).toHaveValue("lower");

    await count.selectOption("2");
    await expect(cats).toHaveCount(2);
    await expect(cats.nth(1)).toHaveValue("arms");

    await count.selectOption("1");
    await expect(cats).toHaveCount(1);
    await count.selectOption("7");
    await expect(cats).toHaveCount(7);
    await expect(cats.nth(6)).toHaveValue("arms");

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("odoslanie (fixtúra): koncept s N dňami, názvy dní podľa partií", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "Zápis do DB len raz (desktop).");
    test.setTimeout(90_000);
    await context.setExtraHTTPHeaders({ "x-e2e-ai-fixture": "ok" });
    const form = await openForm(page, qaClient.full_name);
    await form.locator('select[name="goal"]').selectOption("hypertrofia");
    await form.locator('select[name="experience"]').selectOption("stredne_pokrocily");
    await form.locator('select[name="equipment"]').selectOption("plna_posilnovna");
    await form.getByLabel("Počet tréningových dní v týždni").selectOption("4");
    await form.locator('select[name="day_category"]').nth(2).selectOption("chest");
    await form.getByRole("button", { name: "Vygenerovať plán", exact: true }).click();
    await page.waitForURL(/\/dashboard\/treningy\/[0-9a-f-]{36}$/, { timeout: 30_000 });
    const planId = page.url().split("/").pop()!;
    const { data: plan } = await trainer.api.from("workout_plans").select("name").eq("id", planId).single();
    expect(plan?.name).toBe("E2E AI · upper+lower+chest+lower");
    const { data: days } = await trainer.api.from("workout_days").select("name, day_number").eq("plan_id", planId).order("day_number");
    expect(days).toEqual([
      { name: "Deň 1 — Horná časť tela", day_number: 1 },
      { name: "Deň 2 — Dolná časť tela", day_number: 2 },
      { name: "Deň 3 — Hrudník", day_number: 3 },
      { name: "Deň 4 — Dolná časť tela", day_number: 4 },
    ]);
  });

  test("neplatná partia zo servera → chyba, plán sa nevytvorí", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "Zápis do DB len raz (desktop).");
    test.setTimeout(90_000);
    await context.setExtraHTTPHeaders({ "x-e2e-ai-fixture": "ok" });
    const form = await openForm(page, qaClient.full_name);
    await form.locator('select[name="goal"]').selectOption("sila");
    await form.locator('select[name="experience"]').selectOption("zaciatocnik");
    await form.locator('select[name="equipment"]').selectOption("len_telo");
    // podvrhnutá hodnota (v UI nedostupná) — server ju musí odmietnuť
    await form.locator('select[name="day_category"]').first().evaluate((el) => {
      const sel = el as HTMLSelectElement;
      const opt = document.createElement("option");
      opt.value = "neexistuje";
      sel.appendChild(opt);
      sel.value = "neexistuje";
    });
    const before = await trainer.api.from("workout_plans").select("id", { count: "exact", head: true }).eq("client_id", qaClient.id);
    await form.getByRole("button", { name: "Vygenerovať plán", exact: true }).click();
    await expect(form.getByText("Neplatná partia tréningového dňa.")).toBeVisible({ timeout: 20_000 });
    const after = await trainer.api.from("workout_plans").select("id", { count: "exact", head: true }).eq("client_id", qaClient.id);
    expect(after.count).toBe(before.count);
  });

  test("REÁLNE AI volanie: 3 dni push/pull/legs → cviky každého dňa patria do svojej partie", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "Jedno reálne volanie (desktop).");
    test.skip(!process.env.E2E_AI_REAL, "Reálne AI volanie len s E2E_AI_REAL=1 (stojí peniaze).");
    test.setTimeout(240_000);
    const form = await openForm(page, qaClient.full_name);
    await form.locator('select[name="goal"]').selectOption("hypertrofia");
    await form.locator('select[name="experience"]').selectOption("stredne_pokrocily");
    await form.locator('select[name="equipment"]').selectOption("plna_posilnovna");
    await expect(form.locator('select[name="day_category"]')).toHaveCount(3);
    await form.getByRole("button", { name: "Vygenerovať plán", exact: true }).click();

    let planId: string | null = null;
    try {
      await page.waitForURL(/\/dashboard\/treningy\/[0-9a-f-]{36}$/, { timeout: 200_000 }).catch(() => {});
      if (page.url().match(/\/dashboard\/treningy\/[0-9a-f-]{36}$/)) planId = page.url().split("/").pop()!;
      else {
        // varovania → koncept sa nepresmeruje, odkaz je vo formulári
        const link = form.getByRole("link", { name: "Otvoriť koncept →" });
        await expect(link, "AI nevytvorila koncept (chyba/limit?): " + (await form.locator("p").allTextContents()).join(" | ")).toBeVisible({ timeout: 5_000 });
        planId = (await link.getAttribute("href"))!.split("/").pop()!;
      }
      const { data: days } = await trainer.api.from("workout_days").select("name, day_number, exercises").eq("plan_id", planId).order("day_number");
      expect(days).toHaveLength(3);
      const expected: DayCategory[] = ["push", "pull", "legs"];
      const ids = (days ?? []).flatMap((d) => (d.exercises as { exercise_id: string }[]).map((e) => e.exercise_id));
      const { data: lib } = await trainer.api.from("exercises").select("id, muscle_group").in("id", ids);
      const mg = new Map((lib ?? []).map((r) => [r.id, (r.muscle_group as string).trim()]));
      (days ?? []).forEach((d, i) => {
        const exs = d.exercises as { exercise_id: string }[];
        expect(exs.length, `deň ${i + 1} má cviky`).toBeGreaterThan(0);
        for (const e of exs) expect(DAY_CATEGORY_MUSCLE_GROUPS[expected[i]], `deň ${i + 1}: ${mg.get(e.exercise_id)}`).toContain(mg.get(e.exercise_id));
      });
    } finally {
      if (planId) await trainer.api.from("workout_plans").delete().eq("id", planId);
    }
  });
});
