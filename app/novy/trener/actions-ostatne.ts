"use server";

/* Obaly nad pôvodnými akciami jedálničkov a záujemcov, ktoré po úspechu presmerujú na /dashboard/**.
 * Presmerovanie sa preloží na /novy/trener/** (viď ../reroute.ts). */

import { createMealPlanAction, deleteMealPlanAction, type ActionState } from "@/app/dashboard/jedalnicky/jedalnicek/actions";
import { generateMealPlanWithAiAction, type MealAiState } from "@/app/dashboard/jedalnicky/aiActions";
import { deleteLeadAction } from "@/app/dashboard/zaujemcovia/actions";
import { rerouted } from "../reroute";

export async function createMealPlan(prev: ActionState, formData: FormData): Promise<ActionState> {
  return rerouted(() => createMealPlanAction(prev, formData));
}

export async function generateMealPlanWithAi(prev: MealAiState, formData: FormData): Promise<MealAiState> {
  return rerouted(() => generateMealPlanWithAiAction(prev, formData));
}

export async function deleteMealPlan(planId: string): Promise<ActionState> {
  return rerouted(() => deleteMealPlanAction(planId));
}

export async function deleteLead(id: string) {
  return rerouted(() => deleteLeadAction(id));
}
