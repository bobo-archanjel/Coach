import { test, expect } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { TERMS_VERSION } from "../lib/legal/terms";

/**
 * Poistky z migrácie 0103 (QA klientov), reálna DB: CHECK rozsahy body_metrics, klientov DELETE meraní,
 * tréner nemení meno klienta s účtom, klient bez trénera nepíše správy, trainer_notifications z
 * leave_trainer() a request_client_deletion(). Bez migrácie 0103 sa preskočí. Dočasní používatelia.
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
const PASSWORD = "E2e#KlientiQa2026!";

test.describe("klienti QA — DB poistky (0103)", () => {
  test.skip(!url || !anon || !serviceRole, "chýbajú Supabase env premenné");
  test.describe.configure({ mode: "serial" });

  let admin: SupabaseClient;
  let trainerApi: SupabaseClient;
  let clientApi: SupabaseClient;
  let migrated = false;
  const stamp = Date.now().toString().slice(-7);
  const trainerEmail = `e2e.klqa.trener.${stamp}@fitpilot-testaccount.com`;
  const clientEmail = `e2e.klqa.klient.${stamp}@fitpilot-testaccount.com`;
  let trainerId = "";
  let clientUserId = "";
  let clientRowId = "";

  test.beforeAll(async () => {
    admin = createClient(url!, serviceRole!, AUTH);
    const probe = await admin.from("trainer_notifications").select("id").limit(1);
    migrated = !probe.error;
    if (!migrated) return;

    const mk = (email: string, role: string, name: string) =>
      admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: { full_name: name, role, terms_version: TERMS_VERSION } });
    const [t, c] = await Promise.all([mk(trainerEmail, "trainer", "E2E KlQa Tréner"), mk(clientEmail, "client", "E2E KlQa Klient")]);
    if (t.error || c.error) throw new Error(`createUser: ${t.error?.message ?? c.error?.message}`);
    trainerId = t.data.user!.id;
    clientUserId = c.data.user!.id;
    await admin.from("trainer_subscriptions").upsert({ trainer_id: trainerId, tier: "business", status: "active", comped: true });

    trainerApi = createClient(url!, anon!, AUTH);
    clientApi = createClient(url!, anon!, AUTH);
    // heslo blokuje CAPTCHA → session cez magic link (service role) + verifyOtp, ako e2e/helpers/sessionLogin.ts
    for (const [api, email] of [[trainerApi, trainerEmail], [clientApi, clientEmail]] as const) {
      const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
      const v = await api.auth.verifyOtp({ token_hash: link.data.properties!.hashed_token, type: "magiclink" });
      if (v.error) throw new Error(`verifyOtp ${email}: ${v.error.message}`);
    }

    const { data: row } = await admin.from("clients").select("id, invite_code").eq("user_id", clientUserId).single();
    clientRowId = row!.id;
    const added = await trainerApi.rpc("add_client_by_code", { p_code: row!.invite_code });
    expect(added.error).toBeNull();
  });

  test.afterAll(async () => {
    if (!migrated) return;
    await admin.from("trainer_notifications").delete().eq("trainer_id", trainerId);
    if (clientRowId) await admin.from("clients").delete().eq("id", clientRowId);
    if (trainerId) await admin.auth.admin.deleteUser(trainerId).catch(() => {});
    if (clientUserId) await admin.auth.admin.deleteUser(clientUserId).catch(() => {});
  });

  test("body_metrics: CHECK rozsahy a klientov DELETE", async () => {
    test.skip(!migrated, "migrácia 0103 na tejto DB ešte nebežala");
    const row = (extra: Record<string, unknown>, day: string) => ({ client_id: clientRowId, trainer_id: trainerId, measured_on: day, ...extra });
    const bad = await clientApi.from("body_metrics").insert(row({ weight_kg: 5 }, "2026-01-02"));
    expect(bad.error?.code).toBe("23514");
    const future = await clientApi.from("body_metrics").insert(row({ weight_kg: 80 }, "2099-01-01"));
    expect(future.error?.code).toBe("23514");
    const good = await clientApi.from("body_metrics").insert(row({ weight_kg: 80 }, "2026-01-02"));
    expect(good.error).toBeNull();

    const del = await clientApi.from("body_metrics").delete().eq("client_id", clientRowId).eq("measured_on", "2026-01-02").select("id");
    expect(del.error).toBeNull();
    expect(del.data).toHaveLength(1);
  });

  test("clients: CHECK dĺžky a tréner nemení meno klienta s účtom", async () => {
    test.skip(!migrated, "migrácia 0103 na tejto DB ešte nebežala");
    const long = await trainerApi.from("clients").insert({ trainer_id: trainerId, full_name: "x".repeat(121) });
    expect(long.error?.code).toBe("23514");
    const blank = await trainerApi.from("clients").insert({ trainer_id: trainerId, full_name: "   " });
    expect(blank.error?.code).toBe("23514");

    const rename = await trainerApi.from("clients").update({ full_name: "" }).eq("id", clientRowId).select("id");
    expect(rename.error?.message ?? "").toContain("client_has_account");
    const rename2 = await trainerApi.from("clients").update({ full_name: "Prepísané" }).eq("id", clientRowId).select("id");
    expect(rename2.error).not.toBeNull();
    const { data } = await admin.from("clients").select("full_name").eq("id", clientRowId).single();
    expect(data!.full_name).toBe("E2E KlQa Klient");
  });

  test("leave_trainer a žiadosť o zmazanie zapíšu trainer_notifications; klient bez trénera nepíše", async () => {
    test.skip(!migrated, "migrácia 0103 na tejto DB ešte nebežala");
    const req = await clientApi.rpc("request_client_deletion", { p_client_id: clientRowId });
    expect(req.error).toBeNull();
    const n1 = await trainerApi.from("trainer_notifications").select("kind, client_name, client_id");
    expect(n1.data).toEqual([{ kind: "client_deletion_requested", client_name: "E2E KlQa Klient", client_id: clientRowId }]);
    // tréner nesmie zapisovať ani mazať
    const forged = await trainerApi.from("trainer_notifications").insert({ trainer_id: trainerId, kind: "client_left", client_name: "x" });
    expect(forged.error).not.toBeNull();

    await admin.from("clients").update({ deletion_requested_at: null, deletion_requested_by: null }).eq("id", clientRowId);
    const left = await clientApi.rpc("leave_trainer");
    expect(left.error).toBeNull();
    const n2 = await admin.from("trainer_notifications").select("kind").eq("trainer_id", trainerId).order("created_at");
    expect((n2.data ?? []).map((r) => r.kind)).toEqual(["client_deletion_requested", "client_left"]);

    // klient bez trénera: správa cez API je odmietnutá
    const msg = await clientApi.from("messages").insert({ client_id: clientRowId, sender: "client", sender_id: clientUserId, body: "ahoj" });
    expect(msg.error).not.toBeNull();
  });
});
