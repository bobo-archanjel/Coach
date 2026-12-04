"use client";

import { useEffect, useRef, useState } from "react";
import { useN } from "../../i18n";
import { Button, Card, Icon } from "../../ui";
import { Screen } from "../Screen";
import f from "../flow.module.css";
import { loadClientCodeAction } from "../actions";

const PREVIEW_CODE = "FP-8F3A1C6E92B04D57A1E3";

/** „Máš trénera?“ — vlastný kód klienta (rovnaký zdroj ako Profil v portáli) + kopírovanie. */
export function ClientCodeStep({
  progress,
  preview,
  onBack,
  onGo,
}: {
  progress: { index: number; total: number };
  preview?: boolean;
  onBack?: () => void;
  onGo: () => void;
}) {
  const t = useN();
  const [code, setCode] = useState<string | null>(preview ? PREVIEW_CODE : null);
  const [loading, setLoading] = useState(!preview);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (preview) return;
    let live = true;
    loadClientCodeAction()
      .then((r) => live && setCode(r.code))
      .catch(() => live && setCode(null))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [preview]);

  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  async function copy() {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      // clipboard API nedostupné (http, staré prehliadače) — záloha cez výber textu
      const el = document.getElementById("n-client-code");
      if (el) {
        const range = document.createRange();
        range.selectNodeContents(el);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
        document.execCommand("copy");
      }
    }
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  }

  return (
    <Screen
      title={t("coach.title")}
      sub={t("coach.sub")}
      progress={progress}
      onBack={onBack}
      actions={
        <>
          <Button block onClick={onGo}>
            {t("coach.go")}
          </Button>
          <p className={f.foot}>{t("coach.foot")}</p>
        </>
      }
    >
      <Card pad={20} className={f.codeCard}>
        <span className={f.codeLabel}>{t("coach.yourCode")}</span>
        {loading ? (
          <p className={f.codeValue} role="status">
            {t("coach.loading")}
          </p>
        ) : code ? (
          <p className={f.codeValue} id="n-client-code">
            {code}
          </p>
        ) : (
          <p className={f.hint} role="status">
            {t("coach.codeError")}
          </p>
        )}
        <Button variant="secondary" onClick={copy} disabled={!code}>
          <Icon name={copied ? "check" : "copy"} />
          {copied ? t("coach.copied") : t("coach.copy")}
        </Button>
        <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }} role="status" aria-live="polite">
          {copied ? t("coach.copied") : ""}
        </span>
      </Card>
    </Screen>
  );
}
