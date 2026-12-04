import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getUser } from "../../safeUser";

/** Prihlásený tréner + Supabase klient; bez session presmeruje na prihlásenie /novy. */
export async function requireTrainer() {
  const {
    data: { user },
  } = await getUser();
  if (!user) redirect("/novy/prihlasenie");
  const supabase = await createClient();
  return { supabase, user };
}
