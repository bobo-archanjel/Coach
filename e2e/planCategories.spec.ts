import { test, expect } from "@playwright/test";
import {
  DAY_CATEGORIES,
  DAY_CATEGORY_MUSCLE_GROUPS,
  DAY_CATEGORY_LABEL_SK,
  MAX_PLAN_DAYS,
  candidatesForCategory,
  candidatesForCategories,
  defaultDaySplit,
  resizeDaySplit,
  parseDayCategories,
} from "../lib/ai/planCategories";

/**
 * Čisté funkcie kategórií tréningových dní (feature/ai-treningy-partie) —
 * tréner volí partiu ku každému dňu plánu. Mapovanie kategória → muscle_group,
 * filter kandidátov, predvolené rozdelenie podľa počtu dní a validácia formulára.
 */

test.describe("mapovanie kategória → muscle_group", () => {
  test("jednotlivé partie sedia presne s reťazcami z MUSCLE_SK (scripts/import-exercises.mjs)", () => {
    expect(DAY_CATEGORY_MUSCLE_GROUPS.chest).toEqual(["hrudník"]);
    expect(DAY_CATEGORY_MUSCLE_GROUPS.shoulders).toEqual(["ramená"]);
    expect(DAY_CATEGORY_MUSCLE_GROUPS.arms).toEqual(["biceps", "triceps", "predlaktia"]);
    expect(DAY_CATEGORY_MUSCLE_GROUPS.back).toEqual(["chrbát (širák)", "spodný chrbát", "stredný chrbát", "trapézy"]);
  });

  test("push = hrudník + ramená + triceps (nie biceps)", () => {
    expect(DAY_CATEGORY_MUSCLE_GROUPS.push).toEqual(expect.arrayContaining(["hrudník", "ramená", "triceps"]));
    expect(DAY_CATEGORY_MUSCLE_GROUPS.push).not.toContain("biceps");
  });

  test("pull = chrbát/trapézy + biceps (nie triceps)", () => {
    expect(DAY_CATEGORY_MUSCLE_GROUPS.pull).toEqual(
      expect.arrayContaining(["chrbát (širák)", "spodný chrbát", "stredný chrbát", "trapézy", "biceps"]),
    );
    expect(DAY_CATEGORY_MUSCLE_GROUPS.pull).not.toContain("triceps");
  });

  test("upper = zjednotenie chest + back + shoulders + arms", () => {
    for (const mg of [
      "hrudník",
      "chrbát (širák)",
      "spodný chrbát",
      "stredný chrbát",
      "trapézy",
      "ramená",
      "biceps",
      "triceps",
      "predlaktia",
    ]) {
      expect(DAY_CATEGORY_MUSCLE_GROUPS.upper).toContain(mg);
    }
    expect(DAY_CATEGORY_MUSCLE_GROUPS.upper).not.toContain("zadok");
  });

  test("legs a lower sú rovnaké a obsahujú zadok aj doplnkovo brucho (core)", () => {
    expect(DAY_CATEGORY_MUSCLE_GROUPS.legs).toEqual(DAY_CATEGORY_MUSCLE_GROUPS.lower);
    expect(DAY_CATEGORY_MUSCLE_GROUPS.legs).toEqual(
      expect.arrayContaining([
        "stehná (kvadriceps)",
        "zadné stehná",
        "zadok",
        "lýtka",
        "abduktory (vonkajšie stehná)",
        "adduktory (vnútorné stehná)",
        "brucho",
      ]),
    );
  });

  test("fullbody má zástupcu z každej hlavnej skupiny + core, core nie je vlastná kategória", () => {
    const fb = DAY_CATEGORY_MUSCLE_GROUPS.fullbody;
    expect(fb).toEqual(expect.arrayContaining(["hrudník", "chrbát (širák)", "ramená", "stehná (kvadriceps)", "zadok", "brucho"]));
    expect(DAY_CATEGORIES).not.toContain("core");
  });

  test("každá kategória má neprázdny zoznam partií a všetky reťazce sú unikátne v rámci kategórie", () => {
    for (const cat of DAY_CATEGORIES) {
      const groups = DAY_CATEGORY_MUSCLE_GROUPS[cat];
      expect(groups.length).toBeGreaterThan(0);
      expect(new Set(groups).size).toBe(groups.length);
    }
  });

  test("SK názvy kategórií existujú pre každú z 10 partií", () => {
    for (const cat of DAY_CATEGORIES) {
      expect(DAY_CATEGORY_LABEL_SK[cat]).toBeTruthy();
    }
  });
});

interface FakeCandidate {
  id: string;
  muscleGroup: string;
}

const FIXTURE_CANDIDATES: FakeCandidate[] = [
  { id: "c1", muscleGroup: "hrudník" },
  { id: "c2", muscleGroup: "hrudník" },
  { id: "b1", muscleGroup: "chrbát (širák)" },
  { id: "b2", muscleGroup: "trapézy" },
  { id: "s1", muscleGroup: "ramená" },
  { id: "bi1", muscleGroup: "biceps" },
  { id: "tr1", muscleGroup: "triceps" },
  { id: "q1", muscleGroup: "stehná (kvadriceps)" },
  { id: "g1", muscleGroup: "zadok" },
  { id: "g2", muscleGroup: "zadok" },
  { id: "ab1", muscleGroup: "brucho" },
  { id: "neck1", muscleGroup: "krk" },
];

test.describe("filter kandidátov podľa kategórie (candidatesForCategory)", () => {
  test("chest vráti len hrudník kandidátov", () => {
    const result = candidatesForCategory(FIXTURE_CANDIDATES, "chest");
    expect(result.map((c) => c.id).sort()).toEqual(["c1", "c2"]);
  });

  test("legs vráti nohy + zadok + core (brucho), nie hornú časť", () => {
    const result = candidatesForCategory(FIXTURE_CANDIDATES, "legs").map((c) => c.id).sort();
    expect(result).toEqual(["ab1", "g1", "g2", "q1"]);
  });

  test("push vráti hrudník + ramená + triceps, nie biceps ani chrbát", () => {
    const result = candidatesForCategory(FIXTURE_CANDIDATES, "push").map((c) => c.id).sort();
    expect(result).toEqual(["c1", "c2", "s1", "tr1"]);
  });

  test("pull vráti chrbát/trapézy + biceps, nie hrudník ani triceps", () => {
    const result = candidatesForCategory(FIXTURE_CANDIDATES, "pull").map((c) => c.id).sort();
    expect(result).toEqual(["b1", "b2", "bi1"]);
  });

  test("krk (neck) nepatrí do žiadnej kategórie dňa", () => {
    for (const cat of DAY_CATEGORIES) {
      expect(candidatesForCategory(FIXTURE_CANDIDATES, cat).some((c) => c.id === "neck1")).toBe(false);
    }
  });

  test("fullbody pokrýva zástupcov z chest/back/legs/shoulders + core, nie samostatne arms", () => {
    const ids = candidatesForCategory(FIXTURE_CANDIDATES, "fullbody").map((c) => c.id).sort();
    expect(ids).toEqual(["ab1", "b1", "b2", "c1", "c2", "g1", "g2", "q1", "s1"]);
  });
});

test.describe("defaultDaySplit — predvyplnené rozdelenie podľa počtu dní", () => {
  test("presné rozdelenia 1–7", () => {
    expect(defaultDaySplit(1)).toEqual(["fullbody"]);
    expect(defaultDaySplit(2)).toEqual(["upper", "lower"]);
    expect(defaultDaySplit(3)).toEqual(["push", "pull", "legs"]);
    expect(defaultDaySplit(4)).toEqual(["upper", "lower", "upper", "lower"]);
    expect(defaultDaySplit(5)).toEqual(["push", "pull", "legs", "upper", "lower"]);
    expect(defaultDaySplit(6)).toEqual(["push", "pull", "legs", "push", "pull", "legs"]);
    expect(defaultDaySplit(7)).toEqual(["push", "pull", "legs", "push", "pull", "legs", "arms"]);
  });

  test("dĺžka = počet dní, ohraničené na 1–7, vracia kópiu", () => {
    for (let n = 1; n <= MAX_PLAN_DAYS; n++) expect(defaultDaySplit(n)).toHaveLength(n);
    expect(defaultDaySplit(0)).toHaveLength(1);
    expect(defaultDaySplit(99)).toHaveLength(7);
    const a = defaultDaySplit(3);
    a[0] = "arms";
    expect(defaultDaySplit(3)[0]).toBe("push");
  });
});

test.describe("resizeDaySplit — zmena počtu dní", () => {
  test("zachová zvolené partie pre prvých min(starý, nový) dní, zvyšok z predvoleného splitu", () => {
    expect(resizeDaySplit(["arms", "pull", "legs"], 5)).toEqual(["arms", "pull", "legs", "upper", "lower"]);
    expect(resizeDaySplit(["arms", "chest", "legs", "back", "lower"], 2)).toEqual(["arms", "chest"]);
    expect(resizeDaySplit(["chest"], 1)).toEqual(["chest"]);
  });
  test("nezmenené predvolené rozdelenie → predvolené pre nový počet", () => {
    expect(resizeDaySplit(["push", "pull", "legs"], 2)).toEqual(["upper", "lower"]);
    expect(resizeDaySplit(["upper", "lower"], 4)).toEqual(["upper", "lower", "upper", "lower"]);
    expect(resizeDaySplit(["fullbody"], 3)).toEqual(["push", "pull", "legs"]);
  });
});

test.describe("parseDayCategories — validácia z formulára", () => {
  test("platné 1–7 položiek", () => {
    expect(parseDayCategories(["push"])).toEqual({ ok: true, value: ["push"] });
    expect(parseDayCategories(DAY_CATEGORIES.slice(0, 7)).ok).toBe(true);
  });
  test("prázdne, viac než 7 alebo nie pole → count", () => {
    expect(parseDayCategories([])).toEqual({ ok: false, reason: "count" });
    expect(parseDayCategories(Array(8).fill("push"))).toEqual({ ok: false, reason: "count" });
    expect(parseDayCategories("push")).toEqual({ ok: false, reason: "count" });
    expect(parseDayCategories(undefined)).toEqual({ ok: false, reason: "count" });
  });
  test("neznáma partia → category", () => {
    expect(parseDayCategories(["push", "neexistuje"])).toEqual({ ok: false, reason: "category" });
    expect(parseDayCategories([1])).toEqual({ ok: false, reason: "category" });
  });
});

test.describe("candidatesForCategories — zjednotenie partií", () => {
  test("push + pull = hrudník, ramená, triceps, chrbát, biceps; bez nôh", () => {
    const ids = candidatesForCategories(FIXTURE_CANDIDATES, ["push", "pull"]).map((c) => c.id);
    for (const id of ids) expect(["q1", "g1", "g2", "ab1"].includes(id)).toBe(false);
    expect(ids).toEqual(expect.arrayContaining(["c1", "b1", "bi1"]));
  });
  test("fullbody medzi dňami → celý pool", () => {
    expect(candidatesForCategories(FIXTURE_CANDIDATES, ["arms", "fullbody"])).toEqual(FIXTURE_CANDIDATES);
  });
});
