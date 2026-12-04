"use client";

import { useState, type FormEvent } from "react";
import { useN, type NovyKey } from "../../i18n";
import { Button, TextField } from "../../ui";
import { Screen } from "../Screen";
import f from "../flow.module.css";
import { saveNameAction } from "../actions";

/** „Ako sa voláš?“ (klient) / „Ako ťa uvidia klienti?“ (tréner) — jedno pole, profiles.full_name. */
export function NameStep({
  kind,
  initialName,
  progress,
  preview,
  onBack,
  onSkip,
  onDone,
}: {
  kind: "client" | "trainer";
  initialName: string;
  progress: { index: number; total: number };
  preview?: boolean;
  onBack?: () => void;
  onSkip: () => void;
  onDone: () => void;
}) {
  const t = useN();
  const [name, setName] = useState(initialName);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const titleKey: NovyKey = kind === "client" ? "client.name.title" : "trainer.name.title";
  const subKey: NovyKey = kind === "client" ? "client.name.sub" : "trainer.name.sub";

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setBusy(true);
    const res = preview ? { error: null } : await saveNameAction(name).catch(() => ({ error: "generic" as const }));
    setBusy(false);
    if (res.error) {
      setError(res.error === "required" ? t("name.required") : res.error === "tooLong" ? t("name.tooLong") : t("common.genericError"));
      return;
    }
    onDone();
  }

  return (
    <form noValidate onSubmit={submit}>
      <Screen
        title={t(titleKey)}
        sub={t(subKey)}
        progress={progress}
        onBack={onBack}
        onSkip={onSkip}
        actions={
          <Button type="submit" block busy={busy}>
            {t("common.continue")}
          </Button>
        }
      >
        <div className={f.fields}>
          <TextField
            id="n-name"
            label={t("name.label")}
            error={error}
            name="name"
            type="text"
            autoComplete="name"
            maxLength={120}
            placeholder={t("name.placeholder")}
            value={name}
            onChange={(e) => {
              setName(e.currentTarget.value);
              if (error) setError(null);
            }}
            autoFocus={!preview}
          />
        </div>
      </Screen>
    </form>
  );
}
