import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { getUserLocale } from "@/lib/i18n/server";
import sk from "@/messages/sk/novy.json";
import cs from "@/messages/cs/novy.json";
import { NovyI18nProvider, type NovyMessages } from "./i18n";
import { NOVY_THEME_COOKIE, novyThemeColor, parseNovyTheme } from "./ui/theme";
import theme from "./ui/theme.module.css";

/* Paralelná verzia appky (feature/design_slop). Zámerne mimo indexu a bez odkazu z pôvodnej
   appky — pôvodné stránky ostávajú nezmenené. */
export const metadata: Metadata = {
  title: "FitPilot",
  robots: { index: false, follow: false },
};

export async function generateViewport(): Promise<Viewport> {
  const jar = await cookies();
  return { themeColor: novyThemeColor(parseNovyTheme(jar.get(NOVY_THEME_COOKIE)?.value)) };
}

const MESSAGES: Record<"sk" | "cs", NovyMessages> = { sk, cs };

export default async function NovyLayout({ children }: { children: React.ReactNode }) {
  const [locale, jar] = await Promise.all([getUserLocale(), cookies()]);
  const themeValue = parseNovyTheme(jar.get(NOVY_THEME_COOKIE)?.value);
  return (
    <NovyI18nProvider messages={MESSAGES[locale]}>
      <div className={theme.root} data-novy-root="" data-theme={themeValue} lang={locale}>
        {children}
      </div>
    </NovyI18nProvider>
  );
}
