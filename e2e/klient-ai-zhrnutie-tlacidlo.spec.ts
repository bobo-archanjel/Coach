import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { sessionLogin, userIdByEmail } from "./helpers/sessionLogin";

/**
 * AI zhrnutie pokroku je tlačidlo vedľa záložiek detailu klienta (nie karta v Analytike),
 * viditeľné len na záložke Analytika.
 * Reálne AI volanie sa spustí najviac raz (desktop), zvyšok overuje len tlačidlo/rozloženie.
 */
try {
  process.loadEnvFile(".env.local");
} catch {
  /* bez .env.local sa test preskočí */
}
const env = {
  url: process.env.NEXT_PUBLIC_SUPABASE_URL,
  serviceRole: process.env.SUPABASE_SERVICE_ROLE_KEY,
  trainerEmail: process.env.E2E_TRAINER_EMAIL,
  clientEmail: process.env.E2E_CLIENT_EMAIL,
};
const hasEnv = Object.values(env).every(Boolean);

test.describe("detail klienta — AI zhrnutie pokroku pri záložkách", () => {
  test.skip(!hasEnv, "Chýbajú E2E_* údaje alebo Supabase env.");

  test("tlačidlo je pri záložkách len na Analytike, karta zmizla, klik otvorí okno", async ({ page, baseURL }, testInfo) => {
    test.setTimeout(120_000);
    const admin = createClient(env.url!, env.serviceRole!, { auth: { persistSession: false } });
    const trainerId = await userIdByEmail(env.trainerEmail!);
    const clientUserId = await userIdByEmail(env.clientEmail!);
    const { data: client } = await admin.from("clients").select("id").eq("user_id", clientUserId).eq("trainer_id", trainerId).limit(1).single();
    test.skip(!client, "QA klient nie je klientom QA trénera.");

    await sessionLogin(page, env.trainerEmail!, baseURL!);
    let aiCalls = 0;
    page.on("request", (r) => {
      if (r.method() === "POST" && r.headers()["next-action"]) aiCalls++;
    });

    await page.goto(`/dashboard/klienti/${client!.id}`);
    const btn = page.getByTestId("progress-summary-open");
    const tabs = page.getByRole("tablist");
    await expect(tabs).toBeVisible({ timeout: 20_000 });
    // na Tréningoch (a ostatných záložkách okrem Analytiky) tlačidlo nie je
    await expect(btn).toBeHidden();
    await page.getByRole("tab", { name: "Makro cieľ" }).click();
    await expect(btn).toBeHidden();

    await page.getByRole("tab", { name: "Analytika" }).click();
    await expect(btn).toBeVisible();
    await expect(btn).toHaveAccessibleName("AI zhrnutie pokroku");
    const tb = (await tabs.boundingBox())!;
    const bb = (await btn.boundingBox())!;
    expect(bb.x).toBeGreaterThanOrEqual(tb.x + tb.width - 1); // vpravo vedľa radu
    expect(Math.abs(bb.y - tb.y)).toBeLessThan(3);
    expect(Math.abs(bb.height - tb.height)).toBeLessThan(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(aiCalls).toBe(0); // žiadne AI volanie pri otvorení stránky
    await expect(page.getByRole("heading", { name: "AI zhrnutie progresu" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "AI zhrnutie pokroku" })).toHaveCount(0);

    // priamy odkaz na Analytiku (?sekcia=analytika) → tlačidlo hneď viditeľné
    await page.goto(`/dashboard/klienti/${client!.id}?sekcia=analytika`);
    await expect(btn).toBeVisible({ timeout: 20_000 });

    test.skip(testInfo.project.name !== "desktop", "reálne AI volanie len raz (desktop)");
    await btn.click();
    const dialog = page.getByRole("dialog", { name: "AI zhrnutie pokroku" });
    await expect(dialog).toBeVisible();
    await expect(btn).toBeDisabled(); // počas generovania nejde spustiť druhé volanie
    await expect(dialog.getByText("Generujem…")).toBeVisible();
    await page.screenshot({ path: "test-results/zhrnutie-dialog-generujem.png" });
    await expect(dialog.getByTestId("progress-summary-regenerate")).toBeVisible({ timeout: 90_000 });
    expect(aiCalls).toBe(1);

    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(btn).toBeFocused();
    await btn.click(); // znovuotvorenie ukáže posledný výsledok bez nového volania (ak bol úspešný)
    await expect(dialog).toBeVisible();
    expect(aiCalls).toBe(1); // znovuotvorenie nevolalo AI
    await dialog.getByRole("button", { name: "Zavrieť" }).click();
    await expect(dialog).toHaveCount(0);
  });
});
