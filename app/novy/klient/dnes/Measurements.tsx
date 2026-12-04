"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { BodyMetricEntry } from "@/lib/dashboard/bodyMetrics";
import { addOwnBodyMetricAction } from "@/app/portal/actions";
import { Button, Card, useToast } from "../../ui";
import { SectionHead } from "../_ui/kui";
import { useK } from "../i18n";
import { WeightTrend } from "./WeightTrend";
import s from "./dnes.module.css";
import k from "../_ui/kui.module.css";

const FIELDS = [
  ["weight_kg", "body.weight", "kg"],
  ["waist_cm", "body.waist", "cm"],
  ["chest_cm", "body.chest", "cm"],
  ["hips_cm", "body.hips", "cm"],
  ["arm_cm", "body.arm", "cm"],
  ["thigh_cm", "body.thigh", "cm"],
] as const;

export function Measurements({ today, history, preview }: { today: string; history: BodyMetricEntry[]; preview: boolean }) {
  const t = useK();
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (preview) {
      toast(t("common.previewNoSave"));
      setOpen(false);
      return;
    }
    const fd = new FormData(e.currentTarget);
    fd.set("measured_on", today);
    for (const [key] of FIELDS) {
      const v = String(fd.get(key) ?? "").replace(",", ".");
      fd.set(key, v);
    }
    start(async () => {
      const res = await addOwnBodyMetricAction({ error: null }, fd);
      if (res.error) setError(res.error);
      else {
        setError(null);
        setOpen(false);
        router.refresh();
      }
    });
  }

  return (
    <Card pad={20}>
      <SectionHead
        title={t("body.title")}
        sub={t("body.sub")}
        action={
          <Button variant="secondary" size="sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {open ? t("common.close") : t("body.add")}
          </Button>
        }
      />
      {open && (
        <form onSubmit={submit} className={s.form}>
          {FIELDS.map(([name, key, unit], i) => (
            <label key={name} className={`${s.fieldLabel} ${i === 0 ? s.formWide : ""}`}>
              {t(key)} ({unit})
              <input className={k.field} name={name} inputMode="decimal" autoComplete="off" />
            </label>
          ))}
          {error && (
            <p className={`${s.formWide}`} role="alert" style={{ color: "var(--error)", fontSize: 14 }}>
              {error}
            </p>
          )}
          <div className={s.formWide}>
            <Button type="submit" block busy={pending}>
              {t("body.save")}
            </Button>
          </div>
        </form>
      )}
      <WeightTrend history={history} />
    </Card>
  );
}
