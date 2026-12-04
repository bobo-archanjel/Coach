import { createClient, getMyClient } from "@/lib/supabase/server";
import { getUser } from "../../safeUser";
import { loadProfilView } from "@/app/portal/profil/profilView";
import { ClientShell } from "../../ui/shell";
import { isPreviewOn, loadKlientFrame } from "../server";
import { ProfilView } from "./ProfilView";

/** E-mail, meno z účtu a nastavenie týždenného súhrnu (v náhľade vymyslené). */
async function loadAccount(preview: boolean): Promise<{ email: string; fullName: string | null; weeklyEnabled: boolean | null }> {
  if (preview) return { email: "jan.novak@example.com", fullName: null, weeklyEnabled: true };
  const {
    data: { user },
  } = await getUser();
  const email = user?.email ?? "–";
  const fullName = (user?.user_metadata?.full_name as string | undefined)?.trim() || null;
  let weeklyEnabled: boolean | null = null;
  if (user) {
    const { data: me } = await getMyClient(user.id);
    if (me?.id) {
      const supabase = await createClient();
      const { data: pref, error } = await supabase.from("client_email_prefs").select("weekly_summary").eq("client_id", me.id as string).maybeSingle();
      if (!error) weeklyEnabled = (pref?.weekly_summary as boolean | undefined) ?? true;
    }
  }
  return { email, fullName, weeklyEnabled };
}

export default async function ProfilPage({ searchParams }: { searchParams: Promise<{ preview?: string }> }) {
  const { preview } = await searchParams;
  const isPreview = isPreviewOn(preview);
  const [frame, view, extra] = await Promise.all([loadKlientFrame(preview), loadProfilView(isPreview ? preview : undefined), loadAccount(isPreview)]);
  const fullName = extra.fullName || frame.userName || "–";
  const { email, weeklyEnabled } = extra;
  return (
    <ClientShell active="profil" userName={frame.userName} badges={frame.badges}>
      <ProfilView view={view} fullName={fullName} email={email} weeklyEnabled={weeklyEnabled} preview={frame.preview} />
    </ClientShell>
  );
}
