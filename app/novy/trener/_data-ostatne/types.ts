import type { MealEntry } from "@/app/dashboard/jedalnicky/jedalnicek/actions";
import type { FoodSource } from "@/lib/portal/types";

/** Riadok knižnice potravín v builderi jedálnička. */
export interface LibraryFood {
  id: string;
  name: string;
  source?: FoodSource;
  kcal_100g: number;
  protein_100g: number;
  carbs_100g: number;
  fat_100g: number;
  serving_g?: number | null;
  unit_base?: "g" | "ml";
  piece_g?: number | null;
  package_g?: number | null;
}

export interface BuilderDay {
  /** "new-…" = deň pridaný lokálne, v DB ešte nie je */
  id: string;
  day_number: number;
  name: string;
  meals: MealEntry[];
}

export interface MacroTargetLite {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface PlanListItem {
  id: string;
  name: string;
  clientId: string;
  clientName: string;
  published: boolean;
  createdAt: string;
}
