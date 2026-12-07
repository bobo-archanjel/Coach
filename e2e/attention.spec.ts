import { safetyDismissKey, threadBadges } from "../lib/dashboard/attention";
import { zonedDayKey, zonedTime } from "../lib/i18n/zonedTime";
import {
  aiCheckinDismissKey,
  apptDismissKey as portalApptKey,
  buildPortalAttentionItems,
  isValidClientDismissKey,
  planEditDismissKey,
  portalAttentionTotal,
} from "../lib/portal/attention";
import { test, expect } from "@playwright/test";
import {
  applyDismissals,
  attentionTotal,
  buildAttentionItems,
  digestDismissKey,
  isValidDismissKey,
  lateDismissKey,
  DISMISS_LATE_DAYS,
  ONBOARDING_DISMISS_KEY,
  apptDismissKey,
  type AttentionData,
} from "../lib/dashboard/attention";

/**
 * Zvonček upozornení trénera (feature/funkcionalita) — čistá logika bez DB/prehliadača.
 * Kľúčové: poradie naliehavosti, slovenské skloňovanie, orezanie zoznamu klientov,
 * prázdny stav a skrývanie upozornení (kľúče, filtrovanie, validácia).
 */

const EMPTY: AttentionData = { unread: 0, late: [], digest: null };

const late = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `c${i}`,
    name: `Klient ${i}`,
    days: 5 + i,
    key: lateDismissKey(`c${i}`, "2026-09-10"),
  }));

const digest = (count: number, from: "ok" | "watch" = "watch", to: "watch" | "risk" = "risk") => ({
  from,
  to,
  count,
  key: digestDismissKey("2026-09-14"),
});

test("nič nečaká = žiadne položky a odznak 0", () => {
  expect(buildAttentionItems(EMPTY)).toEqual([]);
  expect(attentionTotal(EMPTY)).toBe(0);
});

test("poradie: správy, potom meškanie, potom digest", () => {
  const items = buildAttentionItems({ unread: 2, late: late(1), digest: digest(3) });
  expect(items.map((i) => i.id)).toEqual(["messages", "late", "digest"]);
  expect(items[0].href).toBe("/dashboard/spravy");
  // nadpis meškajúcich nie je odkaz — klikateľní sú len konkrétni klienti pod ním
  expect(items[1].href).toBeNull();
  expect(items[2].href).toBe("/dashboard/analytika");
});

test("skloňovanie neprečítaných správ", () => {
  const title = (n: number) => buildAttentionItems({ ...EMPTY, unread: n })[0].title;
  expect(title(1)).toBe("1 neprečítaná správa od klientov");
  expect(title(3)).toBe("3 neprečítané správy od klientov");
  expect(title(5)).toBe("5 neprečítaných správ od klientov");
});

test("správy od jedného klienta: jeho meno v nadpise, odkaz do jeho vlákna", () => {
  const [item] = buildAttentionItems({ ...EMPTY, unread: 2, unreadByClient: [{ id: "c1", name: "Lucia K.", count: 2 }] });
  expect(item.title).toBe("2 neprečítané správy od Lucia K.");
  expect(item.href).toBe("/dashboard/spravy?client=c1");
  expect(item.links).toEqual([]);
});

test("správy od viacerých klientov: súčet v nadpise, mená s počtom pod ním (max 4 + „a ďalší“)", () => {
  const byClient = Array.from({ length: 6 }, (_, i) => ({ id: `c${i}`, name: `Klient ${i}`, count: 6 - i }));
  const [item] = buildAttentionItems({ ...EMPTY, unread: 21, unreadByClient: byClient });
  expect(item.title).toBe("21 neprečítaných správ");
  expect(item.href).toBe("/dashboard/spravy");
  expect(item.links.slice(0, 4)).toEqual([
    { label: "Klient 0", meta: "6 správ", href: "/dashboard/spravy?client=c0" },
    { label: "Klient 1", meta: "5 správ", href: "/dashboard/spravy?client=c1" },
    { label: "Klient 2", meta: "4 správy", href: "/dashboard/spravy?client=c2" },
    { label: "Klient 3", meta: "3 správy", href: "/dashboard/spravy?client=c3" },
  ]);
  expect(item.links[4]).toEqual({ label: "a ďalší 2", meta: "", href: "/dashboard/spravy" });
  expect(item.markRead).toBe(true);
});

test("termíny do 24 h: po správach, meno klienta, čas a názov, skrytie natrvalo", () => {
  const appts = [
    { id: "a1", clientName: "Lucia K.", title: "Konzultácia", startsAt: "2026-11-12T13:00:00Z", key: apptDismissKey("a1") },
    { id: "a2", clientName: "Peter M.", title: "Termín", startsAt: "2026-11-12T15:30:00Z", key: apptDismissKey("a2") },
  ];
  const items = buildAttentionItems({ ...EMPTY, unread: 1, late: late(1), appointments: appts });
  expect(items.map((i) => i.id)).toEqual(["messages", "appointments", "late"]);
  const appt = items[1];
  expect(appt.title).toBe("2 blížiace sa termíny");
  expect(appt.href).toBeNull();
  expect(appt.links.map((l) => [l.label, l.href, l.dismissKey])).toEqual([
    ["Lucia K.", "/dashboard/kalendar", "appt:a1"],
    ["Peter M.", "/dashboard/kalendar", "appt:a2"],
  ]);
  // čas v zóne Bratislava (13:00 UTC = 14:00 SEČ), názov len ak ho tréner zadal
  expect(appt.links[0].meta).toMatch(/14:00 · Konzultácia$/);
  expect(appt.links[1].meta).toMatch(/16:30$/);
  expect(appt.dismiss).toEqual({ keys: ["appt:a1", "appt:a2"], days: null });
  expect(buildAttentionItems({ ...EMPTY, appointments: appts.slice(0, 1) })[0].title).toBe("1 blížiaci sa termín");
  expect(attentionTotal({ ...EMPTY, unread: 1, appointments: appts })).toBe(3);
});

test("vlastná udalosť bez klienta: vo zvončeku jej názov, bez názvu „Vlastná udalosť“ (nie „Klient“)", () => {
  const items = buildAttentionItems({
    ...EMPTY,
    appointments: [
      { id: "o1", clientName: null, title: "Porada", startsAt: "2026-11-12T13:00:00Z", key: apptDismissKey("o1") },
      { id: "o2", clientName: null, title: "Termín", startsAt: "2026-11-12T15:30:00Z", key: apptDismissKey("o2") },
    ],
  });
  expect(items[0].links.map((l) => l.label)).toEqual(["Porada", "Vlastná udalosť"]);
  // názov je už v popise, v čase sa neopakuje
  expect(items[0].links[0].meta).toMatch(/14:00$/);
  expect(items[0].links[1].meta).toMatch(/16:30$/);
});

test("skloňovanie meškajúcich klientov (1 mešká / 2–4 meškajú / 5+ mešká)", () => {
  const title = (n: number) => buildAttentionItems({ ...EMPTY, late: late(n) })[0].title;
  expect(title(1)).toBe("1 klient mešká s tréningom");
  expect(title(3)).toBe("3 klienti meškajú s tréningom");
  expect(title(6)).toBe("6 klientov mešká s tréningom");
});

test("meškajúci klienti odkazujú na detail, dni sa skloňujú", () => {
  const key = lateDismissKey("abc", "2026-09-10");
  const [item] = buildAttentionItems({ ...EMPTY, late: [{ id: "abc", name: "Lucia K.", days: 9, key }] });
  expect(item.links).toEqual([
    { label: "Lucia K.", meta: "9 dní bez tréningu", href: "/dashboard/klienti/abc", dismissKey: key },
  ]);
  const days = (d: number) => buildAttentionItems({ ...EMPTY, late: [{ id: "x", name: "A", days: d, key: "k" }] })[0].links[0].meta;
  expect(days(1)).toBe("1 deň bez tréningu");
  expect(days(3)).toBe("3 dni bez tréningu");
});

test("zoznam klientov sa orezá na 4 a zvyšok je 'a ďalší N'", () => {
  const [item] = buildAttentionItems({ ...EMPTY, late: late(7) });
  expect(item.links).toHaveLength(5);
  expect(item.links.slice(0, 4).map((l) => l.label)).toEqual(["Klient 0", "Klient 1", "Klient 2", "Klient 3"]);
  expect(item.links[4]).toEqual({ label: "a ďalší 3", meta: "", href: "/dashboard" });
});

test("digest: text s názvami koší a skloňovaním", () => {
  const t = (count: number) => buildAttentionItems({ ...EMPTY, digest: digest(count) })[0].title;
  expect(t(1)).toBe("1 klient klesol zo „Sleduj“ do „Riziko“ tento týždeň");
  expect(t(3)).toBe("3 klienti klesli zo „Sleduj“ do „Riziko“ tento týždeň");
  expect(t(5)).toBe("5 klientov kleslo zo „Sleduj“ do „Riziko“ tento týždeň");
});

test("odznak = neprečítané + meškajúci + klienti so zhoršením", () => {
  expect(attentionTotal({ unread: 3, late: late(2), digest: digest(4, "ok", "watch") })).toBe(9);
  expect(attentionTotal(EMPTY)).toBe(0);
});

test.describe("skrývanie", () => {
  test("kľúče nesú identitu situácie", () => {
    expect(lateDismissKey("c1", "2026-09-10")).toBe("late:c1:2026-09-10");
    expect(digestDismissKey("2026-09-14")).toBe("digest:2026-09-14");
    // po novom tréningu sa `since` zmení = iný kľúč = skrytie sa na novú situáciu nevzťahuje
    expect(lateDismissKey("c1", "2026-09-10")).not.toBe(lateDismissKey("c1", "2026-09-18"));
  });

  test("skrytý klient zmizne zo zoznamu aj z odznaku, ostatní ostanú", () => {
    const data: AttentionData = { unread: 0, late: late(3), digest: null };
    const filtered = applyDismissals(data, new Set([data.late[1].key]));
    expect(filtered.late.map((c) => c.id)).toEqual(["c0", "c2"]);
    expect(attentionTotal(filtered)).toBe(2);
  });

  test("skrytý digest zmizne, digest z iného týždňa nie", () => {
    const data: AttentionData = { ...EMPTY, digest: digest(2) };
    expect(applyDismissals(data, new Set([digestDismissKey("2026-09-14")])).digest).toBeNull();
    expect(applyDismissals(data, new Set([digestDismissKey("2026-09-07")])).digest).not.toBeNull();
  });

  test("neprečítané správy sa neskrývajú (len 'označiť ako prečítané')", () => {
    const filtered = applyDismissals({ unread: 4, late: [], digest: null }, new Set(["late:x:2026-01-01"]));
    expect(filtered.unread).toBe(4);
    const [msg] = buildAttentionItems(filtered);
    expect(msg.markRead).toBe(true);
    expect(msg.dismiss).toBeNull();
  });

  test("položka meškania skrýva všetkých na 7 dní, digest kým sa nezmení týždeň", () => {
    const items = buildAttentionItems({ unread: 0, late: late(3), digest: digest(2) });
    const lateItem = items.find((i) => i.id === "late")!;
    expect(lateItem.dismiss).toEqual({ keys: late(3).map((c) => c.key), days: DISMISS_LATE_DAYS });
    expect(DISMISS_LATE_DAYS).toBe(7);
    const digestItem = items.find((i) => i.id === "digest")!;
    expect(digestItem.dismiss).toEqual({ keys: [digestDismissKey("2026-09-14")], days: null });
  });

  test("skrytie zahŕňa aj klientov za orezaným zoznamom (nie len tých 4 zobrazených)", () => {
    const [item] = buildAttentionItems({ ...EMPTY, late: late(7) });
    expect(item.dismiss?.keys).toHaveLength(7);
  });

  test("skrytý termín zmizne zo zvončeka aj z odznaku", () => {
    const appt = (id: string) => ({ id, clientName: "A", title: "Termín", startsAt: "2026-11-12T13:00:00Z", key: apptDismissKey(id) });
    const filtered = applyDismissals({ ...EMPTY, appointments: [appt("a1"), appt("a2")] }, new Set(["appt:a1"]));
    expect(filtered.appointments?.map((a) => a.id)).toEqual(["a2"]);
    expect(attentionTotal(filtered)).toBe(1);
    expect(isValidDismissKey(apptDismissKey("3f2b8c1e-0000-4000-8000-123456789abc"))).toBe(true);
    expect(isValidDismissKey("appt:")).toBe(false);
  });

  test("validácia kľúčov: len tvary, ktoré vyrába appka", () => {
    expect(isValidDismissKey(lateDismissKey("3f2b8c1e-0000-4000-8000-123456789abc", "2026-09-10"))).toBe(true);
    expect(isValidDismissKey(digestDismissKey("2026-09-14"))).toBe(true);
    expect(isValidDismissKey(ONBOARDING_DISMISS_KEY)).toBe(true);
    expect(isValidDismissKey("late:x:not-a-date")).toBe(false);
    expect(isValidDismissKey("digest:")).toBe(false);
    expect(isValidDismissKey("; drop table clients")).toBe(false);
    expect(isValidDismissKey("late:" + "a".repeat(200) + ":2026-09-10")).toBe(false);
    expect(isValidDismissKey(42)).toBe(false);
    expect(isValidDismissKey(null)).toBe(false);
  });
});

// ---------- feature/Fix: upozornenia AI na bolesť / krízu klienta ----------
test("upozornenie AI na krízu je vo zvončeku prvé, ráta sa do odznaku aj do „Správy“ a klik ho neskryje", () => {
  const data: AttentionData = {
    ...EMPTY,
    unread: 2,
    unreadByClient: [{ id: "c1", name: "Lucia K.", count: 2 }],
    safety: [
      { id: "m1", clientId: "c1", name: "Lucia K.", crisis: false, key: safetyDismissKey("m1") },
      { id: "m2", clientId: "c2", name: "Ján N.", crisis: true, key: safetyDismissKey("m2") },
    ],
  };
  const [first] = buildAttentionItems(data);
  expect(first.id).toBe("safety");
  expect(first.links.map((l) => [l.label, l.href, l.keepOnOpen])).toEqual([
    ["Ján N.", "/dashboard/spravy?client=c2", true],
    ["Lucia K.", "/dashboard/spravy?client=c1", true],
  ]);
  expect(attentionTotal(data)).toBe(4);
  expect(threadBadges(data)).toEqual({ total: 4, byClient: [{ id: "c1", count: 3 }, { id: "c2", count: 1 }] });
  // „Označiť ako prečítané“ správy vynuluje, upozornenia ostanú
  expect(threadBadges({ ...data, unread: 0 })).toEqual({ total: 2, byClient: [{ id: "c1", count: 1 }, { id: "c2", count: 1 }] });
  expect(applyDismissals(data, new Set(["alert:m2"])).safety?.map((s) => s.id)).toEqual(["m1"]);
  expect(isValidDismissKey(safetyDismissKey("3f2b8c1e-0000-4000-8000-123456789abc"))).toBe(true);
});

test("klient: presunutý termín má nový kľúč skrytia; upravený plán a správa AI Kouča sú vo zvončeku", () => {
  const id = "3f2b8c1e-0000-4000-8000-123456789abc";
  const before = portalApptKey(id, "2026-12-12T09:00:00Z");
  expect(before).not.toBe(portalApptKey(id, "2026-12-12T10:00:00Z"));
  expect(before).toBe(portalApptKey(id, "2026-12-12T09:00:00+00:00"));
  const data = {
    unread: 0, newPlans: [], newMealPlans: [], appointments: [],
    editedPlans: [{ id, name: "Sila", key: planEditDismissKey(id, "2026-12-07T09:00:00Z") }],
    aiCheckin: { key: aiCheckinDismissKey("2026-12-07T09:00:00Z") },
  };
  expect(buildPortalAttentionItems(data).map((i) => i.id)).toEqual(["aiCheckin", "planEdits"]);
  expect(portalAttentionTotal(data)).toBe(2);
  for (const key of [before, data.editedPlans[0].key, data.aiCheckin.key]) expect(isValidClientDismissKey(key)).toBe(true);
});

test("neprečítané správy klienta: systémové nie sú „od trénera“", () => {
  const title = (unread: number, unreadSystem?: number, locale: "sk" | "cs" = "sk") =>
    buildPortalAttentionItems({ unread, unreadSystem, newPlans: [], newMealPlans: [], appointments: [] }, locale)[0].title;
  expect(title(2)).toBe("2 neprečítané správy od trénera");
  expect(title(1, 1)).toBe("1 neprečítané oznámenie z FitPilotu");
  expect(title(5, 2)).toBe("5 neprečítaných správ");
  expect(title(2, 2, "cs")).toBe("2 nepřečtená oznámení z FitPilotu");
});

test("čas zo servera je v zóne appky, nie v UTC", () => {
  expect(zonedTime(new Date("2026-12-08T09:00:00Z"), "sk")).toBe("10:00");
  expect(zonedTime(new Date("2026-07-08T08:00:00Z"), "sk")).toBe("10:00");
  expect(zonedDayKey(new Date("2026-12-08T23:30:00Z"))).toBe("2026-12-09");
});
