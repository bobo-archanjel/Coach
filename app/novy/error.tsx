"use client";

import { Button, ButtonLink, EmptyState } from "./ui";
import { useN } from "./i18n";

/** Hranica chýb pre celé /novy — napr. expirovaná session (neplatný refresh token): ponúkne opakovanie
 *  alebo nové prihlásenie namiesto holej chyby. Obal ostáva (ak sa chyba stala v stránke). */
export default function NovyError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useN();
  return (
    <div style={{ maxWidth: 480, margin: "20vh auto", padding: 20 }}>
      <EmptyState
        icon="alert"
        title={t("error.title")}
        text={t("error.text")}
        action={
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
            <Button variant="secondary" onClick={reset}>
              {t("error.retry")}
            </Button>
            <ButtonLink href="/novy/prihlasenie">{t("error.login")}</ButtonLink>
          </div>
        }
      />
    </div>
  );
}
