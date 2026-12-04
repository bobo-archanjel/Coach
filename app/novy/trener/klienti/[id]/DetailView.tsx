"use client";

import Link from "next/link";
import { useState } from "react";
import { StickyGlass, Tabs } from "../../../ui";
import { useTT } from "../../_i18n";
import type { ClientDetail } from "../../_data/klient";
import { AnalyticsTab } from "./AnalyticsTab";
import { InfoTab } from "./InfoTab";
import { NutritionTab } from "./NutritionTab";
import { TrainingTab } from "./TrainingTab";
import s from "./detail.module.css";

type Tab = "treningy" | "jedalnicky" | "analytika" | "info";

export function DetailView({ detail, initialTab }: { detail: ClientDetail; initialTab?: string }) {
  const t = useTT();
  const [tab, setTab] = useState<Tab>((["treningy", "jedalnicky", "analytika", "info"] as const).find((x) => x === initialTab) ?? "treningy");
  const { client } = detail;
  return (
    <>
      <Link href="/novy/trener/klienti" className={s.back}>
        ← {t("klient.back")}
      </Link>
      <header className={s.head}>
        <h1 className={s.title}>{client.fullName}</h1>
        {client.goal && <p className={s.sub}>{client.goal}</p>}
      </header>
      <StickyGlass className={s.tabs}>
        <Tabs
          label={t("klient.tabs")}
          value={tab}
          onChange={setTab}
          items={[
            { value: "treningy", label: t("klient.tab.treningy") },
            { value: "jedalnicky", label: t("klient.tab.jedalnicky") },
            { value: "analytika", label: t("klient.tab.analytika") },
            { value: "info", label: t("klient.tab.info") },
          ]}
        />
      </StickyGlass>
      {tab === "treningy" && <TrainingTab clientId={client.id} plans={detail.plans} history={detail.history} />}
      {tab === "jedalnicky" && (
        <NutritionTab clientId={client.id} nutrition={detail.nutrition} ownGoal={detail.ownGoal} mealPlans={detail.mealPlans} defaults={{ age: client.age, weightKg: client.weightKg, heightCm: client.heightCm }} />
      )}
      {tab === "analytika" && <AnalyticsTab clientId={client.id} analytics={detail.analytics} />}
      {tab === "info" && <InfoTab client={client} privateNote={detail.privateNote} />}
    </>
  );
}
