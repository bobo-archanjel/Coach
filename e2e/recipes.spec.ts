// i18n-ignore-file: testovacie vety (SK) pre recepty
import { test, expect } from "@playwright/test";
import {
  ingredientMacros,
  ingredientsForPlanned,
  isOwnRecipeImagePath,
  isValidPlanServings,
  joinSteps,
  parseIngredients,
  recipeImagePath,
  recipePer100g,
  recipePerServing,
  recipePlanFields,
  recipeTotals,
  scaleIngredients,
  splitSteps,
  validateRecipeInput,
  type RecipeIngredient,
} from "../lib/recipes";
import { createTranslator } from "next-intl";
import skRecipes from "../messages/sk/recipes.json";
import csRecipes from "../messages/cs/recipes.json";
import { scaleFoodMacros } from "../lib/meals";
import { PLANS, minTierFor } from "../lib/billing/plans";

/** Recepty (0094): makrá receptu, prepočet na položku jedálnička, validácia, cesty fotiek a tarifa. Čisté testy bez siete. */

const ing = (name: string, grams: number, kcal: number, p: number, c: number, f: number, extra: Partial<RecipeIngredient> = {}): RecipeIngredient => ({
  entry_id: name,
  food_id: `food-${name}`,
  food_name: name,
  grams,
  kcal_100g: kcal,
  protein_100g: p,
  carbs_100g: c,
  fat_100g: f,
  ...extra,
});

// 200 g kuracie (110 kcal/100 g), 300 g ryža varená (130), 20 g olivový olej (884) → 4 porcie
const RECIPE = [ing("kuracie", 200, 110, 23, 0, 1.5), ing("ryza", 300, 130, 2.7, 28, 0.3), ing("olej", 20, 884, 0, 0, 100)];

test.describe("makrá receptu", () => {
  test("súčet hmotnosti a makier celého receptu", () => {
    const t = recipeTotals(RECIPE);
    expect(t.grams).toBe(520);
    // 220 + 390 + 176.8 = 786.8
    expect(t.kcal).toBe(787);
    expect(t.proteinG).toBe(54.1); // 46 + 8.1
    expect(t.carbsG).toBe(84);
    expect(t.fatG).toBe(23.9); // 3 + 0.9 + 20
  });

  test("makrá na porciu = celok ÷ počet porcií", () => {
    const p = recipePerServing(RECIPE, 4);
    expect(p.grams).toBe(130);
    expect(p.kcal).toBe(197);
    expect(p.proteinG).toBe(13.5);
    expect(p.carbsG).toBe(21);
    expect(p.fatG).toBe(6);
  });

  test("nulový alebo záporný počet porcií sa berie ako 1", () => {
    expect(recipePerServing(RECIPE, 0).kcal).toBe(787);
  });

  test("prázdny recept má samé nuly (bez NaN)", () => {
    expect(recipeTotals([])).toEqual({ grams: 0, kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 });
    expect(recipePer100g([])).toEqual({ kcal_100g: 0, protein_100g: 0, carbs_100g: 0, fat_100g: 0 });
    expect(recipePlanFields([], 2, 1)).toBeNull();
  });

  test("makrá na 100 g celého receptu zodpovedajú súčtu", () => {
    const per100 = recipePer100g(RECIPE);
    expect(per100.kcal_100g).toBeCloseTo(786.8 / 5.2, 1); // 151.31
    // 100 g receptu preškálované späť na celú hmotnosť dá súčet kcal
    const back = scaleFoodMacros(per100, 520);
    expect(Math.abs(back.kcal - 787)).toBeLessThanOrEqual(1);
  });

  test("makrá surovín: zaokrúhlenie ako scaleFoodMacros", () => {
    const m = ingredientMacros(RECIPE[0]);
    expect(m).toEqual(scaleFoodMacros(RECIPE[0], 200));
  });
});

test.describe("recept ako položka jedálnička", () => {
  test("gramáž = porcia × počet porcií, makrá položky sedia s porciami receptu", () => {
    const f = recipePlanFields(RECIPE, 4, 2);
    expect(f).not.toBeNull();
    expect(f!.grams).toBe(260);
    expect(f!.recipe_servings).toBe(2);
    // makrá položky (kcal_100g × grams) = 2 porcie receptu
    const item = scaleFoodMacros(f!, f!.grams);
    expect(Math.abs(item.kcal - 2 * recipePerServing(RECIPE, 4).kcal)).toBeLessThanOrEqual(2);
  });

  test("0,5 porcie je povolená, 0,3 nie", () => {
    expect(recipePlanFields(RECIPE, 4, 0.5)?.grams).toBe(65);
    expect(recipePlanFields(RECIPE, 4, 0.3)).toBeNull();
  });

  test("platné porcie v jedálničku: 0,5 … 20 po 0,5", () => {
    for (const ok of [0.5, 1, 1.5, 2, 19.5, 20]) expect(isValidPlanServings(ok)).toBe(true);
    for (const bad of [0, 0.25, 0.75, -1, 20.5, 21, NaN, Infinity, "1", null, undefined]) expect(isValidPlanServings(bad)).toBe(false);
  });

  test("hmotnosť položky nad 5000 g sa odmietne", () => {
    const heavy = [ing("voda", 4000, 0, 0, 0, 0)];
    expect(recipePlanFields(heavy, 1, 1)?.grams).toBe(4000);
    expect(recipePlanFields(heavy, 1, 1.5)).toBeNull(); // 6000 g
  });

  test("prepočet surovín na plánované porcie (karta u klienta)", () => {
    const scaled = ingredientsForPlanned(RECIPE, 4, 2); // recept je na 4 porcie, v pláne 2 → polovica
    expect(scaled.map((i) => i.grams)).toEqual([100, 150, 10]);
    expect(scaleIngredients(RECIPE, 0)).toEqual([]);
    const withQty = scaleIngredients([ing("vajce", 120, 143, 12, 1, 10, { portion_unit: "piece", portion_qty: 2, portion_base: "g" })], 1.5);
    expect(withQty[0].grams).toBe(180);
    expect(withQty[0].portion_qty).toBe(3);
  });
});

test.describe("postup a suroviny z DB", () => {
  test("postup: jeden krok na riadok, prázdne riadky preč", () => {
    expect(splitSteps("Nakrájaj\r\n\r\n  Opeč  \n")).toEqual(["Nakrájaj", "Opeč"]);
    expect(splitSteps(null)).toEqual([]);
    expect(joinSteps(["Prvý", "  ", "Druhý\nriadok"])).toBe("Prvý\nDruhý riadok");
  });

  test("parseIngredients zahodí neplatné položky a doplní entry_id", () => {
    const parsed = parseIngredients([
      { entry_id: "a1", food_id: "f1", food_name: "Ryža", grams: 100, kcal_100g: 130, protein_100g: 2.7, carbs_100g: 28, fat_100g: 0.3, portion_unit: "piece", portion_qty: 2 },
      { food_name: "Bez gramáže", grams: 0 },
      { food_name: "", grams: 10 },
      null,
      "x",
      { food_name: "Voda", grams: 50, entry_id: "zlé id s medzerou" },
    ]);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].portion_unit).toBe("piece");
    expect(parsed[1].entry_id).toBe("i5");
    expect(parseIngredients("nie pole")).toEqual([]);
  });
});

test.describe("validácia receptu", () => {
  const base = {
    name: "  Kuracie   wrapy ",
    description: "",
    steps: ["Krok 1", " ", "Krok 2"],
    servings: 2,
    prepMinutes: "",
    tags: ["rýchle", "Rýchle", "#bielkoviny"],
    mealSlots: ["obed", "ranajky"],
    visibleToClients: true,
    ingredientCount: 3,
  };

  test("platný vstup sa vyčistí", () => {
    const v = validateRecipeInput(base);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.value.name).toBe("Kuracie wrapy");
    expect(v.value.steps).toEqual(["Krok 1", "Krok 2"]);
    expect(v.value.tags).toEqual(["rýchle", "bielkoviny"]); // bez duplicít (bez ohľadu na veľkosť), bez #
    expect(v.value.mealSlots).toEqual(["ranajky", "obed"]); // poradie dňa
    expect(v.value.prepMinutes).toBeNull();
    expect(v.value.description).toBeNull();
    expect(v.value.visibleToClients).toBe(true);
  });

  const code = (patch: Partial<typeof base> & Record<string, unknown>) => {
    const v = validateRecipeInput({ ...base, ...patch });
    return v.ok ? "ok" : v.code;
  };

  test("chyby polí", () => {
    expect(code({ name: "   " })).toBe("nameRequired");
    expect(code({ name: "x".repeat(121) })).toBe("nameTooLong");
    expect(code({ description: "x".repeat(2001) })).toBe("descriptionTooLong");
    expect(code({ steps: Array.from({ length: 41 }, (_, i) => `k${i}`) })).toBe("tooManySteps");
    expect(code({ steps: ["x".repeat(1001)] })).toBe("stepTooLong");
    expect(code({ servings: 0 })).toBe("servingsRange");
    expect(code({ servings: 51 })).toBe("servingsRange");
    expect(code({ servings: 1.5 })).toBe("servingsRange");
    expect(code({ prepMinutes: "0" })).toBe("prepRange");
    expect(code({ prepMinutes: "1441" })).toBe("prepRange");
    expect(code({ tags: Array.from({ length: 11 }, (_, i) => `t${i}`) })).toBe("tooManyTags");
    expect(code({ tags: ["x".repeat(31)] })).toBe("tagTooLong");
    expect(code({ mealSlots: ["obed", "brunch"] })).toBe("slotInvalid");
    expect(code({ ingredientCount: 0 })).toBe("ingredientsRequired");
    expect(code({ ingredientCount: 61 })).toBe("tooManyIngredients");
  });

  test("čas prípravy a porcie sa berú z reťazcov formulára", () => {
    const v = validateRecipeInput({ ...base, servings: "4", prepMinutes: "25" });
    expect(v.ok && v.value.servings).toBe(4);
    expect(v.ok && v.value.prepMinutes).toBe(25);
  });
});

test.describe("fotky receptov", () => {
  const TRAINER = "11111111-2222-4333-8444-555555555555";
  const OTHER = "99999999-2222-4333-8444-555555555555";
  const FILE = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

  test("cesta <trainer uuid>/<uuid>.webp a kontrola vlastníctva", () => {
    const p = recipeImagePath(TRAINER, FILE);
    expect(p).toBe(`${TRAINER}/${FILE}.webp`);
    expect(isOwnRecipeImagePath(TRAINER, p)).toBe(true);
    expect(isOwnRecipeImagePath(OTHER, p)).toBe(false);
    expect(isOwnRecipeImagePath(TRAINER, `${TRAINER}/../${OTHER}/${FILE}.webp`)).toBe(false);
    expect(isOwnRecipeImagePath(TRAINER, `${TRAINER}/${FILE}.png`)).toBe(false);
    expect(isOwnRecipeImagePath(TRAINER, null)).toBe(false);
  });
});

test.describe("tarifa", () => {
  test("recepty majú Pro a Business, Starter nie", () => {
    expect(PLANS.starter.features.recipes).toBe(false);
    expect(PLANS.pro.features.recipes).toBe(true);
    expect(PLANS.business.features.recipes).toBe(true);
    expect(minTierFor("recipes")).toBe("pro");
  });
});

test.describe("plurál porcií (sk, cs)", () => {
  // Zlomky (1,5) patria v sk/cs do kategórie `many`; bez nej by vyšlo „1,5 porcií“ (správne: „1,5 porcie“, cs „1,5 porce“).
  const form = (locale: "sk" | "cs", path: string[], count: number) => {
    const messages = (locale === "sk" ? skRecipes : csRecipes) as Record<string, unknown>;
    const t = createTranslator({ locale, messages: { recipes: messages } as never });
    return (t as unknown as (k: string, v: object) => string)(`recipes.${path.join(".")}`, { count });
  };
  const KEYS = [["list", "servings"], ["card", "inPlan"], ["library", "servingsLine"], ["portal", "card", "servingsValue"]] as const;

  test("sk: 1 porcia, 1,5 porcie, 2 porcie, 5 porcií, 0,5 porcie", () => {
    const sk = (k: readonly string[], n: number) => form("sk", [...k], n).replace(/^.*?(\d+[.,]?\d*)/, "$1").replace(/ /g, " ");
    for (const k of KEYS) {
      expect(sk(k, 1)).toMatch(/^1 porcia/);
      expect(sk(k, 1.5)).toMatch(/^1[.,]5 porcie/);
      expect(sk(k, 0.5)).toMatch(/^0[.,]5 porcie/);
      expect(sk(k, 2)).toMatch(/^2 porcie/);
      expect(sk(k, 5)).toMatch(/^5 porcií/);
    }
  });

  test("cs: 1 porce, 1,5 porce, 5 porcí", () => {
    const cs = (k: readonly string[], n: number) => form("cs", [...k], n).replace(/^.*?(\d+[.,]?\d*)/, "$1");
    for (const k of KEYS) {
      expect(cs(k, 1)).toMatch(/^1 porce/);
      expect(cs(k, 1.5)).toMatch(/^1[.,]5 porce/);
      expect(cs(k, 5)).toMatch(/^5 porcí/);
    }
  });
});
