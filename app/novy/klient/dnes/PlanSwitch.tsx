"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { PortalPlanChoice } from "@/lib/portal/types";
import { chooseActivePlanAction } from "@/app/portal/trening/actions";
import { clearWorkoutStarted } from "@/app/portal/workoutSession";
import { Button, ChoiceTile, Sheet, Badge, useToast } from "../../ui";
import { useK } from "../i18n";
import s from "./dnes.module.css";

export function PlanSwitch({ choice, preview }: { choice: PortalPlanChoice; preview: boolean }) {
  const t = useK();
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (choice.plans.length < 2) return null;

  function pick(id: string) {
    if (id === choice.activePlanId) return setOpen(false);
    if (preview) {
      toast(t("common.previewNoSave"));
      return setOpen(false);
    }
    start(async () => {
      const res = await chooseActivePlanAction(id);
      if (res.error) return setError(res.error);
      clearWorkoutStarted();
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)} aria-haspopup="dialog">
        {t("today.changePlan")}
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title={t("today.changePlanTitle")} closeLabel={t("common.close")}>
        <div className={s.planList} role="radiogroup" aria-label={t("today.changePlanTitle")}>
          {choice.plans.map((p) => (
            <ChoiceTile
              key={p.id}
              selected={p.id === choice.activePlanId}
              onSelect={() => pick(p.id)}
              disabled={pending}
              title={p.name}
              description={t("today.planDays", { count: p.dayCount })}
              trailing={p.done ? <Badge tone="moss">{t("today.planDone")}</Badge> : undefined}
            />
          ))}
        </div>
        {error && <p role="alert" style={{ color: "var(--error)", fontSize: 14, marginTop: 12 }}>{error}</p>}
      </Sheet>
    </>
  );
}
