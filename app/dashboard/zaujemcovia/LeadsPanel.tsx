import { getLocale, getTranslations } from "next-intl/server";
import { AppLink as Link } from "@/app/components/AppLink";
import { intlLocale, type Locale } from "@/lib/i18n/locales";
import { LEAD_DELETE_WARN_DAYS, LEAD_STATUSES, daysUntilLeadDeletion, type LeadStatus } from "@/lib/publicPage/leads";
import styles from "@/app/dashboard/dashboard.module.css";
import { LockedNotice } from "../LockedFeature";
import l from "./leads.module.css";

/* Zoznam záujemcov z verejnej stránky — stránka /dashboard/zaujemcovia (vstup z Klientov). Číta sa cez RLS (len vlastní).
   Bez aktívnej tarify (read-only) a bez uložených záujemcov ukáže zamknutú kartu; po strate tarify ostanú existujúci
   záujemcovia viditeľní (dá sa ich vybaviť aj zmazať). Pred migráciou 0083 tabuľka chýba → „nepodarilo sa načítať“, nie pád.
   Riadok: meno, vybraná služba (inak cieľ) · dátum, stav; záujemcom, ktorým zostáva ≤ 30 dní do automatického zmazania,
   pribudne výrazný štítok „Zmaže sa o N dní“. */

export interface LeadRow {
  id: string;
  name: string;
  email: string;
  goal: string;
  status: LeadStatus;
  created_at: string;
  /** služba vybraná vo formulári (0091; pred migráciou chýba, prázdna = bez služby) */
  service_name?: string;
}

/** Adresa zoznamu záujemcov (voliteľne s filtrom stavu). */
export const LEADS_HREF = "/dashboard/zaujemcovia";
/** @deprecated záložka v Nastaveniach zanikla — ponechané pre staré importy; vedie na stránku záujemcov. */
export const LEADS_TAB_HREF = LEADS_HREF;

export async function LeadsPanel({ rows: all, error, unlocked, filter }: { rows: LeadRow[]; error: boolean; unlocked: boolean; filter: LeadStatus | "all" }) {
  const [t, tl, locale] = await Promise.all([getTranslations("publicPage.leads"), getTranslations("publicPage.lead.goals"), getLocale()]);
  const rows = filter === "all" ? all : all.filter((r) => r.status === filter);
  const dateFmt = new Intl.DateTimeFormat(intlLocale(locale as Locale), { day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Bratislava" });
  const counts = Object.fromEntries(LEAD_STATUSES.map((s) => [s, all.filter((r) => r.status === s).length])) as Record<LeadStatus, number>;
  const now = new Date();

  if (!unlocked && all.length === 0) {
    return <LockedNotice testId="leads-locked" title={t("locked.title")} text={t("locked.text")} linkLabel={t("locked.upgrade")} />;
  }

  return (
    <section className={styles.card} aria-label={t("title")} data-testid="leads-list">
      {error && <p className={l.empty}>{t("unavailable")}</p>}
      <nav className={l.filters} aria-label={t("filtersAria")}>
        <Link href={LEADS_HREF} className={`${l.filter} ${filter === "all" ? l.filterOn : ""}`} aria-current={filter === "all" ? "page" : undefined}>
          {t("filterAll")} <span className={l.filterCount}>{all.length}</span>
        </Link>
        {LEAD_STATUSES.map((s) => (
          <Link key={s} href={`${LEADS_HREF}?stav=${s}`} className={`${l.filter} ${filter === s ? l.filterOn : ""}`} aria-current={filter === s ? "page" : undefined} data-testid={`leads-filter-${s}`}>
            {t(`status.${s}`)} <span className={l.filterCount}>{counts[s]}</span>
          </Link>
        ))}
      </nav>

      {!error && rows.length === 0 ? (
        <p className={l.empty}>{all.length === 0 ? t("empty") : t("emptyFilter")}</p>
      ) : (
        <ul className={l.list}>
          {rows.map((r) => {
            const daysLeft = daysUntilLeadDeletion(new Date(r.created_at), now);
            return (
              <li key={r.id}>
                <Link href={`${LEADS_HREF}/${r.id}`} className={l.row} data-testid="lead-row">
                  <span className={l.rowMain}>
                    <span className={l.rowName}>{r.name}</span>
                    <span className={l.rowMeta}>
                      {/* vybraná služba je pre trénera dôležitejšia než cieľ (ten je v detaile) */}
                      {r.service_name ? r.service_name : tl(r.goal as never)} · {dateFmt.format(new Date(r.created_at))}
                    </span>
                  </span>
                  <span className={l.rowTags}>
                    <span className={`${l.badge} ${l[`s_${r.status}`]}`}>{t(`status.${r.status}`)}</span>
                    {daysLeft <= LEAD_DELETE_WARN_DAYS && (
                      <span className={l.deleteSoon} data-testid="lead-delete-soon">
                        {t("deleteSoon", { count: Math.max(0, daysLeft) })}
                      </span>
                    )}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
