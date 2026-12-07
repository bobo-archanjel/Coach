import { test, expect } from "@playwright/test";
import { foodLogStatusFrom, NO_FOOD_LOG_THRESHOLD_DAYS } from "../lib/dashboard/foodLogStatus";
import {
  applyDismissals,
  attentionTotal,
  buildAttentionItems,
  isValidDismissKey,
  noFoodLogDismissKey,
  ownMacrosDismissKey,
  type AttentionData,
} from "../lib/dashboard/attention";
import {
  applyPortalDismissals,
  buildPortalAttentionItems,
  isValidClientDismissKey,
  macroDismissKey,
  mealDismissKey,
  mealEditDismissKey,
  portalAttentionTotal,
  portalMealPlanHref,
  type PortalAttentionData,
} from "../lib/portal/attention";

/** Zvončeky: výživa (nezapisuje stravu, vlastné makrá klienta, upravený jedálniček, upravené makrá) — čistá logika. */

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-07T10:00:00Z");
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();

test("nezapisuje stravu: referencia je najnovší z posledného zápisu a pridelenia", () => {
  // bez jedálnička aj makier nie je čo zapisovať
  expect(foodLogStatusFrom({ lastLogOn: "2026-11-01", assignedAt: [] }, NOW)).toBeNull();
  // nikdy nezapisoval → od pridelenia
  const never = foodLogStatusFrom({ lastLogOn: null, assignedAt: [ago(9)] }, NOW)!;
  expect(never).toMatchObject({ days: 9, lastLogOn: null, since: "2026-11-28" });
  // zapisoval pred 6 dňmi, jedálniček starý → 6 dní
  expect(foodLogStatusFrom({ lastLogOn: "2026-12-01", assignedAt: [ago(40)] }, NOW)!.days).toBe(6);
  // nový jedálniček dnes dá lehotu od nuly, aj keď posledný zápis je starý
  expect(foodLogStatusFrom({ lastLogOn: "2026-11-01", assignedAt: [ago(0)] }, NOW)!.days).toBe(0);
  // zápis dnes
  expect(foodLogStatusFrom({ lastLogOn: "2026-12-07", assignedAt: [ago(30)] }, NOW)!.days).toBe(0);
  expect(NO_FOOD_LOG_THRESHOLD_DAYS).toBe(5);
});

const EMPTY: AttentionData = { unread: 0, late: [], digest: null };

test("trénerov zvonček: nezapisuje stravu, skloňovanie, odkaz, skrytie na 7 dní", () => {
  const mk = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ id: `c${i}`, name: `K${i}`, days: 5 + i, key: noFoodLogDismissKey(`c${i}`, "2026-12-01") }));
  const title = (n: number) => buildAttentionItems({ ...EMPTY, noFoodLog: mk(n) }).find((i) => i.id === "noFoodLog")!.title;
  expect(title(1)).toBe("1 klient nezapisuje stravu");
  expect(title(2)).toBe("2 klienti nezapisujú stravu");
  expect(title(5)).toBe("5 klientov nezapisuje stravu");
  const item = buildAttentionItems({ ...EMPTY, noFoodLog: mk(1) })[0];
  expect(item.links[0]).toMatchObject({ label: "K0", meta: "5 dní bez zápisu jedla", href: "/dashboard/klienti/c0?sekcia=jedalnicky" });
  expect(item.dismiss).toEqual({ keys: [mk(1)[0].key], days: 7 });
  expect(attentionTotal({ ...EMPTY, noFoodLog: mk(3) })).toBe(3);
  const hidden = applyDismissals({ ...EMPTY, noFoodLog: mk(2) }, new Set([mk(2)[0].key]));
  expect(hidden.noFoodLog).toHaveLength(1);
  // nový zápis posunie `since` → iný kľúč, skrytie ho nezatieni
  expect(noFoodLogDismissKey("c0", "2026-12-03")).not.toBe(mk(1)[0].key);
  expect(isValidDismissKey(mk(1)[0].key)).toBe(true);
});

test("trénerov zvonček: klient si nastavil vlastné makrá", () => {
  const key = ownMacrosDismissKey("c1", "2026-12-06T10:00:00Z");
  const items = buildAttentionItems({ ...EMPTY, ownMacros: [{ id: "c1", name: "Jana", caloriesTarget: 2400, key }] });
  expect(items[0].id).toBe("ownMacros");
  expect(items[0].title).toBe("1 klient si nastavil/-a vlastné makrá");
  expect(items[0].links[0]).toMatchObject({ label: "Jana", href: "/dashboard/klienti/c1?sekcia=jedalnicky" });
  expect(items[0].links[0].meta.replace(/\s/g, " ")).toBe("2 400 kcal");
  // nová úprava = nový kľúč
  expect(ownMacrosDismissKey("c1", "2026-12-07T10:00:00Z")).not.toBe(key);
  expect(isValidDismissKey(key)).toBe(true);
  const title = (n: number) =>
    buildAttentionItems({ ...EMPTY, ownMacros: Array.from({ length: n }, (_, i) => ({ id: `c${i}`, name: "x", caloriesTarget: 1, key: `cmacro:c${i}-1` })) })[0].title;
  expect(title(3)).toBe("3 klienti si nastavili vlastné makrá");
  expect(title(5)).toBe("5 klientov si nastavilo vlastné makrá");
});

const PEMPTY: PortalAttentionData = { unread: 0, newPlans: [], newMealPlans: [], appointments: [] };

test("klientov zvonček: nový jedálniček má odkaz na konkrétny plán", () => {
  const one = buildPortalAttentionItems({ ...PEMPTY, newMealPlans: [{ id: "m1", name: "Redukcia", key: mealDismissKey("m1") }] });
  expect(one[0].href).toBe("/portal/strava?plan=m1");
  const two = buildPortalAttentionItems({
    ...PEMPTY,
    newMealPlans: [
      { id: "m1", name: "A", key: mealDismissKey("m1") },
      { id: "m2", name: "B", key: mealDismissKey("m2") },
    ],
  });
  expect(two[0].links.map((l) => l.href)).toEqual(["/portal/strava?plan=m1", "/portal/strava?plan=m2"]);
  expect(portalMealPlanHref("a b")).toBe("/portal/strava?plan=a%20b");
});

test("klientov zvonček: upravený jedálniček a makrá, skrytie, nová úprava vyskočí znova", () => {
  const key = mealEditDismissKey("m1", "2026-12-06T10:00:00Z");
  const mkey = macroDismissKey("2026-12-06T10:00:00Z");
  const data: PortalAttentionData = { ...PEMPTY, editedMealPlans: [{ id: "m1", name: "Redukcia", key }], macro: { caloriesTarget: 2400, key: mkey } };
  const items = buildPortalAttentionItems(data);
  expect(items.map((i) => i.id)).toEqual(["mealEdits", "macro"]);
  expect(items[0].title).toBe("Tréner upravil jedálniček: Redukcia");
  expect(items[0].href).toBe("/portal/strava?plan=m1");
  expect(items[1].title.replace(/\s/g, " ")).toBe("Tréner ti upravil makro cieľ: 2 400 kcal");
  expect(items[1].href).toBe("/portal/strava");
  expect(portalAttentionTotal(data)).toBe(2);
  expect(portalAttentionTotal(applyPortalDismissals(data, new Set([key, mkey])))).toBe(0);
  // nová úprava = iný kľúč
  expect(mealEditDismissKey("m1", "2026-12-07T10:00:00Z")).not.toBe(key);
  expect(macroDismissKey("2026-12-07T10:00:00Z")).not.toBe(mkey);
  expect(isValidClientDismissKey(key)).toBe(true);
  expect(isValidClientDismissKey(mkey)).toBe(true);
  const many = buildPortalAttentionItems({ ...PEMPTY, editedMealPlans: [1, 2, 3].map((n) => ({ id: `m${n}`, name: `n${n}`, key: `mealup:m${n}-1` })) });
  expect(many[0].title).toBe("Tréner upravil 3 jedálničky");
});
