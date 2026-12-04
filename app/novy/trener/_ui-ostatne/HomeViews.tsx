"use client";

import { Card, PageHeader } from "../../ui";
import type { JedalnickyHome } from "../_data-ostatne/jedalnicky";
import type { PlanListItem } from "../_data-ostatne/types";
import { useO } from "../_i18n-ostatne";
import { SubNav } from "./Common";
import { AiPlanForm, CreatePlanForm, PlansList } from "./PlanForms";
import o from "./o.module.css";

export function MealSubNav({ active, recipesEnabled = true }: { active: "plans" | "recipes"; recipesEnabled?: boolean }) {
  const to = useO();
  void recipesEnabled;
  return (
    <SubNav
      label={to("meal.listTitle")}
      active={active}
      items={[
        { key: "plans", href: "/novy/trener/jedalnicky", label: to("meal.tabPlans") },
        { key: "recipes", href: "/novy/trener/jedalnicky/recepty", label: to("meal.tabRecipes") },
      ]}
    />
  );
}

/** /novy/trener/jedalnicky — všetky jedálničky podľa klienta, nový jedálniček a AI generátor. */
export function MealHomeView({ data }: { data: JedalnickyHome }) {
  const to = useO();
  const t = (k: Parameters<typeof to>[0]) => to(k);
  return (
    <div className={o.page}>
      <PageHeader title={t("meal.listTitle")} meta={t("meal.listSub")} />
      <MealSubNav active="plans" />
      <div className={`${o.cols} ${o.cols2}`} style={{ alignItems: "start" }}>
        <Card>
          <h2 className={o.h2} style={{ marginBottom: 16 }}>
            {t("meal.newPlan")}
          </h2>
          <CreatePlanForm clients={data.clients} />
        </Card>
        <Card>
          <h2 className={o.h2} style={{ marginBottom: 16 }}>
            AI
          </h2>
          <AiPlanForm clients={data.clients} enabled={data.aiEnabled} />
        </Card>
      </div>
      <Card pad={0}>
        <div className={o.groupHead}>
          <h2 className={o.h2}>{t("meal.plansTitle")}</h2>
          <span className={`${o.muted} ${o.num}`}>{data.plans.length}</span>
        </div>
        <PlansList plans={data.plans} />
      </Card>
    </div>
  );
}

/** /novy/trener/jedalnicky/[clientId] — jedálničky jedného klienta. */
export function ClientPlansView({ client, plans, aiEnabled }: { client: { id: string; full_name: string; target: JedalnickyHome["clients"][number]["target"] }; plans: PlanListItem[]; aiEnabled: boolean }) {
  const to = useO();
  return (
    <div className={o.page}>
      <PageHeader meta={to("meal.clientPlansSub")} title={client.full_name} />
      <MealSubNav active="plans" />
      <div className={`${o.cols} ${o.cols2}`} style={{ alignItems: "start" }}>
        <Card>
          <h2 className={o.h2} style={{ marginBottom: 16 }}>
            {to("meal.newPlan")}
          </h2>
          <CreatePlanForm clients={[{ id: client.id, full_name: client.full_name }]} defaultClientId={client.id} />
        </Card>
        <Card>
          <h2 className={o.h2} style={{ marginBottom: 16 }}>
            AI
          </h2>
          <AiPlanForm clients={[client]} enabled={aiEnabled} defaultClientId={client.id} />
        </Card>
      </div>
      <Card pad={0}>
        <PlansList plans={plans} showClient={false} />
      </Card>
    </div>
  );
}
