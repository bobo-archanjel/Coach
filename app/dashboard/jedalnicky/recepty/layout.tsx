import { getTranslations } from "next-intl/server";
import type { Metadata } from "next";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("recipes");
  return { title: t("metaTitle") };
}

export default function RecipesLayout({ children }: { children: React.ReactNode }) {
  return children;
}
