// i18n-ignore-file: e2e — reálna DB, dočasní používatelia
import { test, expect } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { TERMS_VERSION } from "../lib/legal/terms";
import { sessionLogin } from "./helpers/sessionLogin";
import {
  applyDismissals,
  attentionTotal,
  buildAttentionItems,
  clientLeftDismissKey,
  deletionRequestDismissKey,
  isValidDismissKey,
  newClientDismissKey,
  threadBadges,
  type AttentionData,
} from "../lib/dashboard/attention";

/**
 * Zvonček trénera — klientske upozornenia: nový klient, odpojený klient, žiadosť o zmazanie dát (0103).
 * Prvá časť = čistá logika; druhá = reálna DB s dočasným trénerom a klientmi (upratané v afterAll).
 * Položky z trainer_notifications sa bez migrácie 0103 preskočia (probe).
 */
try {
  process.loadEnvFile(".env.local");
} catch {
  /* bez .env.local sa DB časť preskočí */
}

const EMPTY: AttentionData = { unread: 0, late: [], digest: null };
const nc = (i: number) => ({ id: `c${i}`, name: `Klient ${i}`, pairedAt: "2026-12-05T10:00:00Z", key: newClientDismissKey(`c${i}`, "2026-12-05T10:00:00Z") });

test("nový klient: skloňovanie 1 / 2–4 / 5 a odkaz na detail", () => {
  const title = (n: number, locale: "sk" | "cs" = "sk") =>
    buildAttentionItems({ ...EMPTY, newClients: Array.from({ length: n }, (_, i) => nc(i)) }, locale)[0].title;
  expect(title(1)).toBe("1 nový klient");
  expect(title(2)).toBe("2 noví klienti");
  expect(title(5)).toBe("5 nových klientov");
  expect(title(5, "cs")).toBe("5 nových klientů");
  const item = buildAttentionItems({ ...EMPTY, newClients: [nc(1)] })[0];
  expect(item.links[0].href).toBe("/dashboard/klienti/c1");
  // otvorenie skrýva (bez keepOnOpen), skrytie je trvalé
  expect(item.links[0].keepOnOpen).toBeUndefined();
  expect(item.dismiss?.days).toBeNull();
  expect(item.links[0].meta).toContain("5. 12.");
});

test("odpojený klient a žiadosť o zmazanie: texty, dátum v Europe/Bratislava, kľúče", () => {
  const data: AttentionData = {
    ...EMPTY,
    left: [{ id: "n1", name: "Eva", at: "2026-12-01T10:00:00Z", key: clientLeftDismissKey("n1") }],
    // 31. 12. 23:30 UTC = 1. 1. v Bratislave
    deletionRequests: [{ id: "n2", clientId: "c9", name: "Ján", purgeAt: "2026-12-31T23:30:00Z", key: deletionRequestDismissKey("n2") }],
  };
  const items = buildAttentionItems(data);
  expect(items.map((i) => i.id)).toEqual(["deletionRequests", "left"]);
  expect(items[0].title).toBe("1 klient požiadal/-a o zmazanie dát");
  expect(items[0].links[0].meta).toContain("1. 1. 2027");
  expect(items[0].links[0].href).toBe("/dashboard/klienti/c9");
  expect(items[1].title).toBe("1 klient ukončil/-a spoluprácu");
  expect(items[1].links[0].href).toBe("/dashboard");
  expect(attentionTotal(data)).toBe(2);
  const hidden = applyDismissals(data, new Set(["left:n1", "delreq:n2"]));
  expect(buildAttentionItems(hidden)).toEqual([]);
  for (const k of ["left:n1", "delreq:n2", nc(1).key]) expect(isValidDismissKey(k)).toBe(true);
  expect(isValidDismissKey("left:")).toBe(false);
});

test("odznak Správy ráta neprečítané aj od klientov s ukončenou spoluprácou (zhoda so Správami a navigáciou)", () => {
  const b = threadBadges({ ...EMPTY, unread: 2, unreadByClient: [{ id: "ended", name: "Ukončený", count: 2 }] });
  expect(b.total).toBe(2);
  expect(b.byClient).toEqual([{ id: "ended", count: 2 }]);
});

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
const AUTH = { auth: { persistSession: false, autoRefreshToken: false } };
const PASSWORD = "E2e#Zvoncek2026!";

test.describe("zvonček — klienti (reálna DB)", () => {
  test.skip(!url || !anon || !serviceRole, "chýbajú Supabase env premenné");
  test.describe.configure({ mode: "serial" });

  let admin: SupabaseClient;
  let trainerApi: SupabaseClient;
  let tableThere = false;
  const stamp = Date.now().toString().slice(-7);
  const trainerEmail = `e2e.zvklient.trener.${stamp}@fitpilot-testaccount.com`;
  const userIds: string[] = [];
  let trainerId = "";
  const rows: Record<string, string> = {};
  const notifIds: string[] = [];

  const mkUser = async (label: string, role: "trainer" | "client", name: string) => {
    const r = await admin.auth.admin.createUser({
      email: `e2e.zvklient.${label}.${stamp}@fitpilot-testaccount.com`,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { full_name: name, role, terms_version: TERMS_VERSION },
    });
    if (r.error) throw new Error(r.error.message);
    userIds.push(r.data.user!.id);
    return r.data.user!.id;
  };

  test.beforeAll(async () => {
    admin = createClient(url!, serviceRole!, AUTH);
    const probe = await admin.from("trainer_notifications").select("id").limit(1);
    tableThere = !probe.error;

    trainerId = await mkUser("trener", "trainer", "E2E Zvonček Tréner");
    await admin.from("trainer_subscriptions").upsert({ trainer_id: trainerId, tier: "business", status: "active", comped: true });
    trainerApi = createClient(url!, anon!, AUTH);
    // heslo blokuje CAPTCHA — session cez magic link (e-mail sa neodošle)
    const link = await admin.auth.admin.generateLink({ type: "magiclink", email: trainerEmail });
    const ver = await trainerApi.auth.verifyOtp({ token_hash: link.data.properties!.hashed_token, type: "magiclink" });
    if (ver.error) throw new Error(ver.error.message);

    for (const [key, name] of [["novy", "E2E Nový Klient"], ["ukonceny", "E2E Ukončený Klient"], ["zmaz", "E2E Zmazanie Klient"]] as const) {
      const uid = await mkUser(key, "client", name);
      const { data: row } = await admin.from("clients").select("id, invite_code").eq("user_id", uid).single();
      rows[key] = row!.id;
      const added = await trainerApi.rpc("add_client_by_code", { p_code: row!.invite_code });
      expect(added.error).toBeNull();
    }
    // ukončená spolupráca + neprečítaná správa od klienta
    await admin.from("clients").update({ ended_at: new Date().toISOString() }).eq("id", rows.ukonceny);
    await admin.from("messages").insert({ client_id: rows.ukonceny, sender: "client", body: `E2E ukončený píše ${stamp}` });
    // starší klient (spárovaný pred 10 dňami) sa nesmie ukázať ako nový
    await admin.from("clients").update({ paired_at: new Date(Date.now() - 10 * 86_400_000).toISOString() }).eq("id", rows.zmaz);
  });

  test.afterAll(async () => {
    if (notifIds.length) await admin.from("trainer_notifications").delete().in("id", notifIds);
    await admin.from("clients").delete().in("id", Object.values(rows));
    for (const id of userIds) await admin.auth.admin.deleteUser(id).catch(() => {});
  });

  const openPanel = async (page: import("@playwright/test").Page) => {
    await page.goto("/dashboard");
    await page.getByRole("button", { name: /^Upozornenia/ }).click();
    return page.locator("#attention-panel");
  };

  test("nový klient (kód) sa ukáže, po otvorení detailu zmizne; ukončený má neprečítané vo zvončeku aj v odznaku", async ({ page, baseURL }, info) => {
    test.skip(info.project.name !== "desktop", "zápis do DB len raz (desktop)");
    await sessionLogin(page, trainerEmail, baseURL!);
    let panel = await openPanel(page);
    await expect(panel).toContainText("nový klient");
    await expect(panel.getByRole("link", { name: "E2E Nový Klient" })).toBeVisible();
    // starší (10 dní) sa neukáže
    await expect(panel.getByRole("link", { name: "E2E Zmazanie Klient" })).toHaveCount(0);
    // neprečítané od ukončeného klienta: bell aj odkaz do vlákna
    await expect(panel).toContainText("neprečítaná správa od E2E Ukončený Klient");

    await panel.getByRole("link", { name: "E2E Nový Klient" }).click();
    await page.waitForURL(new RegExp(`/dashboard/klienti/${rows.novy}`));
    // skrytie sa uloží po navigácii — po obnove zvonček položku už neukáže
    await page.waitForTimeout(1500);
    panel = await openPanel(page);
    await expect(panel.getByRole("link", { name: "E2E Nový Klient" })).toHaveCount(0);
    // Správy: ukončený klient má v zozname neprečítané (zhoda so zvončekom)
    await page.goto("/dashboard/spravy");
    await expect(page.getByText("E2E Ukončený Klient").first()).toBeVisible();
  });

  test("odpojený klient a žiadosť o zmazanie sa vykreslia (tabuľka trainer_notifications, 0103)", async ({ page, baseURL }, info) => {
    test.skip(!tableThere, "migrácia 0103 (trainer_notifications) na tejto DB ešte nebežala");
    test.skip(info.project.name !== "desktop", "zápis do DB len raz (desktop)");
    const ins = await admin
      .from("trainer_notifications")
      .insert([
        { trainer_id: trainerId, kind: "client_left", client_id: null, client_name: "E2E Odpojená Eva" },
        { trainer_id: trainerId, kind: "client_deletion_requested", client_id: rows.zmaz, client_name: "E2E Zmazanie Klient" },
      ])
      .select("id, kind");
    expect(ins.error).toBeNull();
    notifIds.push(...ins.data!.map((r) => r.id as string));
    await sessionLogin(page, trainerEmail, baseURL!);

    // kým klient zmazanie reálne nežiada (deletion_requested_at null), žiadosť sa neukáže
    let panel = await openPanel(page);
    await expect(panel).toContainText("klient ukončil/-a spoluprácu");
    await expect(panel).toContainText("E2E Odpojená Eva");
    await expect(panel).not.toContainText("o zmazanie dát");

    await admin.from("clients").update({ deletion_requested_at: new Date().toISOString() }).eq("id", rows.zmaz);
    panel = await openPanel(page);
    await expect(panel).toContainText("požiadal/-a o zmazanie dát");
    await expect(panel).toContainText("zmažú sa");

    // zrušenie zmazania žiadosť odstráni
    await admin.from("clients").update({ deletion_requested_at: null }).eq("id", rows.zmaz);
    panel = await openPanel(page);
    await expect(panel).not.toContainText("o zmazanie dát");

    // skrytie odpojeného klienta (×) je trvalé
    await panel.getByRole("button", { name: /Skryť E2E Odpojená Eva/ }).click();
    await expect(panel).not.toContainText("E2E Odpojená Eva");
    await page.waitForTimeout(1000);
    panel = await openPanel(page);
    await expect(panel).not.toContainText("E2E Odpojená Eva");
  });
});
