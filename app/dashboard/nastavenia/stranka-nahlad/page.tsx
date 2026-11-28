import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AppLink as Link } from "@/app/components/AppLink";
import { createClient, getUser } from "@/lib/supabase/server";
import { getMyTrainerBilling } from "@/lib/billing/server";
import { loadOwnPage } from "@/lib/publicPage/server";
import { isTemplateId } from "@/lib/publicPage/templates";
import { isPaletteId } from "@/lib/publicPage/palettes";
import { normalizeHex } from "@/lib/branding/colors";
import { TrainerPublicPage } from "@/app/t/TrainerPublicPage";
import styles from "../branding.module.css";

/* „Náhľad“ verejnej stránky — READ-ONLY, vidí ho len prihlásený tréner s Business (layout dashboardu overuje
   session a rolu). Číta VLASTNÉ dáta cez RLS (aj nepublikované), formulár je v náhľade vypnutý. Neexistuje-li
   stránka alebo tréner nemá Business, vráti sa do nastavení.
   Neuložený výber z karty „Vzhľad stránky“: ?sablona=<id>&paleta=<id>&akcent=<rrggbb | paleta> — každá hodnota sa
   overí (neplatná sa ignoruje), „akcent=paleta“ = bez vlastnej farby tlačidiel. */
type Query = { sablona?: string | string[]; paleta?: string | string[]; akcent?: string | string[] };

export default async function PublicPagePreview({ searchParams }: { searchParams: Promise<Query> }) {
  const {
    data: { user },
  } = await getUser();
  if (!user) redirect("/prihlasenie");
  const billing = await getMyTrainerBilling(user.id);
  if (!billing.state.features.branding) redirect("/dashboard/nastavenia");
  const { page, published } = await loadOwnPage(await createClient(), user.id);
  if (!page) redirect("/dashboard/nastavenia");
  const t = await getTranslations("publicPage.preview");
  const tt = await getTranslations("publicPage.templates");
  // náhľad vlastných dát v inom vzhľade bez uloženia (neplatné hodnoty sa ignorujú)
  const q = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const tpl = one(q.sablona);
  const pal = one(q.paleta);
  const acc = one(q.akcent);
  const accent = acc === "paleta" ? null : normalizeHex(acc);
  const accentSet = acc === "paleta" || accent !== null;
  const shown = {
    ...page,
    ...(isTemplateId(tpl) ? { template: tpl } : {}),
    ...(isPaletteId(pal) ? { palette: pal } : {}),
    ...(accentSet ? { pageAccent: accent } : {}),
  };
  const colorsChanged = isPaletteId(pal) || accentSet;
  const banner = colorsChanged
    ? tt("previewBannerPalette", { name: tt(`names.${shown.template}`), palette: tt(`palettes.${shown.palette}`) })
    : isTemplateId(tpl)
      ? tt("previewBanner", { name: tt(`names.${tpl}`) })
      : published
        ? t("banner")
        : t("bannerDraft");

  return (
    <div className={styles.pvPage} data-testid="public-page-preview-page">
      <Link href="/dashboard/nastavenia?sekcia=stranka" className={styles.pvBack}>
        {t("back")}
      </Link>
      <div className={styles.pvSite} data-testid="public-page-preview-frame">
        <TrainerPublicPage page={shown} preview previewBanner={banner} />
      </div>
    </div>
  );
}
