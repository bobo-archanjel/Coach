"use client";

import { useState } from "react";
import { LIMITS } from "@/lib/publicPage/profile";
import { useN, type NovyKey } from "../../i18n";
import { Button, ChoiceTile, ErrorText } from "../../ui";
import { Screen } from "../Screen";
import f from "../flow.module.css";
import { saveSpecializationsAction } from "../actions";

const ITEM_KEYS: NovyKey[] = ["spec.i1", "spec.i2", "spec.i3", "spec.i4", "spec.i5", "spec.i6", "spec.i7", "spec.i8", "spec.i9", "spec.i10"];

/** „Kde a čo trénuješ?“ — špecializácie na verejnú stránku (nezverejnená, kým ju tréner nezapne). */
export function SpecStep({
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
  const [picked, setPicked] = useState<NovyKey[]>(preview ? ["spec.i2", "spec.i3"] : []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const max = LIMITS.specializations;

  function toggle(key: NovyKey) {
    setError(null);
    setPicked((cur) => {
      if (cur.includes(key)) return cur.filter((k) => k !== key);
      if (cur.length >= max) {
        setError(t("spec.errorMax", { max }));
        return cur;
      }
      return [...cur, key];
    });
  }

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = preview ? { error: null } : await saveSpecializationsAction(picked.map((k) => t(k))).catch(() => ({ error: "generic" as const }));
    setBusy(false);
    if (res.error) {
      setError(res.error === "max" ? t("spec.errorMax", { max }) : t("common.genericError"));
      return;
    }
    onDone();
  }

  return (
    <Screen
      title={t("spec.title")}
      sub={t("spec.sub")}
      progress={progress}
      onBack={onBack}
      onSkip={onSkip}
      actions={
        <Button block onClick={submit} busy={busy}>
          {t("common.continue")}
        </Button>
      }
    >
      <div className={f.fields}>
        <div className={f.fieldGroup} role="group" aria-labelledby="n-spec-label">
          <span className={f.groupLabel} id="n-spec-label">
            {t("spec.label")}
          </span>
          <div className={f.chips}>
            {ITEM_KEYS.map((key) => (
              <ChoiceTile key={key} mode="multi" compact selected={picked.includes(key)} onSelect={() => toggle(key)} title={t(key)} />
            ))}
          </div>
          <p className={f.hint}>{t("spec.hint", { max })}</p>
        </div>
        {error && <ErrorText>{error}</ErrorText>}
      </div>
    </Screen>
  );
}
