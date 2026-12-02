import { getLocale, getTranslations } from "next-intl/server";
import { createClient, getUser } from "@/lib/supabase/server";
import { describeAchievement, loadAchievementsFeed } from "@/lib/gamification/trainerFeed";
import { intlLocale } from "@/lib/i18n/locales";
import { FeedCard, FeedList, FeedRow, HighFiveButton } from "./HighFiveButton";
import g from "../components/gamification.module.css";
import styles from "./dashboard.module.css";

/* „Úspechy klientov“ — feed nových rekordov, odznakov a splnených výziev (posledných 14 dní, bez spätne
   dopočítaných, len bez high five) s jednoťukovým high five. Na dashboarde (všetci klienti) aj v detaile klienta
   (`clientId`). Server komponent obalený v <Suspense>, aby nespomaľoval zvyšok stránky. */
export async function AchievementsFeed({ clientId, hideTitle = false }: { clientId?: string; hideTitle?: boolean }) {
  const {
    data: { user },
  } = await getUser();
  if (!user) return null;
  const supabase = await createClient();
  const [loaded, t, locale] = await Promise.all([
    // len úspechy bez high five (vybavené sa nezobrazujú) — filter je v dopyte, limit ich nezaberá
    loadAchievementsFeed(supabase, user.id, { clientId, limit: clientId ? 10 : 8, onlyPending: true }),
    getTranslations("gamification"),
    getLocale(),
  ]);
  const rows = loaded.map((i) => ({ i, text: describeAchievement(i, t as never) })).filter((r) => r.text);
  // bez čakajúcich úspechov sa karta nezobrazí vôbec — ani na dashboarde, ani v detaile klienta
  // (zobrazí sa až keď je nejaký aktuálny)
  if (rows.length === 0) return null;

  const when = (iso: string) =>
    new Date(iso).toLocaleDateString(intlLocale(locale as "sk" | "cs"), { day: "numeric", month: "numeric", timeZone: "Europe/Bratislava" });

  const ids = rows.map(({ i }) => i.id);
  const rowEls = rows.map(({ i, text }) => (
    <FeedRow key={i.id} id={i.id} className={g.feedRow}>
      <span className={g.feedText}>
        {!clientId && <span className={g.feedClient}>{i.clientName}</span>}
        <span className={g.feedWhat}>{text}</span>
        <span className={g.feedWhen}>{when(i.achievedAt)}</span>
      </span>
      <HighFiveButton achievementId={i.id} clientName={i.clientName} what={text} done={i.highFived} />
    </FeedRow>
  ));

  // detail klienta: po vybavení posledného úspechu zmizne celá karta
  if (clientId) {
    return (
      <FeedCard className={styles.card} ariaLabel={t("trainer.feedTitle")} testId="achievements-feed" title={hideTitle ? undefined : t("trainer.clientTitle")} ids={ids}>
        <ul className={g.feed}>{rowEls}</ul>
      </FeedCard>
    );
  }

  return (
    <section className={`${styles.card} ${g.feedSection}`} aria-label={t("trainer.feedTitle")} data-testid="achievements-feed">
      {!hideTitle && <h3>{t("trainer.feedTitle")}</h3>}
      <FeedList className={g.feed} ids={ids} emptyText={t("trainer.clientEmpty")} emptyClassName={g.empty}>
        {rowEls}
      </FeedList>
    </section>
  );
}
