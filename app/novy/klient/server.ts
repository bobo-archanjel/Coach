import { redirect } from "next/navigation";
import { needsTermsConsent } from "@/lib/legal/terms";
import { trainerAllowsCoach } from "@/lib/billing/server";
import { createClient, getMyClient, getProfile } from "@/lib/supabase/server";
import { getUser } from "../safeUser";
import type { ClientNavKey } from "../ui/shell";

/* Auth guard + údaje obalu klientskej časti /novy/klient. Middleware pre /novy nebeží, preto
   session čítame tu (rovnako ako app/portal/portalShell.ts). `?preview=` preskočí kontrolu len
   mimo produkcie — nikdy sa tak nečíta ani nezapisuje reálny účet. */

export type KlientFrame = {
  userName: string;
  badges: Partial<Record<ClientNavKey, number>>;
  /** AI Kouč je funkcia tarify trénera — bez nej sa segment skryje */
  aiKoucVisible: boolean;
  hasTrainer: boolean;
  preview: boolean;
};

export const isPreviewOn = (preview: string | undefined): boolean => Boolean(preview) && process.env.NODE_ENV !== "production";

export async function loadKlientFrame(preview: string | undefined): Promise<KlientFrame> {
  if (isPreviewOn(preview)) {
    return { userName: "Ján Novák", badges: { spravy: 2 }, aiKoucVisible: true, hasTrainer: true, preview: true };
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await getUser();
  if (!user) redirect("/novy/prihlasenie");

  const [{ data: profile }, { count }, { data: clientRow }] = await Promise.all([
    getProfile(user.id),
    supabase.from("messages").select("id", { count: "exact", head: true }).in("sender", ["trainer", "system"]).is("read_at", null),
    getMyClient(user.id),
  ]);
  if (profile?.role === "trainer") redirect("/novy/trener");
  if (profile && needsTermsConsent(profile.terms_version)) redirect("/prihlasenie/suhlas");

  const trainerId = clientRow?.trainer_id ?? null;
  const aiKoucVisible = trainerId ? await trainerAllowsCoach(trainerId) : false;
  const unread = trainerId ? (count ?? 0) : 0;
  return {
    userName: profile?.full_name ?? clientRow?.full_name ?? "",
    badges: unread > 0 ? { spravy: unread } : {},
    aiKoucVisible,
    hasTrainer: Boolean(trainerId),
    preview: false,
  };
}
