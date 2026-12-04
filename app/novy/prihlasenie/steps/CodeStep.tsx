"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { verifySignupCodeAction } from "@/app/prihlasenie/actions";
import { isCompleteSignupCode, normalizeSignupCode, SIGNUP_CODE_LENGTH } from "@/lib/auth/signupCode";
import { TurnstileScript, useTurnstile } from "@/app/components/Turnstile";
import { useN } from "../../i18n";
import { Button, LinkButton, TextField } from "../../ui";
import { Screen } from "../Screen";
import f from "../flow.module.css";
import { nextStepAction, sendOtpAction, type NextStepState } from "../actions";

export function CodeStep({
  email,
  initialCooldown,
  autoSend,
  preview,
  onBack,
  onVerified,
}: {
  email: string;
  initialCooldown: number;
  /** kód ešte neodišiel (napr. heslo správne, ale e-mail neoverený) — pošle sa po mounte */
  autoSend?: boolean;
  preview?: boolean;
  onBack: () => void;
  onVerified: (next: NextStepState) => void;
}) {
  const t = useN();
  const inputRef = useRef<HTMLInputElement>(null);
  const lastSubmitted = useRef<string | null>(null);
  // nenápadný widget: „Poslať kód znova“ potrebuje čerstvý jednorazový token
  const turnstile = useTurnstile({ invisible: true });
  const [code, setCode] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const [cooldown, setCooldown] = useState(initialCooldown);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

  async function submit(value: string) {
    if (status !== "idle") return;
    if (!isCompleteSignupCode(value)) {
      setError(t("code.incomplete"));
      inputRef.current?.focus();
      return;
    }
    lastSubmitted.current = value;
    setError(null);
    setResent(false);
    setStatus("loading");
    if (preview) {
      // DEV náhľad bez servera: kód 123456 je správny
      await new Promise((r) => setTimeout(r, 300));
      if (value !== "123456") {
        setStatus("idle");
        setError(t("common.genericError"));
        return;
      }
      setStatus("done");
      onVerified({ step: "role", redirectTo: "/dashboard", clientAllowed: true, fullName: "" });
      return;
    }
    const res = await verifySignupCodeAction(email, value).catch(() => ({ error: t("common.genericError"), redirectTo: null }));
    if (res.error || res.redirectTo === null) {
      setStatus("idle");
      setError(res.error ?? t("common.genericError"));
      requestAnimationFrame(() => inputRef.current?.select());
      return;
    }
    const next = await nextStepAction().catch(() => ({ step: "go", redirectTo: res.redirectTo, clientAllowed: false, fullName: "" }) as NextStepState);
    setStatus("done");
    onVerified(next);
  }

  function handleChange(raw: string) {
    const next = normalizeSignupCode(raw);
    setCode(next);
    if (error && next.length < SIGNUP_CODE_LENGTH) setError(null);
    // odoslanie hneď po 6. číslici; ten istý zlý kód sa neposiela dookola
    if (isCompleteSignupCode(next) && next !== lastSubmitted.current) void submit(next);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void submit(code);
  }

  async function resend() {
    if (cooldown > 0 || resending) return;
    setResending(true);
    setError(null);
    setResent(false);
    const token = preview ? "" : await turnstile.waitForToken();
    turnstile.reset();
    const res = preview
      ? { error: null, cooldown: 60 }
      : await sendOtpAction(email, token, "").catch(() => ({ error: t("common.genericError"), cooldown: 0 }));
    setResending(false);
    setCooldown(res.cooldown);
    if (res.error) {
      setError(res.error);
      return;
    }
    setResent(true);
    setCode("");
    lastSubmitted.current = null;
    inputRef.current?.focus();
  }

  const autoSent = useRef(false);
  useEffect(() => {
    if (!autoSend || autoSent.current) return;
    autoSent.current = true;
    void resend();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSend]);

  const busy = status !== "idle";

  return (
    <form noValidate onSubmit={handleSubmit}>
      {!preview && <TurnstileScript />}
      <Screen
        title={t("code.title")}
        sub={t("code.sub")}
        onBack={onBack}
        actions={
          <>
            <Button type="submit" block busy={status === "loading"} disabled={busy || code.length < SIGNUP_CODE_LENGTH}>
              {status === "loading" ? t("code.verifying") : status === "done" ? t("code.verified") : t("code.verify")}
            </Button>
            <div className={f.linkRow}>
              <LinkButton onClick={resend} disabled={cooldown > 0 || resending || busy}>
                {cooldown > 0 ? t("code.resendIn", { seconds: cooldown }) : t("code.resend")}
              </LinkButton>
              <LinkButton onClick={onBack} disabled={busy}>
                {t("code.changeEmail")}
              </LinkButton>
            </div>
          </>
        }
      >
        <div className={f.fields}>
            <TextField
              ref={inputRef}
              id="n-code"
              label={t("code.label")}
              error={error}
              hint={t("code.sentTo", { email })}
              name="code"
              className={f.code}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={SIGNUP_CODE_LENGTH + 6}
              placeholder={t("code.placeholder")}
              value={code}
              disabled={busy}
              onChange={(e) => handleChange(e.currentTarget.value)}
              autoFocus={!preview}
            />
          {resent && !error && (
            <p className={f.status} role="status">
              {t("code.resent")}
            </p>
          )}
          <div ref={turnstile.containerRef} className={f.turnstile} style={{ minHeight: 0 }} />
        </div>
      </Screen>
    </form>
  );
}
