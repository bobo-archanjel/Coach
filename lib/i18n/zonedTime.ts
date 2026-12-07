/* Deň a čas v zóne appky. Server na Verceli beží v UTC — toLocale*String bez timeZone tam
   ukázal čas o 1–2 h menej (QA 12/2026: termín 10:00 ako 09:00). */
import { intlLocale, type Locale } from "./locales";

export const APP_TZ = "Europe/Bratislava";

/** „YYYY-MM-DD“ v zóne appky — na porovnanie dní */
export const zonedDayKey = (d: Date): string => d.toLocaleDateString("en-CA", { timeZone: APP_TZ, year: "numeric", month: "2-digit", day: "2-digit" });

export const zonedTime = (d: Date, locale: Locale): string =>
  d.toLocaleTimeString(intlLocale(locale), { hour: "2-digit", minute: "2-digit", timeZone: APP_TZ });

export const zonedDate = (d: Date, locale: Locale, opts: Intl.DateTimeFormatOptions): string =>
  d.toLocaleDateString(intlLocale(locale), { ...opts, timeZone: APP_TZ });
