"use client";

import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { Button, ErrorText, NumberField, Select, useToast } from "../../../ui";
import { useBilling } from "@/app/dashboard/BillingContext";
import { generateAiPlanForClientAction, type AiPlanForClientResult, type AiPlanParams } from "@/app/dashboard/treningy/actions";
import { DAY_CATEGORIES, isSingleDayFocus, type PlanFocus } from "@/lib/ai/planCategories";
import { defaultFocusForSex } from "@/lib/ai/planClientContext";
import { useLoadingMessage } from "@/app/components/useLoadingMessage";
import { generatePlanWithAi } from "../actions";
import { useTr, useTrN } from "../_i18n";
import { ClientPicker } from "./ClientPicker";
import { XIcon } from "./icons";
import type { ClientOption } from "./types";
import s from "./forms.module.css";

type FocusChoice = PlanFocus | "auto";
type BatchItem = AiPlanForClientResult & { clientId: string; name: string };
type Batch = { total: number; kept: number; current: number | null; currentName: string | null; items: BatchItem[]; params: AiPlanParams };

const planHref = (id: string) => `/novy/trener/treningy/${id}`;

/** AI generátor plánu (tarifa PRO+, rovnaké pravidlá ako v pôvodnej appke) vrátane „Zamerania“. */
export function AiPlanForm({ clients, preview, onCancel }: { clients: ClientOption[]; preview: boolean; onCancel: () => void }) {
  const t = useTr();
  const tn = useTrN();
  const toast = useToast();
  const billing = useBilling();
  const [state, action, singlePending] = useActionState(generatePlanWithAi, { error: null });
  const loading = useLoadingMessage(singlePending, [t("tr.ai.msg1"), t("tr.ai.msg2"), t("tr.ai.msg3"), t("tr.ai.msg4")]);
  const [batchPending, startBatch] = useTransition();
  const [selected, setSelected] = useState<string[]>(() => (clients.length === 1 ? [clients[0].id] : []));
  const [missing, setMissing] = useState(false);
  const [focus, setFocus] = useState<FocusChoice>(() => (clients.length === 1 ? defaultFocusForSex(clients[0].sex) : "vyvazene"));
  const [touched, setTouched] = useState(false);
  const [batch, setBatch] = useState<Batch | null>(null);
  const pending = singlePending || batchPending;
  const multi = selected.length > 1;
  const singleDay = focus !== "auto" && isSingleDayFocus(focus);

  if (!billing.features.aiPlanGenerator) {
    return (
      <div className={s.locked} role="note">
        <XIcon name="lock" size={18} />
        <div>
          <b>{t("tr.ai.lockedTitle")}</b>
          <p>{t("tr.ai.lockedText")}</p>
          <Link href="/novy/trener/predplatne">{t("tr.ai.lockedLink")}</Link>
        </div>
      </div>
    );
  }
  if (clients.length === 0) return <p className={s.hint}>{t("tr.create.noClients")}</p>;

  const nameOf = (id: string) => clients.find((c) => c.id === id)?.full_name ?? t("tr.ai.clientFallback");

  function onSelection(ids: string[]) {
    setSelected(ids);
    if (ids.length > 0) setMissing(false);
    if (touched && !(focus === "auto" && ids.length <= 1)) return;
    if (ids.length > 1) setFocus("auto");
    else setFocus(defaultFocusForSex(clients.find((c) => c.id === ids[0])?.sex ?? null));
  }

  function runBatch(ids: string[], params: AiPlanParams, kept: BatchItem[] = []) {
    setBatch({ total: ids.length, kept: kept.length, current: 0, currentName: nameOf(ids[0]), items: kept, params });
    startBatch(async () => {
      const items = [...kept];
      for (let i = 0; i < ids.length; i++) {
        setBatch((b) => b && { ...b, current: i, currentName: nameOf(ids[i]) });
        let res: AiPlanForClientResult;
        try {
          res = await generateAiPlanForClientAction(params, ids[i]);
        } catch {
          res = { error: t("tr.ai.connectionFailed"), planId: null, warnings: [] };
        }
        items.push({ ...res, clientId: ids[i], name: nameOf(ids[i]) });
        setBatch((b) => b && { ...b, items: [...items] });
      }
      setBatch((b) => b && { ...b, current: null, currentName: null });
    });
  }

  const running = batch !== null && batch.current !== null;
  const failed = batch && !running ? batch.items.filter((i) => !i.planId) : [];
  const ok = batch ? batch.items.filter((i) => i.planId).length : 0;
  const count = selected.length;
  const submitLabel = multi ? tn(singleDay ? "tr.ai.submitMultiDay" : "tr.ai.submitMultiPlan", count) : singleDay ? t("tr.ai.submitDay") : t("tr.ai.submitPlan");

  return (
    <form
      action={action}
      className={s.form}
      aria-label={t("tr.ai.formLabel")}
      onSubmit={(e) => {
        if (preview) {
          e.preventDefault();
          return toast(t("tr.previewNote"));
        }
        if (selected.length === 0) {
          e.preventDefault();
          return setMissing(true);
        }
        if (!multi) return;
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        runBatch(selected, {
          goal: String(fd.get("goal") ?? ""),
          experience: String(fd.get("experience") ?? ""),
          equipment: String(fd.get("equipment") ?? ""),
          focus: String(fd.get("focus") ?? "vyvazene"),
          daysPerWeek: fd.get("days_per_week") ? Number(fd.get("days_per_week")) : null,
        });
      }}
    >
      <ClientPicker clients={clients} selected={selected} onChange={onSelection} invalid={missing} disabled={pending} />
      <div className={s.grid2}>
        <Select label={t("tr.ai.goal")} name="goal" required defaultValue="" disabled={pending}>
          <option value="" disabled>
            {t("tr.ai.choose")}
          </option>
          <option value="chudnutie">{t("tr.ai.goalLose")}</option>
          <option value="hypertrofia">{t("tr.ai.goalHypertrophy")}</option>
          <option value="sila">{t("tr.ai.goalStrength")}</option>
          <option value="kondicia">{t("tr.ai.goalFitness")}</option>
        </Select>
        <Select label={t("tr.ai.experience")} name="experience" required defaultValue="" disabled={pending}>
          <option value="" disabled>
            {t("tr.ai.choose")}
          </option>
          {(["zaciatocnik", "stredne_pokrocily", "pokrocily"] as const).map((x) => (
            <option key={x} value={x}>
              {t(`tr.lbl.experience.${x}`)}
            </option>
          ))}
        </Select>
        <Select label={t("tr.ai.equipment")} name="equipment" required defaultValue="" disabled={pending}>
          <option value="" disabled>
            {t("tr.ai.choose")}
          </option>
          <option value="plna_posilnovna">{t("tr.ai.equipmentGym")}</option>
          <option value="domace_vybavenie">{t("tr.ai.equipmentHome")}</option>
          <option value="len_telo">{t("tr.ai.equipmentBody")}</option>
        </Select>
        <Select
          label={t("tr.ai.focus")}
          name="focus"
          value={focus}
          disabled={pending}
          onChange={(e) => {
            setFocus(e.target.value as FocusChoice);
            setTouched(true);
          }}
        >
          <optgroup label={t("tr.ai.wholePlan")}>
            {multi && <option value="auto">{t("tr.ai.bySex")}</option>}
            {(["vyvazene", "horna", "dolna"] as const).map((x) => (
              <option key={x} value={x}>
                {t(`tr.lbl.wholeFocus.${x}`)}
              </option>
            ))}
          </optgroup>
          <optgroup label={t("tr.ai.oneDay")}>
            {DAY_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {t(`tr.lbl.dayCategory.${cat}`)}
              </option>
            ))}
          </optgroup>
        </Select>
        {!singleDay && <NumberField label={t("tr.ai.daysAria")} name="days_per_week" required disabled={pending} placeholder="3" unit={t("tr.ai.daysUnit")} />}
      </div>
      <p className={s.hint}>
        {singleDay ? t("tr.ai.howDay", { category: t(`tr.lbl.dayCategory.${focus as (typeof DAY_CATEGORIES)[number]}`) }) : t("tr.ai.howPlan")} {t("tr.ai.howMulti")}
      </p>
      {missing && <ErrorText>{t("tr.ai.chooseClient")}</ErrorText>}
      {state.error && <ErrorText>{state.error}</ErrorText>}
      {singlePending && (
        <p className={s.result} role="status">
          {loading ?? t("tr.ai.generating")}
        </p>
      )}
      {state.planId && (
        <div className={s.result}>
          {state.warnings?.map((w, i) => (
            <span key={i} className={s.warn}>
              {w}
            </span>
          ))}
          <Link href={planHref(state.planId)}>{t("tr.ai.openDraft")}</Link>
        </div>
      )}
      {batch && (
        <div className={s.result} aria-live="polite">
          {running ? (
            <>
              <span>
                {t("tr.ai.generatingProgress", { current: batch.current! + 1, total: batch.total })} <b>{batch.currentName}</b>
              </span>
              <div className={s.progress} role="progressbar" aria-label={t("tr.ai.progressLabel")} aria-valuemin={0} aria-valuemax={batch.total} aria-valuenow={batch.items.length - batch.kept}>
                <span style={{ width: `${((batch.items.length - batch.kept) / batch.total) * 100}%` }} />
              </div>
            </>
          ) : (
            <span>
              {tn("tr.ai.batchDone", batch.items.length, { succeeded: ok })}
              {failed.length > 0 ? tn("tr.ai.batchFailed", failed.length) : ""}.
            </span>
          )}
          <ul className={s.batchList}>
            {batch.items.map((it) => (
              <li key={it.clientId} className={s.batchItem}>
                <span className={it.planId ? undefined : s.fail}>
                  {it.planId ? "✓" : "✕"} {it.name}
                </span>
                {it.planId ? <Link href={planHref(it.planId)}>{t("tr.ai.openDraft")}</Link> : <span className={s.fail}>{it.error}</span>}
              </li>
            ))}
          </ul>
          {!running && failed.length > 0 && (
            <Button
              variant="secondary"
              size="sm"
              disabled={pending}
              onClick={() =>
                runBatch(
                  failed.map((i) => i.clientId),
                  batch.params,
                  batch.items.filter((i) => i.planId),
                )
              }
            >
              {t("tr.ai.retry", { count: failed.length })}
            </Button>
          )}
        </div>
      )}
      <div className={s.actions}>
        <Button variant="ghost" size="sm" onClick={onCancel} disabled={pending}>
          {t("tr.cancel")}
        </Button>
        <Button size="sm" type="submit" busy={pending}>
          {running ? t("tr.ai.generatingProgress", { current: batch.current! + 1, total: batch.total }) : singlePending ? t("tr.ai.generating") : submitLabel}
        </Button>
      </div>
    </form>
  );
}
