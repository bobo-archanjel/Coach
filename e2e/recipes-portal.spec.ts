// i18n-ignore-file: testovacie vety (SK) pre knižnicu receptov klienta
import { test, expect } from "@playwright/test";
import {
  clampServings,
  defaultSlot,
  diaryLogFields,
  filterRecipes,
  macrosForServings,
  normalizeSearch,
  servingsFactor,
  slotForHour,
  stepServings,
} from "../lib/recipesPortal";
import { recipePerServing, type RecipeIngredient } from "../lib/recipes";

/** Knižnica receptov klienta: prepočet porcií, predvolené jedlo, hľadanie a polia zápisu do denníka. Čisté testy bez siete. */

const ing = (name: string, grams: number, kcal: number, p: number, c: number, f: number): RecipeIngredient => ({
  entry_id: name,
  food_id: `food-${name}`,
  food_name: name,
  grams,
  kcal_100g: kcal,
  protein_100g: p,
  carbs_100g: c,
  fat_100g: f,
});
// 4 porcie: 200 g kuracie + 300 g ryža + 20 g olej = 520 g, 130 g na porciu
const RECIPE = [ing("kuracie", 200, 110, 23, 0, 1.5), ing("ryza", 300, 130, 2.7, 28, 0.3), ing("olej", 20, 884, 0, 0, 100)];

test.describe("porcie", () => {
  test("clamp a krok po 0,5 v rozsahu 0,5 – 20", () => {
    expect(clampServings(0)).toBe(0.5);
    expect(clampServings(1.2)).toBe(1);
    expect(clampServings(1.3)).toBe(1.5);
    expect(clampServings(99)).toBe(20);
    expect(clampServings(NaN)).toBe(1);
    expect(stepServings(1, 1)).toBe(1.5);
    expect(stepServings(0.5, -1)).toBe(0.5);
    expect(stepServings(20, 1)).toBe(20);
  });

  test("násobiteľ surovín a makrá pre zvolené porcie", () => {
    expect(servingsFactor(4, 2)).toBe(0.5);
    expect(servingsFactor(0, 2)).toBe(0);
    const per = recipePerServing(RECIPE, 4);
    const m = macrosForServings(per, 2.5);
    expect(m.kcal).toBe(Math.round(per.kcal * 2.5));
    expect(m.grams).toBe(325);
  });
});

test.describe("zápis do denníka", () => {
  test("gramy = gramáž porcie × porcie, makrá na 100 g celého receptu", () => {
    const f = diaryLogFields(RECIPE, 4, 2)!;
    expect(f.grams).toBe(260);
    expect(f.portion_qty).toBe(2);
    // celé makrá: 220+390+176.8 = 786,8 kcal / 520 g → 151,31 kcal / 100 g
    expect(f.kcal_100g).toBeCloseTo(151.31, 1);
    // 2 porcie = 260 g → ~393,4 kcal, rovnako ako makrá porcií
    expect((f.kcal_100g * f.grams) / 100).toBeCloseTo(macrosForServings(recipePerServing(RECIPE, 4), 2).kcal, -1);
  });
  test("neplatné vstupy → null", () => {
    expect(diaryLogFields(RECIPE, 4, 0)).toBeNull();
    expect(diaryLogFields(RECIPE, 4, 21)).toBeNull();
    expect(diaryLogFields(RECIPE, 4, 1.25)).toBeNull();
    expect(diaryLogFields([], 4, 1)).toBeNull();
    expect(diaryLogFields([ing("x", 5000, 100, 1, 1, 1)], 1, 2)).toBeNull(); // nad limit denníka 5000 g
  });
});

test.describe("predvolené jedlo", () => {
  test("podľa hodiny", () => {
    expect(slotForHour(7)).toBe("ranajky");
    expect(slotForHour(10)).toBe("desiata");
    expect(slotForHour(13)).toBe("obed");
    expect(slotForHour(16)).toBe("olovrant");
    expect(slotForHour(21)).toBe("vecera");
  });
  test("recept bez jedál alebo s jedlom podľa času → čas; inak prvé jedlo receptu", () => {
    expect(defaultSlot(13, [])).toBe("obed");
    expect(defaultSlot(13, ["obed", "vecera"])).toBe("obed");
    expect(defaultSlot(8, ["vecera", "obed"])).toBe("obed");
    expect(defaultSlot(8, ["olovrant"])).toBe("olovrant");
  });
});

test.describe("hľadanie a filter", () => {
  const list = [
    { name: "Šošovicová polievka", tags: ["vegán"], mealSlots: ["obed"] },
    { name: "Kuracie s ryžou", tags: ["vysokobielkovinové"], mealSlots: ["obed", "vecera"] },
    { name: "Ovsená kaša", tags: [], mealSlots: ["ranajky"] },
  ];
  test("bez diakritiky, v názve aj štítkoch", () => {
    expect(normalizeSearch("  ŠOŠOVICA ")).toBe("sosovica");
    expect(filterRecipes(list, "sosovic", null).map((r) => r.name)).toEqual(["Šošovicová polievka"]);
    expect(filterRecipes(list, "vegan", null)).toHaveLength(1);
    expect(filterRecipes(list, "", null)).toHaveLength(3);
  });
  test("filter podľa jedla dňa", () => {
    expect(filterRecipes(list, "", "ranajky").map((r) => r.name)).toEqual(["Ovsená kaša"]);
    expect(filterRecipes(list, "kuracie", "ranajky")).toHaveLength(0);
  });
});
