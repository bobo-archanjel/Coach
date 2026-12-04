// i18n-ignore-file: dev ukážka komponentov (len mimo produkcie), texty sú vzorové
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Showcase } from "./Showcase";

export const metadata: Metadata = { title: "Ukážka komponentov", robots: { index: false, follow: false } };

/** Dev-only živý štýlový sprievodca /novy/ukazka — v produkcii 404. */
export default function UkazkaPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <Showcase />;
}
