import type { Metadata } from "next";
import { NovyFlow, PreviewBadge, type Step } from "./NovyFlow";

export const metadata: Metadata = {
  title: "Prihlásenie", // i18n-ignore
  robots: { index: false, follow: false },
};

/* DEV náhľad kroku: /novy/prihlasenie?krok=<krok>[-<variant>] — len mimo produkcie, bez volaní
   servera a s ukážkovými dátami (nikdy sa nič neposiela ani neukladá). Rovnaká myšlienka ako ?preview=builder. */
const PREVIEW_STEPS: Record<string, { step: Step; variant?: string }> = {
  welcome: { step: "welcome" },
  "welcome-last-google": { step: "welcome", variant: "last-google" },
  "welcome-last-email": { step: "welcome", variant: "last-email" },
  email: { step: "email" },
  code: { step: "code" },
  password: { step: "password" },
  role: { step: "role" },
  "role-selected": { step: "role", variant: "selected" },
  "role-locked": { step: "role", variant: "locked" },
  "client-name": { step: "c-name" },
  "client-code": { step: "c-code" },
  trial: { step: "t-trial" },
  "trainer-name": { step: "t-name" },
  spec: { step: "t-spec" },
  first: { step: "t-first" },
};

export default async function NovyLoginPage({ searchParams }: { searchParams: Promise<{ krok?: string }> }) {
  const { krok } = await searchParams;
  const dev = process.env.NODE_ENV !== "production" ? (krok ? PREVIEW_STEPS[krok] : undefined) : undefined;
  return (
    <>
      <NovyFlow key={krok ?? "live"} initialStep={dev?.step} preview={Boolean(dev)} previewVariant={dev?.variant} />
      {dev && <PreviewBadge />}
    </>
  );
}
