"use client";

import { useRef, useState, type FormEvent } from "react";
import { TurnstileScript, useTurnstile } from "@/app/components/Turnstile";
import { useN } from "../../i18n";
import { Button, LinkButton, TextField } from "../../ui";
import { Screen } from "../Screen";
import f from "../flow.module.css";
import { sendOtpAction } from "../actions";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function EmailStep({
  initialEmail,
  preview,
  onBack,
  onSent,
  onPassword,
}: {
  initialEmail: string;
  preview?: boolean;
  onBack: () => void;
  onSent: (email: string, cooldown: number) => void;
  onPassword: (email: string) => void;
}) {
  const t = useN();
  const inputRef = useRef<HTMLInputElement>(null);
  const hpRef = useRef<HTMLInputElement>(null);
  const turnstile = useTurnstile();
  const [email, setEmail] = useState(initialEmail);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function valid(): boolean {
    const ok = EMAIL_RE.test(email.trim());
    if (!ok) {
      setError(t("email.invalid"));
      inputRef.current?.focus();
    }
    return ok;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (!valid()) return;
    const value = email.trim();
    if (preview) {
      onSent(value, 60);
      return;
    }
    setBusy(true);
    // jednorazový token — po použití widget hneď vydá nový
    const captchaToken = turnstile.getToken();
    turnstile.reset();
    const res = await sendOtpAction(value, captchaToken, hpRef.current?.value ?? "").catch(() => ({
      error: t("common.genericError"),
      cooldown: 0,
    }));
    setBusy(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    onSent(value, res.cooldown);
  }

  const waitingCaptcha = !preview && !turnstile.ready && !busy;

  return (
    <form noValidate onSubmit={submit}>
      {!preview && <TurnstileScript />}
      <Screen
        title={t("email.title")}
        sub={t("email.sub")}
        onBack={onBack}
        actions={
          <>
            <Button type="submit" block busy={busy} disabled={waitingCaptcha || !email.trim()}>
              {busy ? t("email.sending") : t("email.send")}
            </Button>
            <div className={f.linkRow}>
              <LinkButton onClick={() => onPassword(email.trim())}>{t("email.hasPassword")}</LinkButton>
            </div>
          </>
        }
      >
        <div className={f.fields}>
            <TextField
              ref={inputRef}
              id="n-email"
              label={t("email.label")}
              error={error}
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder={t("email.placeholder")}
              value={email}
              onChange={(e) => {
                setEmail(e.currentTarget.value);
                if (error) setError(null);
              }}
              autoFocus={!preview}
            />
          <input ref={hpRef} type="text" name="hp" tabIndex={-1} autoComplete="off" aria-hidden="true" className={f.hp} />
          {!preview && <div ref={turnstile.containerRef} className={f.turnstile} />}
          {waitingCaptcha && email.trim() && <p className={f.hint}>{t("email.captchaWait")}</p>}
        </div>
      </Screen>
    </form>
  );
}

