import { useTranslations } from "next-intl";
import { ProgressRing } from "@/app/portal/ProgressRing";
import s from "@/app/portal/portal.module.css";
import styles from "./todayCardPreview.module.css";

/**
 * Statická ukážka karty „Dnes“ klienta (náhľad značky v nastaveniach a „Pozrieť ako klient“).
 * Používa PRAVÉ triedy portálu (.hero, .heroBand, .exRow, .startBtn…) aj prstenec, takže pri zmene
 * skutočnej karty sa mení aj náhľad. Žiadne dáta, akcie ani fokusovateľné prvky (len spany).
 * Farby preberá z okolia (tokeny v6 + .branded na obaleni náhľadu).
 */
const EXERCISE_KEYS = ["ex1", "ex2", "ex3"] as const;

export function TodayCardPreview() {
  const t = useTranslations("branding.preview");
  const tt = useTranslations("today");
  const tw = useTranslations("workout");
  return (
    <div className={`${s.hero} ${styles.card}`} data-testid="branding-today-card">
      <div className={s.heroBand}>
        <div className={s.heroText}>
          <p className={s.heroKicker}>{tt("nextWorkout")}</p>
          <h4 className={`${s.heroTitle} ${styles.title}`}>{t("workoutName")}</h4>
          <p className={s.heroPlan}>
            <span className={s.heroPlanLabel}>{tt("planSwitch.plan")}</span>
            <span className={s.heroPlanName}>{t("planName")}</span>
          </p>
          <div className={s.heroChips}>
            <span className={s.heroChip}>{tt("exercises", { count: EXERCISE_KEYS.length })}</span>
          </div>
        </div>
        <div className={`${s.heroRing} ${styles.ring}`}>
          <ProgressRing done={0} total={EXERCISE_KEYS.length} />
        </div>
      </div>
      <div className={s.heroBody}>
        <ol className={s.exList}>
          {EXERCISE_KEYS.map((k, i) => (
            <li key={k} className={s.exRow}>
              <span className={s.exIdx}>{i + 1}</span>
              <span className={s.exBody}>
                <span className={s.exName}>{t(`${k}.name`)}</span>
                <span className={s.exMeta}>{t(`${k}.scheme`)}</span>
              </span>
              <span className={s.exLoad}>{t(`${k}.load`)}</span>
            </li>
          ))}
        </ol>
        <span className={`btn btn-primary ${s.startBtn}`}>
          {tw("start")}
          <svg className={s.startArrow} viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M5 12h13M13 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </div>
    </div>
  );
}
