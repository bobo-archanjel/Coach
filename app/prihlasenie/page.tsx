import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getProfile, getUser } from "@/lib/supabase/server";
import { loadBrandingByInviteSlug } from "@/lib/branding/server";
import { INVITE_COOKIE, parseInviteCookie } from "@/lib/invite/pending";
import { AuthView } from "./AuthView";

/* force-dynamic: AuthView vytvára Supabase klienta už pri prvom renderi (useState), takže
   statický prerender tejto stránky by ho spustil počas buildu bez runtime env vars a build
   na Verceli by zlyhal (Invalid supabaseUrl). Téma (cookie) sa číta v layout.tsx. */
export const dynamic = "force-dynamic";

export default async function AuthPage() {
  // Už prihlásený človek nemá na prihlasovacej stránke čo robiť (inak by videl registráciu) —
  // rovno do svojej časti appky podľa role. Bez profilu (rozrobená registrácia) ostáva formulár.
  const {
    data: { user },
  } = await getUser();
  if (user) {
    const { data: profile } = await getProfile(user.id);
    if (profile?.role === "trainer") redirect("/dashboard");
    if (profile?.role === "client") redirect("/portal");
  }

  // Prišiel z pozvánky trénera (cookie `fp_invite`) → registrácia ukáže, ku komu sa pripojí.
  const slug = parseInviteCookie((await cookies()).get(INVITE_COOKIE)?.value);
  const branding = slug ? await loadBrandingByInviteSlug(slug) : null;
  const invite = branding ? { brandName: branding.brandName || null } : null;

  return <AuthView invite={invite} />;
}
