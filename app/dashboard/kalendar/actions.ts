"use server";

import { trainerBlock } from "@/lib/billing/server";
import { tErr } from "@/lib/i18n/serverErrors";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { dbErr } from "@/lib/dbError";
import { MAX_PLAN_CLIENTS, areTrainerClients, uniqueClientIds } from "@/lib/planRecipients";
import { bratislavaToUtcIso } from "@/lib/calendar/month";

/** Hodnoty formulára termínu — pri chybe sa vracajú späť, nech sa po validácii nevymažú polia. */
export interface AppointmentFormValues {
  client_id: string;
  /** nový termín — vybraní klienti (ClientMultiSelect posiela viac polí `client_id`) */
  client_ids?: string[];
  title: string;
  date: string;
  time: string;
  end_time: string;
  note: string;
}

export interface ActionState {
  error: string | null;
  /** vyplnené len pri chybe — React 19 po akcii formulár resetuje na defaultValue */
  values?: AppointmentFormValues;
}
const ok: ActionState = { error: null };

function readValues(formData: FormData): AppointmentFormValues {
  const str = (k: string) => ((formData.get(k) as string | null) ?? "").trim();
  const clientIds = uniqueClientIds(formData.getAll("client_id"));
  return {
    client_id: clientIds[0] ?? "",
    client_ids: clientIds,
    title: str("title"),
    date: str("date"),
    time: str("time"),
    end_time: str("end_time"),
    note: str("note"),
  };
}

type ValidatedAppointment = {
  /** null = udalosť trénera bez klienta (len pre seba, migrácia 0097) */
  client_id: string | null;
  title: string;
  starts_at: string;
  ends_at: string | null;
  note: string | null;
};

/** Spoločná validácia pre vytvorenie aj úpravu termínu (vrátane vlastníctva klienta). */
async function validateAppointment(
  supabase: Awaited<ReturnType<typeof createClient>>,
  trainerId: string,
  v: AppointmentFormValues,
): Promise<{ error: string } | { row: ValidatedAppointment }> {
  if (v.title.length > 200) return { error: await tErr("calendar.titleTooLong") };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date)) return { error: await tErr("calendar.dateRequired") };
  if (!/^\d{2}:\d{2}$/.test(v.time)) return { error: await tErr("calendar.timeRequired") };
  if (v.note.length > 1000) return { error: await tErr("calendar.noteTooLong") };

  // Bez klienta = vlastná udalosť trénera; zadaný klient musí byť vždy trénerov.
  if (v.client_id) {
    const { data: client } = await supabase
      .from("clients")
      .select("id")
      .eq("id", v.client_id)
      .eq("trainer_id", trainerId)
      .maybeSingle();
    if (!client) return { error: await tErr("notYourClient") };
  }

  const startsAt = bratislavaToUtcIso(v.date, v.time);
  const endsAt = /^\d{2}:\d{2}$/.test(v.end_time) ? bratislavaToUtcIso(v.date, v.end_time) : null;
  if (endsAt && endsAt <= startsAt) return { error: await tErr("calendar.endAfterStart") };

  // Názov je voliteľný (povinné sú dátum a čas; klient je voliteľný) — stĺpec je NOT NULL, preto fallback.
  // i18n-ignore — predvolený názov termínu v DB (kľúč aj v lib/dashboard/attention.ts)
  return { row: { client_id: v.client_id || null, title: v.title || "Termín", starts_at: startsAt, ends_at: endsAt, note: v.note || null } };
}

/**
 * Zápis udalosti bez klienta pred migráciou 0097: client_id je ešte NOT NULL (23502) alebo
 * ho odmietne stará RLS politika (42501) — namiesto všeobecnej chyby priateľská hláška.
 */
async function writeErr(error: { code?: string; message?: string }, ownEvent: boolean): Promise<string> {
  if (ownEvent && (error.code === "23502" || error.code === "42501")) {
    console.error(`actions: [${error.code}] ${error.message ?? ""} (udalosť bez klienta — migrácia 0097 ešte nebeží?)`);
    return tErr("calendar.ownEventNotReady");
  }
  return dbErr(error, "actions");
}

/** Oznámi klientovi presun / zrušenie termínu (správa v chate + zvonček, 0102). Chyba nikdy nezhodí zápis termínu. */
async function notifyClient(
  supabase: Awaited<ReturnType<typeof createClient>>,
  clientId: string,
  kind: "moved" | "cancelled",
  title: string,
  startsAt: string,
): Promise<void> {
  const { error } = await supabase.rpc("notify_appointment_change", {
    p_client_id: clientId,
    p_kind: kind,
    p_title: title,
    p_starts_at: startsAt,
  });
  if (error) console.error("notify_appointment_change:", error.message);
}

const isFuture = (iso: string) => Date.parse(iso) > Date.now();

export async function createAppointmentAction(_prevState: ActionState, formData: FormData): Promise<ActionState> {
  const blocked = await trainerBlock();
  if (blocked) return { error: blocked };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: await tErr("notSignedIn") };

  // Nový termín môže byť pre viacerých klientov naraz (rovnako ako tréningový plán) —
  // každý dostane vlastný riadok s rovnakým časom, názvom a poznámkou.
  const values = readValues(formData);
  const clientIds = values.client_ids ?? [];
  if (clientIds.length > MAX_PLAN_CLIENTS) return { error: await tErr("maxClients", { max: MAX_PLAN_CLIENTS }), values };
  if (clientIds.length > 0 && !(await areTrainerClients(supabase, user.id, clientIds))) return { error: await tErr("someClientNotYours"), values };

  const checked = await validateAppointment(supabase, user.id, values);
  if ("error" in checked) return { error: checked.error, values };

  // bez klienta = jedna vlastná udalosť (client_id null)
  const rows = (clientIds.length > 0 ? clientIds : [null]).map((client_id) => ({
    trainer_id: user.id,
    ...checked.row,
    client_id,
  }));
  const { error } = await supabase.from("appointments").insert(rows);
  if (error) return { error: await writeErr(error, clientIds.length === 0), values };

  revalidatePath("/dashboard/kalendar");
  return ok;
}

/** Úprava existujúceho termínu (QA 2026-09-23 — dal sa len vytvoriť a zmazať). */
export async function updateAppointmentAction(_prevState: ActionState, formData: FormData): Promise<ActionState> {
  const blocked = await trainerBlock();
  if (blocked) return { error: blocked };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: await tErr("notSignedIn") };

  const appointmentId = (formData.get("appointment_id") as string | null) ?? "";
  const values = readValues(formData);
  if (!appointmentId) return { error: await tErr("calendar.missingAppointment"), values };

  const checked = await validateAppointment(supabase, user.id, values);
  if ("error" in checked) return { error: checked.error, values };

  // pôvodný stav — podľa neho sa klientovi oznámi presun (alebo zrušenie, keď termín dostal iný klient)
  const { data: before } = await supabase
    .from("appointments")
    .select("client_id, title, starts_at")
    .eq("id", appointmentId)
    .eq("trainer_id", user.id)
    .maybeSingle();

  const { data, error } = await supabase
    .from("appointments")
    .update(checked.row)
    .eq("id", appointmentId)
    .eq("trainer_id", user.id)
    .select("id")
    .maybeSingle();
  if (error) return { error: await writeErr(error, !checked.row.client_id), values };
  if (!data) return { error: await tErr("calendar.appointmentNotFound"), values };

  const { row } = checked;
  if (before?.client_id && before.client_id !== row.client_id) {
    if (isFuture(before.starts_at)) await notifyClient(supabase, before.client_id, "cancelled", before.title, before.starts_at);
  } else if (before?.client_id && Date.parse(before.starts_at) !== Date.parse(row.starts_at) && isFuture(row.starts_at)) {
    await notifyClient(supabase, before.client_id, "moved", row.title, row.starts_at);
  }

  revalidatePath("/dashboard/kalendar");
  return ok;
}

export async function deleteAppointmentAction(appointmentId: string): Promise<void> {
  if (await trainerBlock()) return;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !appointmentId) return;

  const { data: deleted, error } = await supabase
    .from("appointments")
    .delete()
    .eq("id", appointmentId)
    .eq("trainer_id", user.id)
    .select("client_id, title, starts_at")
    .maybeSingle();
  if (error) return;
  if (deleted?.client_id && isFuture(deleted.starts_at)) {
    await notifyClient(supabase, deleted.client_id, "cancelled", deleted.title, deleted.starts_at);
  }
  revalidatePath("/dashboard/kalendar");
}
