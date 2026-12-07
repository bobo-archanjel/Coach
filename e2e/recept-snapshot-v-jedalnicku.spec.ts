// i18n-ignore-file: e2e — dočasní QA používatelia, slovenské texty rozhrania
import { test, expect } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { TERMS_VERSION } from "../lib/legal/terms";
import { sessionLogin } from "./helpers/sessionLogin";
import { buildRecipeSnapshot, parseRecipeSnapshot } from "../lib/recipes";

/**
 * Recept v jedálničku: karta receptu u klienta sa vykresľuje zo snapshotu uloženého v položke (názov, suroviny,
 * postup), nie zo živého receptu — úprava receptu trénerom ju po pridaní do jedálnička nerozbije.
 *  - čisté testy snapshotu (tvar, limity, neplatný vstup),
 *  - reálna DB: tréner pridá recept cez builder → snapshot v meal_days.meals; tréner potom recept upraví; klient vidí
 *    pôvodné suroviny a postup prepočítané na porcie v jedálničku; stará položka bez snapshotu ukáže živý recept.
 * Dočasný tréner aj klient (admin API), na konci sa zmažú.
 */

try {
  process.loadEnvFile(".env.local");
} catch {
  /* bez .env.local sa test s DB preskočí */
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const AUTH = { auth: { persistSession: false, autoRefreshToken: false } };
const PASSWORD = "E2e#RecSnapshot2026!";

const ing = (food_name: string, grams: number) => ({ entry_id: food_name, food_id: "", food_name, grams, kcal_100g: 100, protein_100g: 10, carbs_100g: 10, fat_100g: 2 });

test.describe("snapshot receptu — čisté", () => {
  test("buildRecipeSnapshot → parseRecipeSnapshot prejde bez straty", () => {
    const snap = buildRecipeSnapshot({
      name: "Kuracie s ryžou",
      servings: 4,
      description: "Rýchly obed",
      instructions: "Uvar ryžu\n\nOpeč mäso",
      prep_minutes: 30,
      image_path: null,
      ingredients: [ing("Kuracie prsia", 400), ing("Ryža", 300)],
    });
    expect(snap.steps).toEqual(["Uvar ryžu", "Opeč mäso"]);
    expect(parseRecipeSnapshot(JSON.parse(JSON.stringify(snap)))).toEqual(snap);
  });

  test("neplatný / zlý snapshot sa zahodí, obrázok len v známom tvare, dĺžky sa orežú", () => {
    expect(parseRecipeSnapshot(null)).toBeNull();
    expect(parseRecipeSnapshot({ name: "x", servings: 0, ingredients: [{ name: "a", grams: 1 }] })).toBeNull();
    expect(parseRecipeSnapshot({ name: "x", servings: 2, ingredients: [] })).toBeNull();
    const snap = parseRecipeSnapshot({
      name: "N".repeat(500),
      servings: 2,
      image_path: "../../etc/passwd",
      steps: Array.from({ length: 100 }, () => "krok"),
      ingredients: [{ name: "a", grams: 100 }, { name: "", grams: 5 }, { name: "b", grams: -3 }],
    })!;
    expect([...snap.name]).toHaveLength(120);
    expect(snap.image_path).toBeNull();
    expect(snap.steps).toHaveLength(40);
    expect(snap.ingredients).toEqual([{ name: "a", grams: 100 }]);
    expect(parseRecipeSnapshot({ name: "x", servings: 1, image_path: "static:recipes/library/ryza.webp", ingredients: [{ name: "a", grams: 1 }] })!.image_path).toBe("static:recipes/library/ryza.webp");
  });
});

test.describe("recept v jedálničku: karta zo snapshotu (reálna DB)", () => {
  test.skip(!url || !anon || !serviceRole, "chýbajú Supabase env premenné");
  test.describe.configure({ mode: "serial" });

  let admin: SupabaseClient;
  const stamp = Date.now().toString().slice(-7);
  const trainerEmail = `e2e.recsnap.trener.${stamp}@fitpilot-testaccount.com`;
  const clientEmail = `e2e.recsnap.klient.${stamp}@fitpilot-testaccount.com`;
  let trainerId = "";
  let clientUserId = "";
  let clientRowId = "";
  let planId = "";
  let dayId = "";
  let recipeId = "";
  let oldRecipeId = "";
  const NAME = `Snapshot guláš ${stamp}`;
  const OLD = `Starý recept ${stamp}`;

  test.beforeAll(async () => {
    admin = createClient(url!, serviceRole!, AUTH);
    const meta = (full_name: string, role: string) => ({ full_name, role, terms_version: TERMS_VERSION });
    const t = await admin.auth.admin.createUser({ email: trainerEmail, password: PASSWORD, email_confirm: true, user_metadata: meta("E2E Snapshot Tréner", "trainer") });
    const c = await admin.auth.admin.createUser({ email: clientEmail, password: PASSWORD, email_confirm: true, user_metadata: meta("E2E Snapshot Klient", "client") });
    if (t.error || c.error) throw new Error(`createUser: ${t.error?.message ?? c.error?.message}`);
    trainerId = t.data.user!.id;
    clientUserId = c.data.user!.id;
    await admin.from("trainer_subscriptions").upsert({ trainer_id: trainerId, tier: "business", status: "active", comped: true });

    const { data: row } = await admin.from("clients").select("id, invite_code").eq("user_id", clientUserId).single();
    clientRowId = row!.id;
    const g = await admin.auth.admin.generateLink({ type: "magiclink", email: trainerEmail });
    const trainerApi = createClient(url!, anon!, AUTH);
    await trainerApi.auth.verifyOtp({ token_hash: g.data.properties!.hashed_token, type: "magiclink" });
    expect((await trainerApi.rpc("add_client_by_code", { p_code: row!.invite_code })).error).toBeNull();

    const recipe = async (name: string) =>
      (
        await admin
          .from("recipes")
          .insert({
            trainer_id: trainerId,
            name,
            servings: 2,
            instructions: "Pôvodný krok jedna\nPôvodný krok dva",
            prep_minutes: 20,
            meal_slots: ["obed"],
            visible_to_clients: false,
            ingredients: [ing("Hovädzie pôvodné", 400), ing("Zemiaky pôvodné", 600)],
          })
          .select("id")
          .single()
      ).data!.id as string;
    recipeId = await recipe(NAME);
    oldRecipeId = await recipe(OLD);

    planId = (await admin.from("meal_plans").insert({ client_id: clientRowId, trainer_id: trainerId, name: `E2E snapshot jedálniček ${stamp}`, published: false }).select("id").single()).data!.id;
    dayId = (await admin.from("meal_days").insert({ plan_id: planId, day_number: 1, name: "Deň 1", meals: [] }).select("id").single()).data!.id;
  });

  test.afterAll(async () => {
    if (planId) await admin.from("meal_plans").delete().eq("id", planId);
    if (trainerId) await admin.from("recipes").delete().eq("trainer_id", trainerId);
    if (trainerId) await admin.auth.admin.deleteUser(trainerId).catch(() => {});
    if (clientRowId) await admin.from("clients").delete().eq("id", clientRowId);
    if (clientUserId) await admin.auth.admin.deleteUser(clientUserId).catch(() => {});
  });

  test("tréner pridá recept → v položke je snapshot; po úprave receptu karta klienta ostáva pri pôvodnom", async ({ page, baseURL }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "zápis do DB len raz (desktop)");
    test.setTimeout(120_000);

    // 1) tréner pridá recept cez builder (1,5 porcie) a uloží
    await sessionLogin(page, trainerEmail, baseURL!);
    await page.goto(`/dashboard/jedalnicky/jedalnicek/${planId}`);
    await page.getByTestId("add-recipe").click();
    await page.getByRole("button", { name: new RegExp(NAME) }).click();
    await expect(page.getByTestId("recipe-servings")).toHaveText("1");
    await page.getByRole("button", { name: "Viac porcií", exact: true }).first().click();
    await page.getByRole("button", { name: "Pridať do jedálnička", exact: true }).click();
    // koncept: uloženie je súčasť „Uložiť a poslať“
    await page.getByRole("button", { name: "Uložiť a poslať", exact: true }).click();
    await expect.poll(async () => ((await admin.from("meal_days").select("meals").eq("id", dayId).single()).data?.meals as unknown[] | undefined)?.length, { timeout: 30_000 }).toBe(1);

    const { data: day } = await admin.from("meal_days").select("meals").eq("id", dayId).single();
    const entry = (day!.meals as { recipe_id: string; recipe_servings: number; grams: number; recipe_snapshot?: { name: string; servings: number; ingredients: { name: string; grams: number }[] } }[])[0];
    expect(entry.recipe_id).toBe(recipeId);
    expect(entry.recipe_servings).toBe(1.5);
    expect(entry.recipe_snapshot?.name).toBe(NAME);
    expect(entry.recipe_snapshot?.servings).toBe(2);
    expect(entry.recipe_snapshot?.ingredients.map((i) => i.name)).toEqual(["Hovädzie pôvodné", "Zemiaky pôvodné"]);

    // 2) stará položka bez snapshotu (pred touto zmenou) — vložená priamo
    const meals = day!.meals as Record<string, unknown>[];
    meals.push({
      entry_id: "old-item", food_id: null, food_name: OLD, meal_slot: "vecera", grams: 500, kcal_100g: 100, protein_100g: 10, carbs_100g: 10, fat_100g: 2,
      recipe_id: oldRecipeId, recipe_servings: 1,
    });
    await admin.from("meal_days").update({ meals }).eq("id", dayId);

    // 3) tréner recept upraví (názov, porcie, suroviny, postup)
    const edit = { name: `${NAME} UPRAVENÝ`, servings: 4, instructions: "Úplne nový postup", ingredients: [ing("Tofu nové", 100)] };
    expect((await admin.from("recipes").update(edit).eq("id", recipeId)).error).toBeNull();
    expect((await admin.from("recipes").update({ ...edit, name: `${OLD} UPRAVENÝ` }).eq("id", oldRecipeId)).error).toBeNull();
    await admin.from("meal_plans").update({ published: true }).eq("id", planId);

    // 4) klient: karta zo snapshotu = pôvodné suroviny × 1,5/2 porcie, pôvodný postup a názov
    await page.context().clearCookies();
    await sessionLogin(page, clientEmail, baseURL!);
    await page.goto("/portal/strava");
    await page.getByRole("button", { name: new RegExp(`Zobraziť recept: ${NAME}`) }).click();
    const card = page.getByTestId("recipe-card");
    await expect(card).toBeVisible();
    await expect(card.getByText("Hovädzie pôvodné")).toBeVisible();
    await expect(card.getByText("300 g")).toBeVisible(); // 400 g × 0,75
    await expect(card.getByText("450 g")).toBeVisible(); // 600 g × 0,75
    await expect(card.getByText("Pôvodný krok dva")).toBeVisible();
    await expect(card.getByText("Tofu nové")).toHaveCount(0);
    await expect(card.getByText("Úplne nový postup")).toHaveCount(0);
    await page.keyboard.press("Escape");

    // 5) stará položka bez snapshotu: padá späť na živý (upravený) recept
    await page.getByRole("button", { name: new RegExp(`Zobraziť recept: ${OLD}`) }).click();
    await expect(page.getByTestId("recipe-card").getByText("Tofu nové")).toBeVisible();
    await expect(page.getByTestId("recipe-card").getByText("Úplne nový postup")).toBeVisible();
  });
});
