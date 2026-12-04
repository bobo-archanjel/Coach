"use client";

import { useTranslations } from "next-intl";
import { useActionState, useState, type FormEvent } from "react";
import { Badge, Button, NumberField, Select, TextField } from "../../ui";
import type { ActionState } from "@/app/dashboard/jedalnicky/jedalnicek/actions";
import { createMealPlan, generateMealPlanWithAi } from "../actions-ostatne";
import type { MealAiState } from "@/app/dashboard/jedalnicky/aiActions";
import { useLoadingMessage } from "@/app/components/useLoadingMessage";
import { EXCLUDED_TEXT_MAX } from "@/lib/ai/mealPlanValidation";
import type { MacroTargetLite, PlanListItem } from "../_data-ostatne/types";
import { useO } from "../_i18n-ostatne";
import { ClientPicker, Locked, PLink } from "./Common";
import o from "./o.module.css";

const initial: ActionState = { error: null };
const aiInitial: MealAiState = { error: null };

/** „Nový jedálniček“ — pre jedného alebo viacerých klientov (jeden koncept, ostatní sú príjemcovia). */
export function CreatePlanForm({ clients, defaultClientId }: { clients: { id: string; full_name: string }[]; defaultClientId?: string }) {
  const t = useTranslations("mealPlans.create");
  const [state, action, pending] = useActionState(createMealPlan, initial);
  const [selected, setSelected] = useState<string[]>(() => (defaultClientId ? [defaultClientId] : clients.length === 1 ? [clients[0].id] : []));
  const [missing, setMissing] = useState(false);

  if (clients.length === 0) return <p className={o.sub}>{t("noClients")}</p>;
  const count = selected.length;

  return (
    <form
      action={action}
      onSubmit={(e: FormEvent<HTMLFormElement>) => {
        if (count === 0) {
          e.preventDefault();
          setMissing(true);
        }
      }}
      aria-label={t("formLabel")}
      className={o.stack}
    >
      {!defaultClientId && <ClientPicker clients={clients} selected={selected} onChange={(ids) => (setSelected(ids), ids.length && setMissing(false))} name="client_id" invalid={missing} />}
      {defaultClientId && <input type="hidden" name="client_id" value={defaultClientId} />}
      <TextField label={t("formLabel")} name="name" placeholder={t("namePlaceholder")} required disabled={pending} />
      {count > 1 && <p className={o.muted}>{t("multiHint")}</p>}
      {missing && <p className={o.err}>{t("chooseClient")}</p>}
      {state.error && <p className={o.err}>{state.error}</p>}
      <div>
        <Button type="submit" busy={pending}>
          {pending ? t("creating") : count > 1 ? t("createFor", { count }) : t("create")}
        </Button>
      </div>
    </form>
  );
}

export interface AiClient {
  id: string;
  full_name: string;
  target: MacroTargetLite | null;
}

/** AI generátor jedálnička (jeden klient, koncept sa otvorí v builderi). Zamknutý podľa tarify. */
export function AiPlanForm({ clients, enabled, defaultClientId }: { clients: AiClient[]; enabled: boolean; defaultClientId?: string }) {
  const t = useTranslations("mealPlans.ai");
  const to = useO();
  const [state, action, pending] = useActionState(generateMealPlanWithAi, aiInitial);
  const msg = useLoadingMessage(pending, [t("msg1"), t("msg2"), t("msg3"), t("msg4"), t("msg5")]);
  const [clientId, setClientId] = useState(defaultClientId ?? (clients.length === 1 ? clients[0].id : ""));
  const [missing, setMissing] = useState(false);

  if (!enabled) return <Locked title={to("meal.aiLockedTitle")} text={to("meal.aiLockedText")} cta={to("meal.seePlans")} />;
  if (clients.length === 0) return <p className={o.sub}>{t("noClients")}</p>;

  const selected = clients.find((c) => c.id === clientId) ?? null;
  const noProfile = selected !== null && selected.target === null;

  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!clientId) {
          e.preventDefault();
          setMissing(true);
        }
      }}
      aria-label={t("formLabel")}
      className={o.stack}
    >
      <div className={`${o.fieldGrid} ${o.fieldGrid2}`}>
        <div className={o.span2}>
          <Select label={t("client")} name="client_id" value={clientId} onChange={(e) => (setClientId(e.target.value), setMissing(false))} disabled={pending || !!defaultClientId} error={missing ? t("chooseClient") : null}>
            <option value="" disabled>
              {t("chooseClientOption")}
            </option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.full_name}
              </option>
            ))}
          </Select>
        </div>
        <NumberField label={t("days")} name="days" defaultValue={3} required disabled={pending} />
        <Select label={t("mealsPerDay")} name="meals_per_day" defaultValue="4" disabled={pending}>
          {[3, 4, 5, 6].map((n) => (
            <option key={n} value={n}>
              {t("mealsOption", { count: n })}
            </option>
          ))}
        </Select>
        <Select label={t("diet")} name="diet" defaultValue="none" disabled={pending}>
          <option value="none">{t("dietNone")}</option>
          <option value="vegetarian">{t("dietVegetarian")}</option>
          <option value="vegan">{t("dietVegan")}</option>
          <option value="lactose_free">{t("dietLactoseFree")}</option>
          <option value="gluten_free">{t("dietGlutenFree")}</option>
        </Select>
        <Select label={t("repeat")} name="repeat" defaultValue="varied" disabled={pending}>
          <option value="varied">{t("repeatVaried")}</option>
          <option value="meal_prep">{t("repeatPrep")}</option>
        </Select>
        <div className={o.span2}>
          <TextField label={t("excluded")} name="excluded" maxLength={EXCLUDED_TEXT_MAX} placeholder={t("excludedPlaceholder")} disabled={pending} />
        </div>
      </div>
      {selected?.target && <p className={o.muted}>{t("target", { kcal: selected.target.kcal, protein: selected.target.protein, carbs: selected.target.carbs, fat: selected.target.fat })}</p>}
      {noProfile && selected && (
        <p className={`${o.notice} ${o.noticeWarn}`}>
          {t("noProfile", { name: selected.full_name })}{" "}
          <PLink to={`/novy/trener/klienti/${selected.id}`} className={o.link}>
            {t("setProfile")}
          </PLink>
        </p>
      )}
      <div className={o.actions}>
        <Button type="submit" busy={pending} disabled={noProfile}>
          {pending ? t("generating") : t("submit")}
        </Button>
        {pending && (
          <span className={o.sub} aria-live="polite">
            {msg ?? t("generating")}
          </span>
        )}
      </div>
      {state.error && <p className={o.err}>{state.error}</p>}
      {state.planId && !pending && (
        <div className={o.stack}>
          {state.warnings?.map((w, i) => (
            <p key={i} className={`${o.notice} ${o.noticeWarn}`}>
              {w}
            </p>
          ))}
          <PLink to={`/novy/trener/jedalnicky/jedalnicek/${state.planId}`} className={o.link}>
            {t("openDraft")}
          </PLink>
        </div>
      )}
    </form>
  );
}

/** Zoznam jedálničkov zoskupený podľa klienta. */
export function PlansList({ plans, showClient = true }: { plans: PlanListItem[]; showClient?: boolean }) {
  const to = useO();
  const dateFmt = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "numeric", year: "numeric" });
  if (plans.length === 0) return <p className={o.sub} style={{ padding: 20 }}>{to("meal.noPlans")}</p>;
  const groups = new Map<string, PlanListItem[]>();
  for (const p of plans) groups.set(p.clientId, [...(groups.get(p.clientId) ?? []), p]);
  return (
    <div>
      {[...groups.values()].map((g) => (
        <div key={g[0].clientId}>
          {showClient && (
            <div className={o.groupHead}>
              <span className={o.h3}>{g[0].clientName}</span>
              <span className={o.muted}>{g.length}</span>
            </div>
          )}
          <ul className={o.list}>
            {g.map((p) => (
              <li key={p.id}>
                <PLink to={`/novy/trener/jedalnicky/jedalnicek/${p.id}`} className={o.listRow}>
                  <span className={o.rowMain}>
                    <span className={o.rowTitle}>{p.name}</span>
                    <span className={o.rowMeta}>{dateFmt(p.createdAt)}</span>
                  </span>
                  <span className={o.rowEnd}>
                    <Badge tone={p.published ? "moss" : "amber"}>{p.published ? to("meal.published") : to("meal.draft")}</Badge>
                  </span>
                </PLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
