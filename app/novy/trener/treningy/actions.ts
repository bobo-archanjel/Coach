"use server";

/* Obaly nad pôvodnými server akciami (app/dashboard/treningy/actions.ts). Pôvodné akcie po úspechu
 * volajú redirect("/dashboard/treningy/…"); tu sa tá presmerovacia výnimka zachytí a cieľ sa
 * preloží do /novy/trener/treningy/…, aby tréner ostal v novej verzii. Logika, kontroly a zápis
 * do databázy ostávajú v pôvodných akciách bez zmeny. */

import { redirect } from "next/navigation";
import { isRedirectError, type RedirectError } from "next/dist/client/components/redirect-error";
import {
  createPlanAction,
  createProgressedPlanAction,
  deletePlanAction,
  generatePlanWithAiAction,
  type ActionState,
} from "@/app/dashboard/treningy/actions";

const OLD = "/dashboard/treningy";
const NEW = "/novy/trener/treningy";

function targetOf(e: RedirectError): string {
  // digest: NEXT_REDIRECT;<push|replace>;<url>;<status>;
  return e.digest.split(";")[2] ?? "";
}

async function rerouted<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (isRedirectError(e)) {
      const url = targetOf(e);
      if (url === OLD || url.startsWith(`${OLD}/`)) redirect(NEW + url.slice(OLD.length));
    }
    throw e;
  }
}

export async function createPlan(prev: ActionState, formData: FormData): Promise<ActionState> {
  return rerouted(() => createPlanAction(prev, formData));
}

export async function generatePlanWithAi(prev: ActionState, formData: FormData): Promise<ActionState> {
  return rerouted(() => generatePlanWithAiAction(prev, formData));
}

export async function deletePlan(planId: string): Promise<ActionState> {
  return rerouted(() => deletePlanAction(planId));
}

export async function createProgressedPlan(planId: string, pct: number): Promise<ActionState> {
  return rerouted(() => createProgressedPlanAction(planId, pct));
}
