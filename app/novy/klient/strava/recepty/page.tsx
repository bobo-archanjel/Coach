import { getPortalRecipes } from "@/lib/portal/recipes";
import { ClientShell } from "../../../ui/shell";
import { isPreviewOn, loadKlientFrame } from "../../server";
import { DnesState } from "../../dnes/DnesState";
import { StravaHead } from "../StravaHead";
import { RecipeLibraryView } from "./RecipeLibraryView";
import type { PortalLibraryRecipe } from "@/lib/portal/types";

const PREVIEW_RECIPES: PortalLibraryRecipe[] = [
  { id: "r1", name: "Ovsená kaša s banánom", servings: 1, prepMinutes: 10, description: "Rýchle raňajky bohaté na sacharidy.", steps: ["Ovsené vločky zalej mliekom.", "Varíš 5 minút, podávaj s banánom."], ingredients: [{ name: "Ovsené vločky", grams: 80 }, { name: "Banán", grams: 120 }], imageUrl: null, tags: ["raňajky"], mealSlots: ["ranajky"], perServing: null as never, rawIngredients: [] as never },
  { id: "r2", name: "Kuracie prsia s ryžou", servings: 2, prepMinutes: 25, description: null, steps: ["Kura osoľ a opeč.", "Ryžu uvar podľa návodu."], ingredients: [{ name: "Kuracie prsia", grams: 300 }, { name: "Ryža", grams: 160 }], imageUrl: null, tags: ["obed"], mealSlots: ["obed"], perServing: null as never, rawIngredients: [] as never },
];

export default async function ReceptyPage({ searchParams }: { searchParams: Promise<{ preview?: string }> }) {
  const { preview } = await searchParams;
  const [frame, result] = await Promise.all([
    loadKlientFrame(preview),
    isPreviewOn(preview) ? Promise.resolve({ status: "ok", recipes: PREVIEW_RECIPES } as const) : getPortalRecipes(),
  ]);
  return (
    <ClientShell active="strava" userName={frame.userName} badges={frame.badges}>
      <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
        <StravaHead active="recepty" />
        {result.status === "ok" ? <RecipeLibraryView recipes={result.recipes} /> : <DnesState state="error" firstName={null} />}
      </div>
    </ClientShell>
  );
}
