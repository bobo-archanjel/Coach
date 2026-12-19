import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { BackHead } from "@/app/components/Back";
import { createClient, getUser } from "@/lib/supabase/server";
import { getMyTrainerBilling } from "@/lib/billing/server";
import { withColumnFallback } from "@/lib/columnFallback";
import { isLeadStatus } from "@/lib/publicPage/leads";
import styles from "@/app/dashboard/dashboard.module.css";
import { LeadsPanel, type LeadRow } from "./LeadsPanel";

/* /dashboard/zaujemcovia — zoznam záujemcov z verejnej stránky (v6). Vstup je odkaz „Záujemcovia zo stránky“ na stránke
   Klienti (hlavná navigácia sa nerozširuje). Filter stavu ?stav=new|contacted|invited|client|closed. `service_name`
   pridáva 0091 — bez stĺpca sa zoznam načíta bez vybranej služby. */
export default async function ZaujemcoviaPage({ searchParams }: { searchParams: Promise<{ stav?: string }> }) {
  const { stav } = await searchParams;
  const filter = isLeadStatus(stav) ? stav : "all";
  const [{ data: { user } }, t] = await Promise.all([getUser(), getTranslations("publicPage.leads")]);
  if (!user) redirect("/prihlasenie");

  const supabase = await createClient();
  const [billing, leads] = await Promise.all([
    getMyTrainerBilling(user.id),
    withColumnFallback(["id, name, email, goal, status, created_at, service_name", "id, name, email, goal, status, created_at"], (cols) =>
      supabase.from("trainer_leads").select(cols).eq("trainer_id", user.id).order("created_at", { ascending: false }).limit(300),
    ).then(({ res: { data, error } }) => ({ rows: (error ? [] : (data ?? [])) as unknown as LeadRow[], error: !!error })),
  ]);

  return (
    <>
      <BackHead href="/dashboard" label={t("backToClients")}>
        <div className={styles.pageHead}>
          <h1>{t("title")}</h1>
          <p>{t("subtitle")}</p>
        </div>
      </BackHead>
      <LeadsPanel rows={leads.rows} error={leads.error} unlocked={!billing.state.readOnly} filter={filter} />
    </>
  );
}
