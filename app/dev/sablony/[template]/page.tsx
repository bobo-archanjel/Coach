import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DEV_TEMPLATE_IDS, devFixture } from "@/lib/publicPage/devFixture";
import { TEMPLATE_IDS, isTemplateId } from "@/lib/publicPage/templates";
import { TrainerPublicPage } from "@/app/t/TrainerPublicPage";

/* Vývojársky náhľad šablón verejnej stránky: /dev/sablony/<klasik|sport|minimal|wellness>[?empty=1].
   Vykreslí rovnaký TrainerPublicPage s pevnými ukážkovými dátami (lib/publicPage/devFixture.ts), bez DB.
   V produkcii vždy 404. */

export const metadata: Metadata = { title: "Šablóny (dev)", robots: { index: false, follow: false } };

const SLUG_TO_ID: Record<string, (typeof TEMPLATE_IDS)[number]> = { klasik: "klasik", sport: "sport", minimal: "minimal", wellness: "wellness", bold: "sport", editorial: "minimal", fresh: "wellness" };

export default async function DevTemplatePage({ params, searchParams }: { params: Promise<{ template: string }>; searchParams: Promise<{ empty?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { template } = await params;
  const { empty } = await searchParams;
  const id = SLUG_TO_ID[template];
  if (!id || !isTemplateId(id) || !DEV_TEMPLATE_IDS.includes(id)) notFound();
  return <TrainerPublicPage page={devFixture(id, empty === "1")} />;
}
