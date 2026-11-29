import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { sessionLogin } from "./helpers/sessionLogin";

/**
 * Zápis merania klientom na karte Dnes. Regresia: po „Uložiť meranie“ sa stránka rozsypala
 * na „Niečo sa pokazilo“ — useLayoutEffect v BodyMetricForm závisel od identity poľa z
 * useOptimistic (nové pole pri každom renderi) a v slučke volal setState („Maximum update
 * depth exceeded“). Test uloží váhu, overí že formulár nespadol a že riadok je v histórii aj v DB.
 * Zapísaný riadok zmaže (a ak v ten deň už nejaký bol, nechá ho tak).
 */
const CLIENT_EMAIL = process.env.E2E_CLIENT_EMAIL ?? "qa.klient.agent@fitpilot-testaccount.com";
const DAY = "2026-11-20";

test("klient uloží meranie bez pádu stránky", async ({ page, baseURL }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "DB zápis stačí overiť raz");
  process.loadEnvFile(".env.local");
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: users } = await admin.auth.admin.listUsers({ perPage: 200 });
  const userId = users.users.find((u) => u.email === CLIENT_EMAIL)?.id;
  expect(userId).toBeTruthy();
  const { data: client } = await admin.from("clients").select("id").eq("user_id", userId!).order("created_at").limit(1).single();
  const clientId = client!.id;
  const { data: before } = await admin.from("body_metrics").select("id").eq("client_id", clientId).eq("measured_on", DAY);
  test.skip((before?.length ?? 0) > 0, "v ten deň už meranie existuje — nič neprepisujem");

  try {
    await sessionLogin(page, CLIENT_EMAIL, baseURL!);
    await page.goto("/portal");
    await page.getByRole("button", { name: "+ Zapísať meranie" }).click();
    await page.locator('input[name="measured_on"]').fill(DAY);
    await page.locator('input[name="weight_kg"]').fill("79.1");
    await page.getByRole("button", { name: "Uložiť meranie" }).click();

    // formulár sa zavrie, nič nespadlo
    await expect(page.getByRole("button", { name: "+ Zapísať meranie" })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Niečo sa pokazilo")).toHaveCount(0);
    await expect(page.getByTestId("metric-history")).toContainText("79,1 kg");

    await expect
      .poll(async () => (await admin.from("body_metrics").select("weight_kg").eq("client_id", clientId).eq("measured_on", DAY)).data?.[0]?.weight_kg)
      .toBe(79.1);
  } finally {
    await admin.from("body_metrics").delete().eq("client_id", clientId).eq("measured_on", DAY);
  }
});
