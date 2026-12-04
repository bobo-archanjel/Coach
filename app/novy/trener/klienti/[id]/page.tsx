import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getUser } from "../../../safeUser";
import { loadClientDetail, type ClientDetail } from "../../_data/klient";
import { PREVIEW_DETAIL } from "../../_preview/klient";
import { IS_DEV_PREVIEW } from "../../_preview/shell";
import { DetailView } from "./DetailView";

/* Detail klienta /novy/trener/klienti/[id] (pôvodne app/dashboard/klienti/[id]/page.tsx). Dev náhľad: ?preview=1.
   Nenaportované: záložka Reporty (ClientReportsTab), feed úspechov klienta, rozšírená analytika (adherencia po
   dňoch, sila po cvikoch, telesné obvody), živý prepočet výživového profilu a ručné makrá. */
export default async function KlientDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ preview?: string; sekcia?: string }> }) {
  const { id } = await params;
  const { preview, sekcia } = await searchParams;
  let detail: ClientDetail | null;
  if (preview === "1" && IS_DEV_PREVIEW) detail = PREVIEW_DETAIL;
  else {
    const {
      data: { user },
    } = await getUser();
    if (!user) redirect("/novy/prihlasenie");
    detail = await loadClientDetail(await createClient(), id);
  }
  if (!detail) notFound();
  return <DetailView key={sekcia ?? ""} detail={detail} initialTab={sekcia} />;
}
