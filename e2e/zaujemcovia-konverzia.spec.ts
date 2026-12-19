// i18n-ignore-file: e2e — texty z UI a vymyslené dáta
import { test, expect, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readFileSync, mkdirSync } from "node:fs";
import { TERMS_VERSION } from "../lib/legal/terms";
import {
  LEAD_CONSENT_VERSION,
  LEAD_DELETE_WARN_DAYS,
  LEAD_STATUSES,
  LEAD_SUBMIT_LIMITS,
  appendFollowup,
  canAddLeadAsClient,
  canInviteLead,
  canSetStatus,
  daysUntilLeadDeletion,
  decideLeadSubmit,
  followupSeparator,
  leadDeleteDate,
  leadMailLink,
  statusAfterFollowup,
  statusAfterInvite,
} from "../lib/publicPage/leads";
import { hashLeadToken, leadInviteExpiry, newLeadToken } from "../lib/publicPage/leadInvite";
import { isLeadToken } from "../lib/invite/pending";
import { renderInviteMail, renderLeadMail, mailBrandFrom } from "../lib/mail/templates";
import { sessionLogin } from "./helpers/sessionLogin";
import { seedPublicPage, type Seeded } from "./helpers/publicPageSeed";

/**
 * Záujemcovia → klienti (feature/zaujemcovia-konverzia, migrácia 0104). Čisté pravidlá bežia vždy; testy závislé od
 * migrácie 0104 (osobná pozvánka, claim_lead_invite, doplnenie správy, „Pridať ako klienta“) sa preskočia, kým nebehla
 * (detekcia stĺpca trainer_leads.invite_token_hash). Testy bez migrácie overujú aj fallback (appka funguje po starom).
 * Snímky: ZK_SHOTS=<priečinok>, ZK_W=<šírka>, ZK_DARK=1.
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
const SHOTS = process.env.ZK_SHOTS;
if (process.env.ZK_W) test.use({ viewport: { width: Number(process.env.ZK_W), height: 900 }, colorScheme: process.env.ZK_DARK ? "dark" : "light" });

// ------------------------------------------------------------------ čisté pravidlá

test.describe("pravidlá (bez DB)", () => {
  test("canSetStatus: „klient“ a „pozvaný“ sa ručne nenastavia, z „klient“ sa nič nemení", () => {
    expect([...LEAD_STATUSES]).toContain("client");
    expect(canSetStatus("new", "client")).toBe(false);
    expect(canSetStatus("contacted", "client")).toBe(false);
    expect(canSetStatus("closed", "client")).toBe(false);
    expect(canSetStatus("client", "closed")).toBe(false);
    expect(canSetStatus("client", "new")).toBe(false);
    expect(canSetStatus("new", "closed")).toBe(true);
    expect(canSetStatus("closed", "new")).toBe(true);
    expect(canSetStatus("new", "invited")).toBe(false);
    expect(statusAfterInvite("client")).toBe("client");
    expect(statusAfterInvite("closed")).toBe("closed");
    expect(statusAfterInvite("new")).toBe("invited");
    expect(canInviteLead("client")).toBe(false);
    expect(canInviteLead("closed")).toBe(true);
  });

  test("„Pridať ako klienta“ len pri new/contacted/invited bez client_id", () => {
    for (const s of ["new", "contacted", "invited"] as const) expect(canAddLeadAsClient(s, null)).toBe(true);
    expect(canAddLeadAsClient("closed", null)).toBe(false);
    expect(canAddLeadAsClient("client", null)).toBe(false);
    expect(canAddLeadAsClient("new", "00000000-0000-0000-0000-000000000000")).toBe(false);
  });

  test("decideLeadSubmit: mäkký limit umlčí e-mail, tvrdý strop odmieta, doplnenia s limitom", () => {
    const L = LEAD_SUBMIT_LIMITS;
    const zero = { ipHour: 0, ipDay: 0, trainerHour: 0, trainerDay: 0, emailInWindow: 0 };
    expect(L.perTrainerHourQuiet).toBe(10);
    expect(L.perTrainerDayQuiet).toBe(40);
    expect(L.perTrainerHour).toBeGreaterThan(L.perTrainerHourQuiet);
    expect(L.perTrainerDay).toBeGreaterThan(L.perTrainerDayQuiet);
    expect(decideLeadSubmit(zero)).toBe("ok");
    expect(decideLeadSubmit({ ...zero, trainerHour: L.perTrainerHourQuiet })).toBe("ok_quiet");
    expect(decideLeadSubmit({ ...zero, trainerDay: L.perTrainerDayQuiet })).toBe("ok_quiet");
    expect(decideLeadSubmit({ ...zero, trainerHour: L.perTrainerHour - 1 })).toBe("ok_quiet");
    expect(decideLeadSubmit({ ...zero, trainerHour: L.perTrainerHour })).toBe("trainer_hour");
    expect(decideLeadSubmit({ ...zero, trainerDay: L.perTrainerDay })).toBe("trainer_day");
    // IP limity ostávajú
    expect(decideLeadSubmit({ ...zero, ipHour: L.perIpHour })).toBe("ip_hour");
    expect(decideLeadSubmit({ ...zero, ipDay: L.perIpDay })).toBe("ip_day");
    // doplnenie: 1. pokus = pôvodný, ďalšie = doplnenia (max 3), potom duplicate
    expect(decideLeadSubmit({ ...zero, emailInWindow: 1 })).toBe("followup");
    expect(decideLeadSubmit({ ...zero, emailInWindow: 1 + L.maxFollowups - 1 })).toBe("followup");
    expect(decideLeadSubmit({ ...zero, emailInWindow: 1 + L.maxFollowups })).toBe("duplicate");
    expect(decideLeadSubmit({ ...zero, emailInWindow: 1, emailLeadExists: false })).toBe("duplicate");
    expect(decideLeadSubmit({ ...zero, emailInWindow: 1, trainerHour: L.perTrainerHourQuiet })).toBe("followup_quiet");
    // doplnenie sa započíta do IP limitov a tvrdého stropu
    expect(decideLeadSubmit({ ...zero, emailInWindow: 1, ipHour: L.perIpHour })).toBe("ip_hour");
    expect(decideLeadSubmit({ ...zero, emailInWindow: 1, trainerDay: L.perTrainerDay })).toBe("trainer_day");
  });

  test("formát doplnenia správy, limit 4000 a stav po doplnení", () => {
    const at = new Date("2026-12-19T13:05:00Z"); // 14:05 v Bratislave
    expect(followupSeparator(at)).toBe("— Doplnenie 19. 12. 14:05 —");
    expect(appendFollowup("Ahoj", "Ešte jedna vec", at)).toBe("Ahoj\n\n— Doplnenie 19. 12. 14:05 —\nEšte jedna vec");
    expect(appendFollowup("Ahoj", "   ", at)).toBe("Ahoj");
    expect(appendFollowup("", "Prvé", at)).toBe("— Doplnenie 19. 12. 14:05 —\nPrvé");
    const big = appendFollowup("x".repeat(3990), "y".repeat(1000), at);
    expect(Array.from(big).length).toBe(4000);
    expect(big.startsWith("x".repeat(3990))).toBe(true);
    expect(statusAfterFollowup("closed")).toBe("closed");
    expect(statusAfterFollowup("client")).toBe("client");
    expect(statusAfterFollowup("contacted")).toBe("new");
    expect(statusAfterFollowup("new")).toBe("new");
  });

  test("retencia: dátum zmazania (+12 mes.) a dni do zmazania", () => {
    const created = new Date("2026-01-15T10:00:00Z");
    expect(leadDeleteDate(created).toISOString()).toBe("2027-01-15T10:00:00.000Z");
    expect(daysUntilLeadDeletion(created, new Date("2026-12-19T10:00:00Z"))).toBe(27);
    expect(daysUntilLeadDeletion(created, new Date("2027-01-15T10:00:00Z"))).toBe(0);
    expect(daysUntilLeadDeletion(created, new Date("2027-02-01T10:00:00Z"))).toBeLessThan(0);
    expect(daysUntilLeadDeletion(created, new Date("2026-06-01T10:00:00Z"))).toBeGreaterThan(LEAD_DELETE_WARN_DAYS);
  });

  test("token: 43 znakov base64url, unikátny, hash je sha256 hex a nikdy nie čitateľný token; platnosť 30 dní", () => {
    const a = newLeadToken();
    const b = newLeadToken();
    expect(isLeadToken(a)).toBe(true);
    expect(a).not.toBe(b);
    expect(isLeadToken("krátky")).toBe(false);
    expect(isLeadToken(`${a}=`)).toBe(false);
    const h = hashLeadToken(a);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toContain(a);
    expect(hashLeadToken("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    const now = new Date("2026-12-19T00:00:00Z");
    expect(leadInviteExpiry(now).toISOString()).toBe("2027-01-18T00:00:00.000Z");
  });

  test("e-mail trénerovi: odkaz na konkrétneho záujemcu, fallback na zoznam; doplnenie má vlastný predmet", () => {
    const site = "https://myfitpilot.sk";
    const id = "11111111-2222-3333-4444-555555555555";
    expect(leadMailLink(site, id)).toBe(`${site}/dashboard/zaujemcovia/${id}`);
    expect(leadMailLink(site, null)).toBe(`${site}/dashboard/zaujemcovia`);
    expect(leadMailLink(site, "../../x")).toBe(`${site}/dashboard/zaujemcovia`);
    const lead = { name: "Jana", email: "j@example.com", phone: null, goal: "fitness", experience: "beginner", availability: "", message: "Doplnok" };
    for (const locale of ["sk", "cs"] as const) {
      const base = renderLeadMail({ locale, trainerName: "Maja", lead, link: leadMailLink(site, id) }, site);
      const fu = renderLeadMail({ locale, trainerName: "Maja", lead, link: leadMailLink(site, id), followup: true }, site);
      expect(base.html).toContain(`/dashboard/zaujemcovia/${id}`);
      expect(fu.subject).not.toBe(base.subject);
      expect(fu.subject).toContain("Jana");
    }
  });

  test("pozvánka záujemcu: osobný odkaz, text bez kódu FP, SK aj CS", () => {
    const brand = mailBrandFrom(null, "https://myfitpilot.sk");
    for (const locale of ["sk", "cs"] as const) {
      for (const branded of [false, true]) {
        const m = renderInviteMail({ locale, brand, trainerName: "Maja", recipientName: "Jana", link: "https://myfitpilot.sk/pozvanka/z/TOKEN", branded, unsubscribeUrl: "https://x/u", leadInvite: true });
        expect(m.html).toContain("/pozvanka/z/TOKEN");
        expect(m.text).not.toContain("FP-");
        expect(m.text).toContain(locale === "sk" ? "jedným klikom pripojíš k trénerovi" : "jedním kliknutím připojíš k trenérovi");
      }
    }
    // pozvánka z Nastavení sa nemení
    const old = renderInviteMail({ locale: "sk", brand, trainerName: "Maja", recipientName: null, link: "https://x/prihlasenie#register", branded: false, unsubscribeUrl: "https://x/u" });
    expect(old.text).toContain("FP-");
  });

  test("migrácia 0104: idempotentná, CHECK NOT VALID + VALIDATE, hash sha256, claim bez public/anon, limity", () => {
    const sql = readFileSync("supabase/migrations/0104_leads_konverzia.sql", "utf8");
    expect(sql).toContain("add column if not exists invite_token_hash");
    expect(sql).toContain("create unique index if not exists trainer_leads_invite_token_hash_uidx");
    expect(sql).toContain("where invite_token_hash is not null");
    expect(sql).toContain("references public.clients (id) on delete set null");
    expect(sql).toMatch(/'client', 'closed'\)\)\s*not valid/);
    expect(sql).toContain("validate constraint trainer_leads_status_chk");
    expect(sql).toContain("char_length(message) <= 4000");
    expect(sql).toContain("sha256(convert_to(p_token, 'UTF8'))");
    expect(sql).toContain("revoke execute on function public.claim_lead_invite(text) from public, anon");
    expect(sql).toContain("grant execute on function public.claim_lead_invite(text) to authenticated");
    expect(sql).toContain("invite_claim_attempts");
    expect(sql).toContain("pg_advisory_xact_lock(hashtext('billing_clients:'");
    expect(sql).toContain("'already_paired'");
    expect(sql).toContain("'ok_quiet'");
    expect(sql).toContain("'followup_quiet'");
    expect(sql).toContain("interval '7 days'");
    expect(sql).not.toMatch(/invite_token\s+text/); // čitateľný token sa neukladá
  });

  test("súhlas: verzia je LEAD_CONSENT_VERSION (nie TERMS_VERSION) a text má poznámku o zvýšení verzie", () => {
    expect(LEAD_CONSENT_VERSION).toMatch(/^lead-consent-\d{4}-\d{2}-\d{2}$/);
    expect(LEAD_CONSENT_VERSION).not.toBe(TERMS_VERSION);
    const src = readFileSync("app/t/[handle]/actions.ts", "utf8");
    expect(src).toContain("consent_version: LEAD_CONSENT_VERSION");
    expect(src).not.toContain("TERMS_VERSION");
    for (const l of ["sk", "cs"]) {
      const j = JSON.parse(readFileSync(`messages/${l}/publicPage.json`, "utf8"));
      expect(j.lead._consentNote).toContain("LEAD_CONSENT_VERSION");
    }
  });
});

// ------------------------------------------------------------------ reálna DB

test.describe("záujemcovia → klienti (reálna DB)", () => {
  test.skip(!url || !anon || !serviceRole, "chýbajú Supabase env premenné");
  test.describe.configure({ mode: "serial" });

  let admin: SupabaseClient;
  let migrated = false;
  const stamp = Date.now().toString(36);
  const trainerEmail = `e2e-qa-zk-t.${stamp}@fitpilot-testaccount.com`;
  const basicEmail = `e2e-qa-zk-b.${stamp}@fitpilot-testaccount.com`;
  const clientEmail = `e2e-qa-zk-c.${stamp}@fitpilot-testaccount.com`;
  const client2Email = `e2e-qa-zk-d.${stamp}@fitpilot-testaccount.com`;
  const userIds: string[] = [];
  let trainerId = "";
  let basicId = "";
  let seeded: Seeded | null = null;
  let leadId = "";
  const shot = async (page: Page, rawName: string) => {
    if (!SHOTS) return;
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/${rawName}${process.env.ZK_DARK ? "-dark" : ""}.png`, fullPage: false });
  };
  const mkUser = async (email: string, role: "trainer" | "client", name: string) => {
    const r = await admin.auth.admin.createUser({ email, password: "E2e#Zk2026!x", email_confirm: true, user_metadata: { full_name: name, role, terms_version: TERMS_VERSION } });
    if (r.error) throw new Error(r.error.message);
    userIds.push(r.data.user!.id);
    return r.data.user!.id;
  };
  const insertLead = async (tid: string, extra: Record<string, unknown> = {}) => {
    const ins = await admin
      .from("trainer_leads")
      .insert({ trainer_id: tid, goal: "weight_loss", experience: "beginner", consent_version: "e2e", availability: "", message: "Ahoj", name: "E2E Záujemca", email: `e2e.lead.${Math.random().toString(36).slice(2)}.${stamp}@example.com`, ...extra })
      .select("id")
      .single();
    expect(ins.error).toBeNull();
    return ins.data!.id as string;
  };

  test.beforeAll(async () => {
    admin = createClient(url!, serviceRole!, AUTH);
    migrated = !(await admin.from("trainer_leads").select("invite_token_hash, client_id").limit(1)).error;
    trainerId = await mkUser(trainerEmail, "trainer", "E2E ZK Tréner");
    basicId = await mkUser(basicEmail, "trainer", "E2E ZK Basic");
    await admin.from("trainer_subscriptions").upsert([
      { trainer_id: trainerId, tier: "business", status: "active", comped: true },
      { trainer_id: basicId, tier: "basic", status: "active", comped: true },
    ]);
    seeded = await seedPublicPage(admin, trainerId, { handle: `e2e-zk-${stamp}`, gallery: 0, withPhoto: false });
    await admin.from("trainer_public_profiles").update({ published: true }).eq("trainer_id", trainerId);
    leadId = await insertLead(trainerId, { name: "E2E Hlavný Záujemca" });
  });
  test.afterAll(async () => {
    if (!admin) return;
    for (const id of [trainerId, basicId]) {
      if (!id) continue;
      await admin.from("trainer_leads").delete().eq("trainer_id", id);
      await admin.from("trainer_lead_attempts").delete().eq("trainer_id", id);
      await admin.from("clients").delete().eq("trainer_id", id);
    }
    await seeded?.restore().catch(() => {});
    await admin.from("trainer_public_profiles").delete().eq("trainer_id", trainerId);
    for (const id of userIds) {
      await admin.from("clients").delete().eq("user_id", id);
      await admin.auth.admin.deleteUser(id).catch(() => {});
    }
  });

  test("(e) /dashboard/nastavenia?sekcia=zaujemcovia presmeruje; stránka záujemcov a vstup z Klientov fungujú", async ({ page, baseURL }) => {
    test.setTimeout(90_000);
    await sessionLogin(page, trainerEmail, baseURL!);
    await page.goto("/dashboard/nastavenia?sekcia=zaujemcovia&stav=new");
    await expect(page).toHaveURL(/\/dashboard\/zaujemcovia\?stav=new$/);
    await expect(page.getByTestId("leads-list")).toBeVisible();
    await expect(page.getByTestId("lead-row").filter({ hasText: "E2E Hlavný Záujemca" })).toBeVisible();
    await page.goto("/dashboard/nastavenia");
    await expect(page.getByRole("tab", { name: "Záujemcovia zo stránky" })).toHaveCount(0);

    await page.goto("/dashboard");
    const entry = page.getByTestId("leads-entry");
    await expect(entry).toBeVisible();
    await expect(entry).toContainText("Záujemcovia zo stránky");
    await expect(entry).toContainText("nový");
    const w = page.viewportSize()!.width;
    await shot(page, `klienti-vstup-${w}`);
    await entry.click();
    await expect(page).toHaveURL(/\/dashboard\/zaujemcovia$/);
    await expect(page.getByTestId("leads-filter-client")).toBeVisible();
    await shot(page, `zaujemcovia-${w}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
    // hlavná navigácia sa nerozširuje
    if (w >= 900) await expect(page.getByRole("navigation", { name: "Trénerský dashboard" }).getByRole("link", { name: "Záujemcovia zo stránky" })).toHaveCount(0);
    // filter stavu
    await page.getByTestId("leads-filter-closed").click();
    await expect(page).toHaveURL(/stav=closed/);
    await expect(page.getByTestId("lead-row")).toHaveCount(0);
  });

  test("(f) blížiace sa automatické zmazanie: štítok v zozname a dátum v detaile; súhlas ukazuje verziu", async ({ page, baseURL }) => {
    test.setTimeout(90_000);
    const old = new Date(Date.now() - 340 * 86_400_000).toISOString();
    const oldId = await insertLead(trainerId, { name: "E2E Starý Záujemca", created_at: old, consent_version: LEAD_CONSENT_VERSION });
    await sessionLogin(page, trainerEmail, baseURL!);
    await page.goto("/dashboard/zaujemcovia");
    const oldRow = page.getByTestId("lead-row").filter({ hasText: "E2E Starý Záujemca" });
    await expect(oldRow.getByTestId("lead-delete-soon")).toContainText(/Zmaže sa o \d+ dn/);
    await expect(page.getByTestId("lead-row").filter({ hasText: "E2E Hlavný Záujemca" }).getByTestId("lead-delete-soon")).toHaveCount(0);
    const w = page.viewportSize()!.width;
    await shot(page, `zaujemcovia-stitok-${w}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
    await oldRow.click();
    await expect(page.getByTestId("lead-delete-on")).toContainText("Automaticky sa zmaže");
    await expect(page.getByTestId("lead-consent")).toContainText(LEAD_CONSENT_VERSION);
    await shot(page, `zaujemca-detail-${w}`);
    await admin.from("trainer_leads").delete().eq("id", oldId);
  });

  test("detail: pred migráciou bez „Pridať ako klienta“ (fallback), po nej s ním; pozvánka vždy zobrazená", async ({ page, baseURL }) => {
    test.setTimeout(90_000);
    await sessionLogin(page, trainerEmail, baseURL!);
    await page.goto(`/dashboard/zaujemcovia/${leadId}`);
    await expect(page.getByTestId("lead-invite")).toBeVisible();
    if (migrated) await expect(page.getByTestId("lead-add-client")).toBeVisible();
    else await expect(page.getByTestId("lead-add-client")).toHaveCount(0);
    // „Klient“ sa ručne vybrať nedá
    await expect(page.getByTestId("lead-status").locator('option[value="client"]')).toBeDisabled();
    await expect(page.getByTestId("lead-status").locator('option[value="invited"]')).toBeDisabled();
  });

  test("(a)(b) formulár na stránke trénera: uloží záujemcu so súhlasom LEAD_CONSENT_VERSION; druhé odoslanie rovnakého e-mailu", async ({ page, baseURL }, info) => {
    test.setTimeout(120_000);
    test.skip(info.project.name !== "desktop" || !!process.env.ZK_NOSUBMIT, "ostré odoslanie len raz (limit na IP)");
    const mail = `e2e.zk.formular.${stamp}@example.com`;
    const fill = async (message: string) => {
      await page.goto(`http://e2e-zk-${stamp}.localhost:${new URL(baseURL!).port}/`);
      const root = page.getByTestId("public-trainer-page");
      await root.locator("#lead-name").scrollIntoViewIfNeeded();
      await root.locator("#lead-name").fill("E2E Návštevník Formulár");
      await root.locator("#lead-email").fill(mail);
      await root.locator("#lead-goal").selectOption("health");
      await root.locator("#lead-exp").selectOption("intermediate");
      await root.locator("textarea[name=message]").fill(message);
      await root.locator("input[name=consent]").check();
      await root.getByTestId("lead-submit").click();
      return root;
    };
    const root1 = await fill("Prvá správa");
    await expect(root1.getByTestId("lead-success")).toBeVisible({ timeout: 20_000 });
    const first = await admin.from("trainer_leads").select("id, consent_version, message").eq("trainer_id", trainerId).eq("email", mail);
    expect(first.data).toHaveLength(1);
    expect(first.data![0].consent_version).toBe(LEAD_CONSENT_VERSION);
    const formLeadId = first.data![0].id as string;

    const root2 = await fill("Druhá správa");
    if (migrated) {
      await expect(root2.getByTestId("lead-success")).toBeVisible({ timeout: 20_000 });
      const after = await admin.from("trainer_leads").select("message, status").eq("trainer_id", trainerId).eq("email", mail);
      expect(after.data).toHaveLength(1);
      expect(after.data![0].message).toMatch(/^Prvá správa\n\n— Doplnenie \d+\. \d+\. \d{2}:\d{2} —\nDruhá správa$/);
      // detail ukáže spojený text
      await sessionLogin(page, trainerEmail, baseURL!);
      await page.goto(`/dashboard/zaujemcovia/${formLeadId}`);
      await expect(page.getByTestId("lead-detail")).toContainText("— Doplnenie");
      await expect(page.getByTestId("lead-detail")).toContainText("Druhá správa");
    } else {
      // pred migráciou: staré správanie — „duplicate“ chyba, nič sa nepridá
      await expect(root2.getByTestId("lead-error")).toContainText("už trénerovi správa dnes prišla");
      const after = await admin.from("trainer_leads").select("message").eq("trainer_id", trainerId).eq("email", mail);
      expect(after.data).toHaveLength(1);
      expect(after.data![0].message).toBe("Prvá správa");
    }
  });

  test("(c) osobná pozvánka pre tarifu Basic: nový klient → „Pripojiť sa“ → spárovaný, lead = Klient, token už neplatí", async ({ page, baseURL }) => {
    test.skip(!migrated, "čaká na migráciu 0104");
    test.setTimeout(120_000);
    const clientId = await mkUser(clientEmail, "client", "E2E ZK Klient");
    const token = newLeadToken();
    const lid = await insertLead(basicId, { name: "E2E Basic Záujemca", email: clientEmail, invite_token_hash: hashLeadToken(token), invite_expires_at: leadInviteExpiry().toISOString(), status: "invited" });
    const w = page.viewportSize()!.width;

    // neprihlásený: registrácia / prihlásenie, neutrálny vzhľad
    await page.goto(`/pozvanka/z/${token}`);
    await expect(page.getByTestId("lead-invite")).toHaveAttribute("data-branded", "0");
    await expect(page.getByTestId("lead-invite-cta")).toBeVisible();
    await expect(page.locator("h1")).toContainText("E2E ZK Basic");
    await shot(page, `pozvanka-zaujemcu-${w}`);
    // neplatný odkaz = generická stránka
    await page.goto(`/pozvanka/z/${newLeadToken()}`);
    await expect(page.getByTestId("lead-invite-invalid")).toBeVisible();

    await sessionLogin(page, clientEmail, baseURL!);
    await page.goto(`/pozvanka/z/${token}`);
    await page.getByTestId("lead-invite-join").click();
    await expect(page.getByTestId("lead-invite-paired")).toBeVisible({ timeout: 20_000 });

    const lead = await admin.from("trainer_leads").select("status, client_id, converted_at, invite_token_hash").eq("id", lid).single();
    expect(lead.data!.status).toBe("client");
    expect(lead.data!.invite_token_hash).toBeNull();
    expect(lead.data!.converted_at).not.toBeNull();
    const rows = await admin.from("clients").select("id, trainer_id").eq("user_id", clientId);
    expect(rows.data).toHaveLength(1);
    expect(rows.data![0].trainer_id).toBe(basicId);
    expect(lead.data!.client_id).toBe(rows.data![0].id);
    // token už neplatí
    await page.goto(`/pozvanka/z/${token}`);
    await expect(page.getByTestId("lead-invite-invalid")).toBeVisible();

    // tréner: stav Klient, „Otvoriť klienta“, pozvánka sa už neposiela
    const tpage = await page.context().browser()!.newPage();
    await sessionLogin(tpage, basicEmail, baseURL!);
    await tpage.goto(`/dashboard/zaujemcovia/${lid}`);
    await expect(tpage.getByTestId("lead-is-client")).toBeVisible();
    await expect(tpage.getByTestId("lead-open-client")).toHaveAttribute("href", `/dashboard/klienti/${rows.data![0].id}`);
    await expect(tpage.getByTestId("lead-invite")).toHaveCount(0);
    await expect(tpage.getByTestId("lead-status")).toBeDisabled();
    await tpage.goto("/dashboard/zaujemcovia?stav=client");
    await expect(tpage.getByTestId("lead-row")).toHaveCount(1);
    await tpage.close();
  });

  test("(d) „Pridať ako klienta“ → klient bez účtu; claim tokenom pripojí účet k TOMUTO riadku (bez duplicity)", async ({ page, baseURL }) => {
    test.skip(!migrated, "čaká na migráciu 0104");
    test.setTimeout(150_000);
    const lid = await insertLead(trainerId, { name: "E2E Konverzia Záujemca", email: client2Email, goal: "muscle_gain", phone: "+421900111222" });
    await sessionLogin(page, trainerEmail, baseURL!);
    await page.goto(`/dashboard/zaujemcovia/${lid}`);
    await shot(page, `zaujemca-pridat-klienta-${page.viewportSize()!.width}`);
    await page.getByTestId("lead-add-client").click();
    await expect(page.getByTestId("lead-open-client")).toBeVisible({ timeout: 20_000 });
    const lead = await admin.from("trainer_leads").select("client_id, status").eq("id", lid).single();
    expect(lead.data!.client_id).toBeTruthy();
    expect(lead.data!.status).not.toBe("client");
    const manual = await admin.from("clients").select("id, full_name, goal, user_id, trainer_id").eq("id", lead.data!.client_id).single();
    expect(manual.data!.user_id).toBeNull();
    expect(manual.data!.full_name).toBe("E2E Konverzia Záujemca");
    expect(manual.data!.goal).toMatch(/svalov/i);
    await expect(page.getByTestId("lead-add-client")).toHaveCount(0);

    // klient sa zaregistruje a použije osobnú pozvánku
    const clientId = await mkUser(client2Email, "client", "E2E ZK Klient 2");
    const token = newLeadToken();
    await admin.from("trainer_leads").update({ invite_token_hash: hashLeadToken(token), invite_expires_at: leadInviteExpiry().toISOString(), status: "invited" }).eq("id", lid);
    await sessionLogin(page, client2Email, baseURL!);
    await page.goto(`/pozvanka/z/${token}`);
    await page.getByTestId("lead-invite-join").click();
    await expect(page.getByTestId("lead-invite-paired")).toBeVisible({ timeout: 20_000 });

    const mine = await admin.from("clients").select("id, trainer_id").eq("user_id", clientId);
    expect(mine.data).toHaveLength(1); // žiadna duplicita
    expect(mine.data![0].id).toBe(manual.data!.id);
    expect(mine.data![0].trainer_id).toBe(trainerId);
    const total = await admin.from("clients").select("id").eq("trainer_id", trainerId);
    expect(total.data!.filter((c) => c.id === manual.data!.id)).toHaveLength(1);
    const after = await admin.from("trainer_leads").select("status, client_id").eq("id", lid).single();
    expect(after.data!.status).toBe("client");
    expect(after.data!.client_id).toBe(manual.data!.id);
    // trénerovi pribudne „nový klient“ (paired_at nastavený)
    const paired = await admin.from("clients").select("paired_at").eq("id", manual.data!.id).single();
    expect(paired.data!.paired_at).not.toBeNull();
  });
});
