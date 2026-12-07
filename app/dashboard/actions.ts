"use server";

import { trainerAddClientBlock } from "@/lib/billing/server";
import { tErr } from "@/lib/i18n/serverErrors";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export interface AddClientState {
  error: string | null;
}

export interface AddByCodeState {
  error: string | null;
  addedName: string | null;
}

/**
 * Nový model pripojenia (feature/registracia-update): klient sa zaregistruje sám
 * a dostane vlastný kód (FP-…). Tréner ho sem zadá → RPC add_client_by_code (0032)
 * nastaví `clients.trainer_id` a pošle klientovi systémovú správu do chatu.
 * Rate limit (8 pokusov / 15 min per tréner) je vnútri RPC.
 */
export async function addClientByCodeAction(_prev: AddByCodeState, formData: FormData): Promise<AddByCodeState> {
  const blocked = await trainerAddClientBlock();
  if (blocked) return { error: blocked, addedName: null };
  const code = ((formData.get("code") as string | null) ?? "").trim();
  if (!code) return { error: await tErr("addClient.codeRequired"), addedName: null };
  if (code.length < 6) return { error: await tErr("addClient.codeTooShort"), addedName: null };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("add_client_by_code", { p_code: code });

  if (error) {
    // Kód je jednorazový — RPC ho pri úspešnom spárovaní rotuje (0036, bezpečnostné
    // opatrenie proti opätovnému použitiu). Preto "neplatný" najčastejšie neznamená
    // preklep, ale že kód už bol raz použitý — hláška (addClient.codeInvalid) to odlišuje,
    // inak trénera navádza hľadať chybu u seba/klienta, keď je klient už spárovaný.
    const map = {
      invalid_code: "addClient.codeInvalid",
      already_your_client: "addClient.alreadyYours",
      already_has_trainer: "addClient.otherTrainer",
      too_many_attempts: "addClient.rateLimited",
      not_a_trainer: "addClient.trainerOnly",
      // DB stráže predplatného (migrácia 0073) — druhá vrstva za trainerAddClientBlock
      client_limit_reached: "billing.clientLimitGeneric",
      billing_read_only: "billing.readOnlyGeneric",
    } as const;
    const key = (Object.keys(map) as (keyof typeof map)[]).find((k) => error.message.includes(k));
    return { error: await tErr(key ? map[key] : "addClient.failed"), addedName: null };
  }

  const row = Array.isArray(data) ? data[0] : data;
  const addedName = (row?.client_name as string | undefined) ?? "Klient";

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/analytika");
  return { error: null, addedName };
}

export async function addClientAction(
  _prevState: AddClientState,
  formData: FormData
): Promise<AddClientState> {
  const blocked = await trainerAddClientBlock();
  if (blocked) return { error: blocked };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: await tErr("notSignedIn") };
  }

  const fullName = (formData.get("full_name") as string | null)?.trim() ?? "";
  const goal = (formData.get("goal") as string | null)?.trim() || null;
  const notes = (formData.get("notes") as string | null)?.trim() || null;

  if (!fullName) {
    return { error: await tErr("addClient.nameRequired") };
  }
  if (fullName.length > 120) return { error: await tErr("addClient.nameTooLong") };
  if (goal && goal.length > 300) return { error: await tErr("addClient.goalTooLong") };

  // Voliteľné základné údaje (0009_client_basics.sql); prázdne pole = null, nie 0.
  // Zadaná hodnota sa overí na rozsah (rovnaké hranice ako výživový profil).
  const parseOptionalNumber = (key: string) => {
    const raw = (formData.get(key) as string | null)?.trim();
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  };
  const age = parseOptionalNumber("age");
  const weightKg = parseOptionalNumber("weight_kg");
  const heightCm = parseOptionalNumber("height_cm");
  if (age !== null && (!Number.isInteger(age) || age < 10 || age > 119)) return { error: await tErr("meals.invalidAge") };
  if (weightKg !== null && (weightKg < 20 || weightKg > 500)) return { error: await tErr("meals.invalidWeight") };
  if (heightCm !== null && (heightCm < 80 || heightCm > 300)) return { error: await tErr("meals.invalidHeight") };

  // invite_code sa NEzadáva: generuje ho DB (default gen_client_code(), 80 bitov z CSPRNG,
  // migrácia 0036). Predtým ho tu skladal Math.random() z iniciálok mena (predvídateľný,
  // nekryptografický). Trénerova súkromná poznámka ide do trainer_private_notes —
  // stĺpec clients.notes číta aj sám klient (RLS je riadková), viď 0036.
  const { data: created, error } = await supabase
    .from("clients")
    .insert({
      trainer_id: user.id,
      full_name: fullName,
      goal,
      age,
      weight_kg: weightKg,
      height_cm: heightCm,
    })
    .select("id")
    .single();

  if (error || !created) {
    console.error("addClientAction:", error?.message);
    return { error: await tErr("addClient.createFailed") };
  }

  if (notes) {
    const { error: noteErr } = await supabase
      .from("trainer_private_notes")
      .insert({ client_id: created.id, scope: "client", trainer_id: user.id, notes: notes.slice(0, 4000) });
    if (noteErr) console.error("addClientAction (poznámka):", noteErr.message);
  }

  revalidatePath("/dashboard");
  return { error: null };
}
