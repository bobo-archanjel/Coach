"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useN, type NovyKey } from "../../i18n";
import { Button, Card, GoogleG, LinkButton, Ticks, ErrorText } from "../../ui";
import { Brand } from "../../ui/shell/Nav";
import f from "../flow.module.css";

/** Posledný použitý spôsob prihlásenia (len v tomto prehliadači) — odznak „Naposledy použité“. */
export const LAST_AUTH_KEY = "fp-last-auth";
export type AuthMethod = "google" | "email";

export function rememberAuthMethod(method: AuthMethod) {
  try {
    window.localStorage.setItem(LAST_AUTH_KEY, method);
  } catch {
    // localStorage nedostupný (súkromné okno) — odznak sa jednoducho nezobrazí
  }
}

/** Supabase prehliadačový klient sa sťahuje až pri prvom použití (rovnako ako v pôvodnom prihlásení). */
const loadSupabase = () => import("@/lib/supabase/client").then((m) => m.createClient());

/** Ukážkové série do náhľadu produktu: [názov, hotové, spolu] */
const PEEK_ROWS: [NovyKey, number, number][] = [
  ["welcome.ex1", 4, 4],
  ["welcome.ex2", 3, 4],
  ["welcome.ex3", 0, 3],
];
const PEEK_ROWS_DESK: [NovyKey, number, number][] = [
  ["welcome.ex4", 0, 3],
  ["welcome.ex5", 0, 3],
];

export function Welcome({
  onEmail,
  lastUsedPreview,
  preview,
}: {
  onEmail: () => void;
  /** DEV náhľad: vynúti odznak pri danom spôsobe */
  lastUsedPreview?: AuthMethod;
  preview?: boolean;
}) {
  const t = useN();
  const [last, setLast] = useState<AuthMethod | null>(lastUsedPreview ?? null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (lastUsedPreview) return;
    try {
      const v = window.localStorage.getItem(LAST_AUTH_KEY);
      if (v === "google" || v === "email") setLast(v);
    } catch {
      // bez odznaku
    }
  }, [lastUsedPreview]);

  // Google: návrat ide cez pôvodný /auth/callback (bez roly a bez mode=login). Pôvodný callback
  // po návrate pošle účet rovno do appky — onboarding z /novy sa pri Google zatiaľ nespustí.
  async function handleGoogle() {
    if (pending || preview) return;
    setPending(true);
    setError(false);
    rememberAuthMethod("google");
    const redirectTo = new URL("/auth/callback", window.location.origin).toString();
    const supabase = await loadSupabase();
    const { error: oauthError } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo } });
    if (oauthError) {
      setPending(false);
      setError(true);
    }
  }

  return (
    <main className={f.welcome}>
      <div className={f.intro}>
        <Brand href="/novy" />
        <h1 className={f.headline} tabIndex={-1} data-step-title="">
          {t("welcome.title")}
        </h1>
        <p className={f.lead}>{t("welcome.lead")}</p>

        <Card pad={16} className={f.peek}>
          <div className={f.peekTop}>
            <b>{t("welcome.peekTitle")}</b>
            <span>{t("welcome.peekSets")}</span>
          </div>
          {PEEK_ROWS.map(([key, done, total]) => (
            <div key={key} className={f.peekRow}>
              <span>{t(key)}</span>
              <Ticks total={total} done={done} />
            </div>
          ))}
          {PEEK_ROWS_DESK.map(([key, done, total]) => (
            <div key={key} className={`${f.peekRow} ${f.deskOnly}`}>
              <span>{t(key)}</span>
              <Ticks total={total} done={done} />
            </div>
          ))}
        </Card>

        <div className={f.deskBlock}>
          <Card pad={20} className={f.macro}>
            <div className={f.macroTop}>
              <b>
                1 420 <span>{t("welcome.macroOf")}</span>
              </b>
            </div>
            <div className={f.bars}>
              {(
                [
                  ["welcome.protein", "96 g", 68],
                  ["welcome.carbs", "150 g", 61],
                  ["welcome.fat", "44 g", 63],
                ] as const
              ).map(([key, val, pct]) => (
                <div key={key} className={f.bar}>
                  <small>
                    <span>{t(key)}</span>
                    <span>{val}</span>
                  </small>
                  <div>
                    <i style={{ width: `${pct}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      <div className={f.auth}>
        <div className={f.authInner}>
          <h2 className={f.authTitle}>{t("welcome.authTitle")}</h2>
          <div className={f.methodWrap}>
            {last === "google" && <span className={f.lastUsed}>{t("welcome.lastUsed")}</span>}
            <Button variant="secondary" block onClick={handleGoogle} busy={pending}>
              {!pending && <GoogleG />}
              {pending ? t("welcome.redirecting") : t("welcome.google")}
            </Button>
          </div>
          <div className={f.methodWrap}>
            {last === "email" && <span className={f.lastUsed}>{t("welcome.lastUsed")}</span>}
            <Button block onClick={onEmail}>
              {t("welcome.email")}
            </Button>
          </div>
          {error && <ErrorText>{t("welcome.oauthError")}</ErrorText>}
          <p className={f.alt}>
            {t("welcome.firstTime")} <LinkButton onClick={onEmail}>{t("welcome.create")}</LinkButton>
          </p>
          <nav className={f.legal} aria-label={t("welcome.legalLabel")}>
            <Link href="/obchodne-podmienky">{t("welcome.terms")}</Link>
            <span aria-hidden="true">·</span>
            <Link href="/ochrana-sukromia">{t("welcome.privacy")}</Link>
          </nav>
        </div>
      </div>
    </main>
  );
}
