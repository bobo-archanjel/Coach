// i18n-ignore-file: e2e — reálna DB, QA tréner
import { test, expect } from "@playwright/test";
import { sessionLogin } from "./helpers/sessionLogin";
import { adminClient, trainerIdByEmail } from "./helpers/publicPageSeed";

/**
 * Nový záujemca sa vo zvončeku trénera ukáže hneď (Supabase Realtime, migrácia 0099) — bez obnovenia stránky
 * a bez návratu do okna. Záujemca vznikne ako z formulára (service role), po teste sa zmaže.
 */
try {
  process.loadEnvFile(".env.local");
} catch {
  /* bez .env.local sa test preskočí */
}
const trainerEmail = process.env.E2E_TRAINER_EMAIL;

test("nový záujemca sa vo zvončeku ukáže do pár sekúnd, zmena stavu ho hneď odoberie", async ({ page, baseURL }, info) => {
  test.skip(!trainerEmail || !process.env.SUPABASE_SERVICE_ROLE_KEY, "Chýba E2E_TRAINER_EMAIL alebo Supabase service role.");
  test.skip(info.project.name !== "desktop", "Zápis do DB len raz (desktop).");
  test.setTimeout(90_000);
  const admin = adminClient();
  const trainerId = await trainerIdByEmail(admin, trainerEmail!);
  let leadId: string | null = null;
  try {
    await sessionLogin(page, trainerEmail!, baseURL!);
    await page.goto("/dashboard");
    const bell = page.getByRole("button", { name: /^Upozornenia/ });
    await expect(bell).toBeVisible();
    // zvonček sa načítal a Realtime sa pripojil (nech nová udalosť nepríde skôr, než odber beží)
    await page.waitForTimeout(4000);
    // počet na zvončeku pred záujemcom (QA tréner môže mať aj iné upozornenia)
    const count = async () => Number(/(\d+)/.exec((await bell.getAttribute("aria-label")) ?? "")?.[1] ?? 0);
    const before = await count();
    const name = `QA Zvonček ${Date.now()}`;
    const { data, error } = await admin
      .from("trainer_leads")
      .insert({ trainer_id: trainerId, goal: "fitness", experience: "beginner", consent_version: "e2e", availability: "", message: "", name, email: `qa.zvoncek+${Date.now()}@example.com` })
      .select("id")
      .single();
    expect(error).toBeNull();
    leadId = data!.id as string;

    // bez reloadu, bez fokusu okna: zvonček sám (Realtime) — poll v appke je až o 5 min
    await expect.poll(count, { timeout: 15_000 }).toBe(before + 1);
    await bell.click();
    await expect(page.locator("#attention-panel")).toContainText("nový záujemca z verejnej stránky", { timeout: 5_000 });
    await bell.click();

    // stav „Kontaktovaný“ (napr. z iného zariadenia) → položka zmizne hneď
    await admin.from("trainer_leads").update({ status: "contacted", status_changed_at: new Date().toISOString() }).eq("id", leadId);
    await expect.poll(count, { timeout: 15_000 }).toBe(before);
  } finally {
    if (leadId) await admin.from("trainer_leads").delete().eq("id", leadId);
  }
});

test("nová správa od klienta sa vo zvončeku ukáže hneď aj popri kanáli záujemcov", async ({ page, baseURL }, info) => {
  test.skip(!trainerEmail || !process.env.SUPABASE_SERVICE_ROLE_KEY, "Chýba E2E_TRAINER_EMAIL alebo Supabase service role.");
  test.skip(info.project.name !== "desktop", "Zápis do DB len raz (desktop).");
  test.setTimeout(90_000);
  const admin = adminClient();
  const trainerId = await trainerIdByEmail(admin, trainerEmail!);
  const { data: client } = await admin.from("clients").select("id").eq("trainer_id", trainerId).not("user_id", "is", null).limit(1).maybeSingle();
  test.skip(!client, "QA tréner nemá klienta s účtom.");
  let messageId: string | null = null;
  try {
    await sessionLogin(page, trainerEmail!, baseURL!);
    await page.goto("/dashboard");
    const bell = page.getByRole("button", { name: /^Upozornenia/ });
    await expect(bell).toBeVisible();
    await page.waitForTimeout(4000);
    const count = async () => Number(/(\d+)/.exec((await bell.getAttribute("aria-label")) ?? "")?.[1] ?? 0);
    const before = await count();
    const { data, error } = await admin.from("messages").insert({ client_id: client!.id, sender: "client", body: `e2e zvonček ${Date.now()}` }).select("id").single();
    expect(error).toBeNull();
    messageId = data!.id as string;
    await expect.poll(count, { timeout: 15_000 }).toBeGreaterThan(before);
  } finally {
    if (messageId) await admin.from("messages").delete().eq("id", messageId);
  }
});
