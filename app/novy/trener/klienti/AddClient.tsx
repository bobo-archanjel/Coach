"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { addClientAction, addClientByCodeAction, type AddByCodeState, type AddClientState } from "@/app/dashboard/actions";
import { useBilling } from "@/app/dashboard/BillingContext";
import { Button, Card, Dialog, ErrorText, NumberField, Tabs, TextField } from "../../ui";
import { useTT } from "../_i18n";
import s from "./klienti.module.css";

const CODE_PREFIX = "FP-";
const CODE_BODY_LEN = 20;
const initialManual: AddClientState = { error: null };
const initialCode: AddByCodeState = { error: null, addedName: null };

/** „Nový klient“: kódom (klient už má účet) alebo ručne. Rovnaké server actions ako pôvodný AddClientForm. */
export function AddClient({ autoOpen }: { autoOpen?: boolean }) {
  const t = useTT();
  const router = useRouter();
  const billing = useBilling();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"code" | "manual">("code");
  const [code, setCode] = useState("");
  const [manualState, manualAction, manualPending] = useActionState(addClientAction, initialManual);
  const [codeState, codeAction, codePending] = useActionState(addClientByCodeAction, initialCode);
  const wasPending = useRef(false);

  useEffect(() => {
    if (autoOpen) setOpen(true);
  }, [autoOpen]);

  useEffect(() => {
    if (wasPending.current && !manualPending && !manualState.error) {
      setOpen(false);
      router.refresh();
    }
    wasPending.current = manualPending;
  }, [manualPending, manualState.error, router]);

  useEffect(() => {
    if (codeState.addedName) {
      setCode("");
      router.refresh();
    }
  }, [codeState.addedName, router]);

  if (!billing.canAddClient) {
    return (
      <Card pad={16} className={s.limit}>
        <b>{t("klienti.limit.title")}</b>
        <span>{t("klienti.limit.text")}</span>
        <Link href="/novy/trener/predplatne" className={s.limitCta}>
          {t("klienti.limit.cta")}
        </Link>
      </Card>
    );
  }

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        {t("klienti.new")}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t("klienti.add.title")} closeLabel={t("common.close")}>
        <Tabs
          variant="segmented"
          label={t("klienti.add.modeLabel")}
          value={mode}
          onChange={setMode}
          items={[
            { value: "code", label: t("klienti.add.hasAccount") },
            { value: "manual", label: t("klienti.add.noAccount") },
          ]}
        />
        {mode === "code" ? (
          <form key="code" action={codeAction} className={s.form}>
            <TextField
              name="code"
              label={t("klienti.add.code")}
              hint={code.length > 0 ? t("klienti.add.codeCount", { count: Math.max(0, code.length - CODE_PREFIX.length), total: CODE_BODY_LEN }) : t("klienti.add.codeHint")}
              value={code}
              onChange={(e) => setCode(e.currentTarget.value.toUpperCase().replace(/\s+/g, ""))}
              placeholder="FP-XXXXXXXXXXXXXXXXXXXX"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              required
              disabled={codePending}
            />
            {codeState.error && <ErrorText>{codeState.error}</ErrorText>}
            {codeState.addedName && !codeState.error && (
              <p className={s.ok} role="status">
                {t("klienti.add.added", { name: codeState.addedName })}
              </p>
            )}
            <Button type="submit" busy={codePending}>
              {codePending ? t("klienti.add.adding") : t("klienti.add.submitCode")}
            </Button>
          </form>
        ) : (
          <form key="manual" action={manualAction} className={s.form}>
            <p className={s.hint}>{t("klienti.add.manualHint")}</p>
            <TextField name="full_name" label={t("klienti.add.fullName")} required disabled={manualPending} />
            <TextField name="goal" label={t("klienti.add.goal")} disabled={manualPending} />
            <div className={s.row3}>
              <NumberField name="age" label={t("klienti.add.age")} min={10} max={119} disabled={manualPending} />
              <NumberField name="weight_kg" label={t("klienti.add.weight")} unit="kg" decimal min={20} step="0.1" disabled={manualPending} />
              <NumberField name="height_cm" label={t("klienti.add.height")} unit="cm" decimal min={80} step="0.1" disabled={manualPending} />
            </div>
            {manualState.error && <ErrorText>{manualState.error}</ErrorText>}
            <Button type="submit" busy={manualPending}>
              {t("klienti.add.create")}
            </Button>
          </form>
        )}
      </Dialog>
    </>
  );
}
