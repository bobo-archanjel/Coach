import type { TT } from "../_i18n-core";

/** Skloňovanie SK/CS: kľúče `<base>.one` (1), `<base>.few` (2–4), `<base>.many` (5+, 0). Chýbajúce `.few` padá na `.many`. */
export function plural(t: TT, base: string, n: number, params: Record<string, string | number> = {}): string {
  const form = n === 1 ? "one" : n >= 2 && n <= 4 ? "few" : "many";
  const key = `${base}.${form}`;
  const out = t(key, { count: n, ...params });
  return out === key ? t(`${base}.many`, { count: n, ...params }) : out;
}

/** „dnes / včera / pred N dňami“ z počtu dní. */
export function agoLabel(t: TT, days: number | null): string {
  if (days === null) return t("common.none");
  if (days <= 0) return t("common.today");
  if (days === 1) return t("common.yesterday");
  return t("common.daysAgo", { count: days });
}
