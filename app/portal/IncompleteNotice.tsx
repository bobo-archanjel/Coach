"use client";

import { useTranslations } from "next-intl";
import styles from "./portal.module.css";

/**
 * Oznam o neúplných sériách (lib/workouts/incompleteSets.ts) nad formulárom sérií.
 * Pred pokusom o ukončenie/uloženie nenápadný (v6 karta s akcentom), po pokuse strohá hláška
 * s počtom a tlačidlom na odstránenie úplne prázdnych sérií.
 */
export function IncompleteNotice({
  count,
  attempted,
  emptyCount,
  mode,
  onRemoveEmpty,
}: {
  count: number;
  attempted: boolean;
  /** koľko neúplných sérií je úplne prázdnych (dajú sa hromadne odstrániť) */
  emptyCount: number;
  mode: "finish" | "save";
  onRemoveEmpty: () => void;
}) {
  const t = useTranslations("workout");
  if (count === 0) return null;
  const partial = count - emptyCount;
  return (
    <div
      className={`${styles.incompleteBox} ${attempted ? styles.incompleteBoxStrong : ""}`}
      role={attempted ? "alert" : "status"}
      data-testid="incomplete-notice"
      data-attempted={attempted ? "" : undefined}
    >
      <p>{attempted ? t(mode === "save" ? "incompleteSave" : "incompleteBlock", { count }) : t("incompleteNotice", { count })}</p>
      {attempted && partial > 0 && <p>{t("incompletePartial")}</p>}
      {attempted && emptyCount > 0 && (
        <button type="button" className={styles.incompleteRemove} onClick={onRemoveEmpty} data-testid="incomplete-remove-empty">
          {t("incompleteRemove")}
        </button>
      )}
    </div>
  );
}

/** Posunie na prvú neúplnú sériu (v poradí zobrazenia) a dá fokus prvému chýbajúcemu poľu. */
export function focusFirstIncomplete(): void {
  const row = document.querySelector<HTMLElement>("[data-incomplete]");
  if (!row) return;
  row.scrollIntoView({ block: "center", behavior: "smooth" });
  row.querySelector<HTMLInputElement>("input[data-missing]")?.focus({ preventScroll: true });
}
