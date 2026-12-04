import { getUserLocale } from "@/lib/i18n/server";
import sk from "@/messages/sk/novy-klient.json";
import cs from "@/messages/cs/novy-klient.json";
import { KlientI18nProvider, type KMessages } from "./i18n";

const MESSAGES: Record<"sk" | "cs", KMessages> = { sk, cs };

export default async function KlientLayout({ children }: { children: React.ReactNode }) {
  const locale = await getUserLocale();
  return (
    <KlientI18nProvider messages={MESSAGES[locale]} locale={locale}>
      {children}
    </KlientI18nProvider>
  );
}
