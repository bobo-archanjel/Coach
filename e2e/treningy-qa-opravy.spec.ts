import { test, expect } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { TERMS_VERSION } from "../lib/legal/terms";
import { getLateStatusByClient } from "../lib/dashboard/lateStatus";
import { withFreshEntryIds } from "../lib/workouts/entryIds";

/**
 * QA opravy tréningov (feature/treningy-qa-opravy, migrácia 0100):
 *  - „mešká“ sa nepočíta z konceptov (funguje aj bez migrácie),
 *  - kopírované cviky dostanú nové entry_id, supersérie ostanú (čistá funkcia),
 *  - po migrácii 0100: set_active_plan odmietne koncept / kópiu úprav, deň s dokončeným tréningom sa
 *    nedá zmazať (zmazanie plánu prejde), leave_trainer prevedie plány klientovi a tréner stratí
 *    komentáre, po zmazaní účtu trénera komentár ostane klientovi.
 * Dočasný tréner aj klient (admin API), na konci sa zmažú. DB testy bez migrácie sa preskočia.
 */

try {
  process.loadEnvFile(".env.local");
} catch {
  /* bez .env.local sa DB testy preskočia */
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
const AUTH = { auth: { persistSession: false, autoRefreshToken: false } };
const PASSWORD = "E2e#QaTreningy2026!";

// Prihlásenie bez hesla (CAPTCHA blokuje signInWithPassword): magic link cez service role + verifyOtp
async function apiSession(admin: SupabaseClient, email: string): Promise<SupabaseClient> {
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error || !data.properties?.hashed_token) throw new Error(`generateLink: ${error?.message}`);
  const api = createClient(url!, anon!, AUTH);
  const v = await api.auth.verifyOtp({ token_hash: data.properties.hashed_token, type: "magiclink" });
  if (v.error) throw new Error(`verifyOtp: ${v.error.message}`);
  return api;
}

test("withFreshEntryIds: nové entry_id, supersérie a ostatné polia ostanú", () => {
  const src = [
    { entry_id: "a", exercise_name: "Drep", superset: "s1" },
    { entry_id: "b", exercise_name: "Výpad", superset: "s1" },
    { entry_id: "c", exercise_name: "Plank", superset: null },
  ];
  let n = 0;
  const out = withFreshEntryIds(src, () => `new-${++n}`) as typeof src;
  expect(out.map((e) => e.entry_id)).toEqual(["new-1", "new-2", "new-3"]);
  expect(out.map((e) => e.superset)).toEqual(["s1", "s1", null]);
  expect(out.map((e) => e.exercise_name)).toEqual(["Drep", "Výpad", "Plank"]);
  expect(src[0].entry_id).toBe("a"); // zdroj sa nemení
  expect(withFreshEntryIds(null)).toBeNull();
  // skutočné UUID, dve kópie sa nikdy nezhodujú
  const a = withFreshEntryIds(src) as typeof src;
  const b = withFreshEntryIds(src) as typeof src;
  expect(a[0].entry_id).not.toBe(b[0].entry_id);
});

test.describe("opravy tréningov (reálna DB)", () => {
  test.skip(!url || !anon || !serviceRole, "chýbajú Supabase env premenné");
  test.describe.configure({ mode: "serial" });

  let admin: SupabaseClient;
  let trainerApi: SupabaseClient;
  let clientApi: SupabaseClient;
  let migrated = false;
  const stamp = Date.now().toString().slice(-7);
  const trainerEmail = `e2e.qa.trener.${stamp}@fitpilot-testaccount.com`;
  const clientEmail = `e2e.qa.klient.${stamp}@fitpilot-testaccount.com`;
  let trainerId = "";
  let clientUserId = "";
  let clientId = "";
  const ids = { draft: "", published: "", copy: "", day: "", other: "", otherDay: "", log: "", comment: "" };

  test.beforeAll(async () => {
    admin = createClient(url!, serviceRole!, AUTH);
    const t = await admin.auth.admin.createUser({
      email: trainerEmail,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { full_name: "E2E QA Tréner", role: "trainer", terms_version: TERMS_VERSION },
    });
    const c = await admin.auth.admin.createUser({
      email: clientEmail,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { full_name: "E2E QA Klient", role: "client", terms_version: TERMS_VERSION },
    });
    if (t.error || c.error) throw new Error(`createUser: ${t.error?.message ?? c.error?.message}`);
    trainerId = t.data.user!.id;
    clientUserId = c.data.user!.id;
    trainerApi = await apiSession(admin, trainerEmail);
    clientApi = await apiSession(admin, clientEmail);

    const { data: row } = await admin.from("clients").select("id, invite_code").eq("user_id", clientUserId).single();
    clientId = row!.id;
    const added = await trainerApi.rpc("add_client_by_code", { p_code: row!.invite_code });
    expect(added.error).toBeNull();

    const plan = async (name: string, published: boolean, extra: Record<string, unknown> = {}) => {
      const r = await trainerApi
        .from("workout_plans")
        .insert({ client_id: clientId, trainer_id: trainerId, name, published, ...extra })
        .select("id")
        .single();
      expect(r.error).toBeNull();
      return r.data!.id as string;
    };
    ids.draft = await plan(`E2E QA koncept ${stamp}`, false);
  });

  test.afterAll(async () => {
    if (!admin || !clientId) return;
    // dokončené záznamy sa priamo mazať nedajú (zámok) — zmažú sa kaskádou zo zmazania riadku klienta
    await admin.from("workout_plans").delete().eq("client_id", clientId);
    await admin.from("clients").delete().eq("id", clientId);
    if (trainerId) await admin.auth.admin.deleteUser(trainerId).catch(() => {});
    if (clientUserId) await admin.auth.admin.deleteUser(clientUserId).catch(() => {});
  });

  test("klient len s konceptom nemešká; po zverejnení áno", async () => {
    const draftOnly = await getLateStatusByClient(trainerApi, [clientId]);
    expect(draftOnly.has(clientId)).toBe(false);

    const pub = await trainerApi
      .from("workout_plans")
      .insert({ client_id: clientId, trainer_id: trainerId, name: `E2E QA plán ${stamp}`, published: true })
      .select("id")
      .single();
    expect(pub.error).toBeNull();
    ids.published = pub.data!.id;
    const withPublished = await getLateStatusByClient(trainerApi, [clientId]);
    expect(withPublished.has(clientId)).toBe(true);

    // dni + dokončený tréning (service role), druhý plán na test zmazania celého plánu
    const day = await trainerApi.from("workout_days").insert({ plan_id: ids.published, day_number: 1, name: "Deň 1", exercises: [] }).select("id").single();
    expect(day.error).toBeNull();
    ids.day = day.data!.id;
    const other = await trainerApi
      .from("workout_plans")
      .insert({ client_id: clientId, trainer_id: trainerId, name: `E2E QA druhý ${stamp}`, published: true })
      .select("id")
      .single();
    ids.other = other.data!.id;
    const otherDay = await trainerApi.from("workout_days").insert({ plan_id: ids.other, day_number: 1, name: "Deň X", exercises: [] }).select("id").single();
    ids.otherDay = otherDay.data!.id;
    const log = await admin.from("workout_logs").insert({ client_id: clientId, workout_day_id: ids.day, status: "completed", entries: [] }).select("id").single();
    expect(log.error).toBeNull();
    ids.log = log.data!.id;
    await admin.from("workout_logs").insert({ client_id: clientId, workout_day_id: ids.otherDay, status: "completed", entries: [] });
  });

  test("set_active_plan: koncept a kópia úprav sa odmietnu (po 0100)", async () => {
    // sonda: pred migráciou RPC koncept prijme
    const probe = await clientApi.rpc("set_active_plan", { p_plan_id: ids.draft });
    migrated = !!probe.error && /plan_not_found/.test(probe.error.message);
    await admin.from("clients").update({ active_plan_id: null }).eq("id", clientId);
    test.skip(!migrated, "migrácia 0100 na tejto DB ešte nebežala");

    const copy = await trainerApi
      .from("workout_plans")
      .insert({ client_id: clientId, trainer_id: trainerId, name: "kópia", published: false, edit_of: ids.published })
      .select("id")
      .single();
    if (!copy.error) ids.copy = copy.data!.id;
    const bad = await clientApi.rpc("set_active_plan", { p_plan_id: ids.copy || ids.draft });
    expect(bad.error?.message).toMatch(/plan_not_found/);

    const good = await clientApi.rpc("set_active_plan", { p_plan_id: ids.published });
    expect(good.error).toBeNull();
  });

  test("zmazanie dňa s dokončeným tréningom sa odmietne, zmazanie plánu prejde (po 0100)", async () => {
    test.skip(!migrated, "migrácia 0100 na tejto DB ešte nebežala");
    const del = await trainerApi.from("workout_days").delete().eq("id", ids.day).select("id");
    expect(del.error?.message ?? "").toMatch(/day_has_completed_log/);
    const still = await admin.from("workout_days").select("id").eq("id", ids.day);
    expect(still.data).toHaveLength(1);

    const delPlan = await trainerApi.from("workout_plans").delete().eq("id", ids.other).select("id");
    expect(delPlan.error).toBeNull();
    expect(delPlan.data).toHaveLength(1);
    const logs = await admin.from("workout_logs").select("id, workout_day_id").eq("client_id", clientId);
    expect(logs.data).toHaveLength(2); // záznam ostal, len bez dňa
    expect(logs.data!.filter((l) => l.workout_day_id === null)).toHaveLength(1);
  });

  test("leave_trainer: plán sa stane klientov, koncept zmizne, tréner komentáre nevidí (po 0100)", async () => {
    test.skip(!migrated, "migrácia 0100 na tejto DB ešte nebežala");
    const cm = await trainerApi
      .from("workout_log_comments")
      .insert({ workout_log_id: ids.log, trainer_id: trainerId, client_id: clientId, body: `E2E komentár ${stamp}` })
      .select("id")
      .single();
    const hasComments = !cm.error;
    if (cm.data) ids.comment = cm.data.id;

    const left = await clientApi.rpc("leave_trainer");
    expect(left.error).toBeNull();

    const plans = await admin.from("workout_plans").select("id, trainer_id, published").eq("client_id", clientId);
    const byId = new Map((plans.data ?? []).map((p) => [p.id as string, p]));
    expect(byId.get(ids.published)?.trainer_id).toBeNull();
    expect(byId.has(ids.draft)).toBe(false);
    expect(byId.has(ids.copy)).toBe(false);

    if (hasComments) {
      const asTrainer = await trainerApi.from("workout_log_comments").select("id").eq("id", ids.comment);
      expect(asTrainer.data ?? []).toHaveLength(0);
      const asClient = await clientApi.from("workout_log_comments").select("id").eq("id", ids.comment);
      expect(asClient.data).toHaveLength(1);
    }
  });

  test("zmazanie účtu trénera: komentár ostane klientovi s trainer_id null (po 0100)", async () => {
    test.skip(!migrated || !ids.comment, "migrácia 0100 / 0092 na tejto DB ešte nebežala");
    // ostatné trénerove veci zmizli už pri odchode; purge zmaže účet trénera
    const purged = await admin.rpc("purge_trainer", { p_trainer: trainerId });
    expect(purged.error).toBeNull();
    trainerId = "";
    const row = await admin.from("workout_log_comments").select("id, trainer_id").eq("id", ids.comment).maybeSingle();
    expect(row.data?.id).toBe(ids.comment);
    expect(row.data?.trainer_id).toBeNull();
    const asClient = await clientApi.from("workout_log_comments").select("id").eq("id", ids.comment);
    expect(asClient.data).toHaveLength(1);
  });
});
