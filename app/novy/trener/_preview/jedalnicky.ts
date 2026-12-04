// i18n-ignore-file: DEV náhľad (vymyslené dáta)
import type { MealEntry } from "@/app/dashboard/jedalnicky/jedalnicek/actions";
import type { MealSlot } from "@/lib/meals";
import type { RecipeCardData, LibraryCardData } from "@/lib/recipesData";
import type { BuilderDay, LibraryFood, MacroTargetLite, PlanListItem } from "../_data-ostatne/types";

/** Vymyslená knižnica potravín (na 100 g). */
export const PREVIEW_FOODS: LibraryFood[] = [
  { id: "f1", name: "Ovsené vločky", source: "import", kcal_100g: 372, protein_100g: 13.5, carbs_100g: 58.7, fat_100g: 7 },
  { id: "f2", name: "Grécky jogurt 2 %", source: "import", kcal_100g: 73, protein_100g: 9.5, carbs_100g: 4, fat_100g: 2 },
  { id: "f3", name: "Banán", source: "import", kcal_100g: 89, protein_100g: 1.1, carbs_100g: 22.8, fat_100g: 0.3, piece_g: 120 },
  { id: "f4", name: "Kuracie prsia, bez kože", source: "import", kcal_100g: 110, protein_100g: 23, carbs_100g: 0, fat_100g: 1.6 },
  { id: "f5", name: "Ryža jazmínová, varená", source: "import", kcal_100g: 130, protein_100g: 2.7, carbs_100g: 28, fat_100g: 0.3 },
  { id: "f6", name: "Brokolica", source: "import", kcal_100g: 34, protein_100g: 2.8, carbs_100g: 6.6, fat_100g: 0.4 },
  { id: "f7", name: "Olivový olej", source: "import", kcal_100g: 884, protein_100g: 0, carbs_100g: 0, fat_100g: 100 },
  { id: "f8", name: "Vajce, celé", source: "import", kcal_100g: 143, protein_100g: 12.6, carbs_100g: 0.7, fat_100g: 9.5, piece_g: 58 },
  { id: "f9", name: "Celozrnný chlieb", source: "import", kcal_100g: 247, protein_100g: 13, carbs_100g: 41, fat_100g: 3.4 },
  { id: "f10", name: "Losos, filet", source: "import", kcal_100g: 208, protein_100g: 20, carbs_100g: 0, fat_100g: 13 },
  { id: "f11", name: "Batáty, pečené", source: "import", kcal_100g: 90, protein_100g: 2, carbs_100g: 20.7, fat_100g: 0.2 },
  { id: "f12", name: "Mandle", source: "import", kcal_100g: 579, protein_100g: 21.2, carbs_100g: 21.6, fat_100g: 49.9 },
  { id: "f13", name: "Tvaroh jemný, polotučný", source: "import", kcal_100g: 98, protein_100g: 12, carbs_100g: 3.5, fat_100g: 4 },
  { id: "f14", name: "Jablko", source: "import", kcal_100g: 52, protein_100g: 0.3, carbs_100g: 13.8, fat_100g: 0.2, piece_g: 180 },
];

let n = 0;
const e = (slot: MealSlot, foodIdx: number, grams: number): MealEntry => {
  const f = PREVIEW_FOODS[foodIdx];
  n += 1;
  return {
    entry_id: `pe-${n}`,
    food_id: f.id,
    food_name: f.name,
    meal_slot: slot,
    grams,
    portion_unit: "g",
    portion_qty: grams,
    portion_base: "g",
    kcal_100g: f.kcal_100g,
    protein_100g: f.protein_100g,
    carbs_100g: f.carbs_100g,
    fat_100g: f.fat_100g,
  };
};

export const PREVIEW_DAYS: BuilderDay[] = [
  {
    id: "d1",
    day_number: 1,
    name: "Deň 1 — tréningový",
    meals: [
      e("ranajky", 0, 70),
      e("ranajky", 1, 150),
      e("ranajky", 2, 120),
      e("desiata", 12, 150),
      e("desiata", 11, 20),
      e("obed", 3, 160),
      e("obed", 4, 220),
      e("obed", 5, 150),
      e("obed", 6, 10),
      e("olovrant", 13, 180),
      e("vecera", 9, 150),
      e("vecera", 10, 200),
      e("vecera", 5, 120),
    ],
  },
  {
    id: "d2",
    day_number: 2,
    name: "Deň 2 — oddych",
    meals: [e("ranajky", 7, 174), e("ranajky", 8, 90), e("obed", 3, 150), e("obed", 4, 180), e("vecera", 9, 140)],
  },
  { id: "d3", day_number: 3, name: "Deň 3", meals: [] },
];

export const PREVIEW_TARGET: MacroTargetLite = { kcal: 2150, protein: 150, carbs: 230, fat: 65 };

export const PREVIEW_PLAN = {
  planId: "preview-plan",
  name: "Redukcia — jeseň",
  clientId: "c1",
  clientName: "Jana Nováková",
  published: false,
  visibleToClient: false,
  recipients: [{ clientId: "c2", name: "Peter Horváth" }],
};

const img = (slug: string) => `/recipes/library/${slug}.webp`;

const rc = (id: string, name: string, slug: string | null, kcal: number, p: number, c: number, f: number, slots: string[], tags: string[], minutes: number | null, servings = 2): RecipeCardData => ({
  id,
  name,
  tags,
  mealSlots: slots,
  servings,
  prepMinutes: minutes,
  visibleToClients: id === "r1",
  imageUrl: slug ? img(slug) : null,
  perServing: { kcal, proteinG: p, carbsG: c, fatG: f, grams: 320 },
  per100g: { kcal_100g: Math.round(kcal / 3.2), protein_100g: Math.round((p / 3.2) * 10) / 10, carbs_100g: Math.round((c / 3.2) * 10) / 10, fat_100g: Math.round((f / 3.2) * 10) / 10 },
});

export const PREVIEW_RECIPES: RecipeCardData[] = [
  rc("r1", "Avokádový toast s vajcom", "avokadovy-toast-vajce", 420, 21, 34, 22, ["ranajky"], ["rýchle", "vegetariánske"], 10, 1),
  rc("r2", "Banán, tvaroh a kakao", "banan-tvaroh-kakao", 310, 28, 36, 5, ["desiata", "olovrant"], ["vysokobielkovinové"], 5, 1),
  rc("r3", "Bolonské cestoviny fit", "bolonske-cestoviny-fit", 560, 42, 68, 12, ["obed", "vecera"], ["meal prep"], 35, 4),
  rc("r4", "Fazuľové chilli s ryžou", "fazulove-chilli-ryza", 540, 28, 82, 9, ["obed"], ["vegánske"], 40, 4),
  rc("r5", "Frittata s tuniakom a cuketou", "frittata-tuniak-cuketa", 380, 36, 9, 22, ["vecera", "obed"], ["nízkosacharidové"], 25, 2),
  rc("r6", "Hovädzí guláš so zemiakmi", "hovadzi-gulas-zemiaky", 610, 44, 52, 22, ["obed"], ["klasika"], 90, 4),
  rc("r7", "Jogurt, jahody a mandle", "jogurt-jahody-mandle", 260, 17, 24, 11, ["desiata", "ranajky"], ["rýchle"], 3, 1),
  rc("r8", "Cícerový šalát s fetou", "cicerovy-salat-feta", 430, 18, 44, 20, ["obed"], ["vegetariánske"], 15, 2),
  rc("r9", "Čokoládový chia puding", "cokoladovy-chia-puding", 290, 11, 28, 14, ["olovrant"], ["bez varenia"], 5, 2),
  rc("r10", "Cuketové placky s tvarohom", null, 350, 24, 31, 14, ["ranajky", "vecera"], [], 20, 2),
];

export const PREVIEW_LIBRARY: LibraryCardData[] = PREVIEW_RECIPES.slice(0, 9).map((r, i) => ({ ...r, id: `l${i + 1}`, visibleToClients: false, copiedRecipeId: i === 1 || i === 4 ? `r${i + 1}` : null }));

export const PREVIEW_PLAN_LIST: PlanListItem[] = [
  { id: "preview-plan", name: "Redukcia — jeseň", clientId: "c1", clientName: "Jana Nováková", published: false, createdAt: "2026-11-28T10:00:00Z" },
  { id: "p2", name: "Nabieranie — zima", clientId: "c3", clientName: "Marek Kováč", published: true, createdAt: "2026-11-20T10:00:00Z" },
  { id: "p3", name: "Udržanie, 2000 kcal", clientId: "c2", clientName: "Peter Horváth", published: true, createdAt: "2026-10-30T10:00:00Z" },
  { id: "p4", name: "Redukcia — leto", clientId: "c1", clientName: "Jana Nováková", published: true, createdAt: "2026-06-12T10:00:00Z" },
];

export const PREVIEW_AI_CLIENTS = [
  { id: "c1", full_name: "Jana Nováková", target: { kcal: 2150, protein: 150, carbs: 230, fat: 65 } },
  { id: "c2", full_name: "Peter Horváth", target: { kcal: 2400, protein: 170, carbs: 260, fat: 75 } },
  { id: "c3", full_name: "Marek Kováč", target: null },
];

const ing = (id: string, foodIdx: number, grams: number) => {
  const f = PREVIEW_FOODS[foodIdx];
  return { entry_id: id, food_id: f.id, food_name: f.name, grams, portion_unit: "g" as const, portion_qty: grams, portion_base: "g" as const, kcal_100g: f.kcal_100g, protein_100g: f.protein_100g, carbs_100g: f.carbs_100g, fat_100g: f.fat_100g };
};

export const PREVIEW_INGREDIENTS = [ing("i1", 8, 120), ing("i2", 7, 116), ing("i3", 3, 60), ing("i4", 6, 10), ing("i5", 1, 40)];

export const PREVIEW_STEPS = [
  "Chlieb opeč na suchej panvici alebo v hriankovači, kým nie je zlatý.",
  "Vajcia uvar na hniezdo alebo ich opeč na troche oleja, aby žĺtok ostal tekutý.",
  "Banán roztlač vidličkou a natri na toast, navrch polož vajce a pokvapkaj olejom.",
  "Podávaj hneď, s lyžicou jogurtu na boku.",
];

export const PREVIEW_CREDIT = { authorName: "Ella Olsson", authorUrl: "https://unsplash.com/@ellaolsson", photoUrl: "https://unsplash.com/photos/preview" };
