"use server";

/* Spoločné akcie pre klientskú aj trénerskú časť /novy. */

import { signOutAction } from "@/app/components/actions";
import { rerouted } from "./reroute";

/** Odhlásenie — pôvodná akcia posiela na /prihlasenie, tu pristaneme na /novy/prihlasenie. */
export async function signOut(): Promise<void> {
  return rerouted(() => signOutAction());
}
