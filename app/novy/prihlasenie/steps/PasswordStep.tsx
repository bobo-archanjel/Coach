"use client";

import Link from "next/link";
import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { TurnstileScript, useTurnstile } from "@/app/components/Turnstile";
import { loginAction, type LoginState } from "@/app/prihlasenie/actions";
import { useN } from "../../i18n";
import { Button, Icon, LinkButton, TextField } from "../../ui";
import { Screen } from "../Screen";
import f from "../flow.module.css";

const initial: LoginState = { error: null, redirectTo: null };

/** Prihlásenie heslom — pôvodný `loginAction` (lockout, CAPTCHA, generická chyba). */
export function PasswordStep({
  email: initialEmail,
  preview,
  onBack,
  onUseCode,
  onSignedIn,
  onNeedsCode,
}: {
  email: string;
  preview?: boolean;
  onBack: () => void;
  onUseCode: (email: string) => void;
  onSignedIn: (redirectTo: string) => void;
  onNeedsCode: (email: string) => void;
}) {
  const t = useN();
  const turnstile = useTurnstile();
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const hpRef = useRef<HTMLInputElement>(null);
  const [state, formAction, pending] = useActionState(loginAction, initial);

  useEffect(() => {
    if (state.redirectTo) onSignedIn(state.redirectTo);
    else if (state.needsCode && state.email) onNeedsCode(state.email);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  function submit(e: FormEvent) {
    e.preventDefault();
    setLocalError(null);
    if (!email.trim() || !password) {
      setLocalError(t("password.invalid"));
      return;
    }
    if (preview) return;
    const fd = new FormData();
    fd.set("email", email.trim());
    fd.set("password", password);
    fd.set("hp", hpRef.current?.value ?? "");
    fd.set("turnstile_token", turnstile.getToken());
    turnstile.reset();
    startTransition(() => formAction(fd));
  }

  const error = localError ?? state.error;
  const waitingCaptcha = !preview && !turnstile.ready && !pending;

  return (
    <form noValidate onSubmit={submit}>
      {!preview && <TurnstileScript />}
      <Screen
        title={t("password.title")}
        sub={initialEmail ? t("password.sub", { email: initialEmail }) : undefined}
        onBack={onBack}
        actions={
          <>
            <Button type="submit" block busy={pending} disabled={waitingCaptcha}>
              {pending ? t("password.submitting") : t("password.submit")}
            </Button>
            <div className={f.linkRow}>
              <Link href="/prihlasenie" className={f.textLink}>
                {t("password.forgot")}
              </Link>
              <LinkButton onClick={() => onUseCode(email.trim())}>{t("password.useCode")}</LinkButton>
            </div>
          </>
        }
      >
        <div className={f.fields}>
          {!initialEmail && (
            <TextField
              id="n-pw-email"
              label={t("email.label")}
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              placeholder={t("email.placeholder")}
              value={email}
              onChange={(e) => setEmail(e.currentTarget.value)}
            />
          )}
          <TextField
            id="n-password"
            label={t("password.label")}
            error={error}
            name="password"
            type={show ? "text" : "password"}
            autoComplete="current-password"
            value={password}
            onChange={(e) => {
              setPassword(e.currentTarget.value);
              if (localError) setLocalError(null);
            }}
            autoFocus={!preview && Boolean(initialEmail)}
            end={
              <Button variant="ghost" size="sm" iconOnly onClick={() => setShow((v) => !v)} aria-label={show ? t("password.hide") : t("password.show")} aria-pressed={show}>
                <Icon name={show ? "eyeOff" : "eye"} />
              </Button>
            }
          />
          <input ref={hpRef} type="text" name="hp" tabIndex={-1} autoComplete="off" aria-hidden="true" className={f.hp} />
          {!preview && <div ref={turnstile.containerRef} className={f.turnstile} />}
          {waitingCaptcha && <p className={f.hint}>{t("email.captchaWait")}</p>}
        </div>
      </Screen>
    </form>
  );
}
