"use client";

import { useState, type FormEvent } from "react";
import { addClientAction, addClientByCodeAction } from "@/app/dashboard/actions";
import { useN } from "../../i18n";
import { Button, ErrorText, NumberField, TextField } from "../../ui";
import { Screen } from "../Screen";
import f from "../flow.module.css";

/** Pridanie prvého klienta — pôvodné akcie: kód → addClientByCodeAction, ručne → addClientAction. */
export function FirstClientStep({
  progress,
  preview,
  onBack,
  onSkip,
  onDone,
}: {
  progress: { index: number; total: number };
  preview?: boolean;
  onBack?: () => void;
  onSkip: () => void;
  onDone: () => void;
}) {
  const t = useN();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [age, setAge] = useState("");
  const [weight, setWeight] = useState("");
  const [height, setHeight] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const num = (v: string) => v.trim().replace(",", ".");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    const hasCode = code.trim() !== "";
    const hasManual = name.trim() !== "";
    if (!hasCode && !hasManual) return setError(t("first.empty"));
    if (hasCode && hasManual) return setError(t("first.errorBoth"));
    setBusy(true);
    let message: string | null = null;
    if (!preview) {
      const fd = new FormData();
      if (hasCode) {
        fd.set("code", code.trim().toUpperCase().replace(/\s+/g, ""));
        message = (await addClientByCodeAction({ error: null, addedName: null }, fd).catch(() => ({ error: t("common.genericError") }))).error;
      } else {
        fd.set("full_name", name.trim());
        fd.set("goal", goal.trim());
        fd.set("age", num(age));
        fd.set("weight_kg", num(weight));
        fd.set("height_cm", num(height));
        message = (await addClientAction({ error: null }, fd).catch(() => ({ error: t("common.genericError") }))).error;
      }
    }
    setBusy(false);
    if (message) return setError(message);
    onDone();
  }

  return (
    <form noValidate onSubmit={submit}>
      <Screen
        title={t("first.title")}
        sub={t("first.sub")}
        progress={progress}
        onBack={onBack}
        onSkip={onSkip}
        actions={
          <Button type="submit" block busy={busy}>
            {busy ? t("first.adding") : t("first.cta")}
          </Button>
        }
      >
        <div className={f.fields}>
          <TextField
            id="n-fc-code"
            label={t("first.codeLabel")}
            type="text"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder={t("first.codePlaceholder")}
            value={code}
            onChange={(e) => setCode(e.currentTarget.value)}
          />
          <div className={f.divider} aria-hidden="true">
            {t("first.or")}
          </div>
          <TextField id="n-fc-name" label={t("first.name")} type="text" autoComplete="off" maxLength={120} value={name} onChange={(e) => setName(e.currentTarget.value)} />
          <TextField id="n-fc-goal" label={t("first.goal")} type="text" autoComplete="off" maxLength={200} placeholder={t("first.goalPlaceholder")} value={goal} onChange={(e) => setGoal(e.currentTarget.value)} />
          <div className={f.fieldRow3}>
            <NumberField id="n-fc-age" label={t("first.age")} value={age} onChange={(e) => setAge(e.currentTarget.value)} />
            <NumberField id="n-fc-weight" label={t("first.weight")} decimal value={weight} onChange={(e) => setWeight(e.currentTarget.value)} />
            <NumberField id="n-fc-height" label={t("first.height")} decimal value={height} onChange={(e) => setHeight(e.currentTarget.value)} />
          </div>
          {error && <ErrorText>{error}</ErrorText>}
        </div>
      </Screen>
    </form>
  );
}
