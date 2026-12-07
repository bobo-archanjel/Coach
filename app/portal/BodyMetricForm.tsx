"use client";

import { useLocale, useTranslations } from "next-intl";
import { intlLocale, type Locale } from "@/lib/i18n/locales";
import { startTransition, useActionState, useEffect, useLayoutEffect, useMemo, useOptimistic, useRef, useState, type FormEvent } from "react";
import { addOwnBodyMetricAction, deleteOwnBodyMetricAction } from "./actions";
import type { BodyMetricEntry } from "@/lib/dashboard/bodyMetrics";
import styles from "./portal.module.css";

interface ActionState {
  error: string | null;
}
const initialState: ActionState = { error: null };

function dateLabel(iso: string, locale: Locale): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString(intlLocale(locale), { day: "numeric", month: "numeric", year: "numeric", timeZone: "UTC" });
}

const EXTRA_FIELDS: { key: keyof BodyMetricEntry; label: "waist" | "chest" | "hips" | "arm" | "thigh" }[] = [
  { key: "waistCm", label: "waist" },
  { key: "chestCm", label: "chest" },
  { key: "hipsCm", label: "hips" },
  { key: "armCm", label: "arm" },
  { key: "thighCm", label: "thigh" },
];

/** "Pás 82 cm · Boky 95 cm" — len zadané obvody, v poradí ako vo formulári. */
function extrasSummary(e: BodyMetricEntry, label: (k: (typeof EXTRA_FIELDS)[number]["label"]) => string): string {
  return EXTRA_FIELDS.filter(({ key }) => e[key] != null)
    .map(({ key, label: k }) => `${label(k)} ${e[key]} cm`)
    .join(" · ");
}

/**
 * Progres — klient si sám zapíše meranie (váha + voliteľne obvody) priamo na
 * karte Dnes, a hneď pod tým vidí históriu vlastných meraní (aby sa mal k čomu
 * vrátiť — trend dovtedy videl len tréner v Analytike). Predtým zápis robil
 * tréner v dashboarde (feature/progress-analyst) — presunuté po revízii 2026-09.
 * RLS/akcia: `addOwnBodyMetricAction` (0024_body_metrics_client_write.sql).
 * `history` prichádza už zo servera (getPortalData, súčasť Promise.all) —
 * po uložení ju obnoví revalidatePath("/portal","layout") v akcii, žiadny
 * ďalší fetch tu netreba. Zoznam sa vždy renderuje celý (žiadne "Zobraziť
 * všetky" prepínanie dĺžky) — nad 3 záznamy `.metricHistoryList` interne
 * skroluje (max-height), aby karta Dnes nerástla donekonečna.
 */
/** viditeľné posledné merania; staršie sa posúvajú v zozname */
const VISIBLE_ROWS = 3;

export function BodyMetricForm({ today, history }: { today: string; history: BodyMetricEntry[] }) {
  const t = useTranslations("today.metric");
  const locale = useLocale();
  const [state, formAction, pending] = useActionState(addOwnBodyMetricAction, initialState);
  const [open, setOpen] = useState(false);
  const [showMeasurements, setShowMeasurements] = useState(false);
  // úprava existujúceho merania: formulár sa predvyplní hodnotami toho dňa a uloženie ich prepíše (replace=1)
  const [editing, setEditing] = useState<BodyMetricEntry | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Okamžite zobrazí zapísané meranie v histórii, bez čakania na round-trip +
  // revalidatePath. Server má na `measured_on` upsert (rovnaký deň = úprava,
  // nie duplicita) — optimistic reducer robí to isté: nahradí záznam s rovnakým
  // dátumom, inak pridá nový. Pri chybe/revalidácii React sám zahodí optimistic
  // vrstvu a vráti sa na skutočné `history` z props.
  const [optimisticHistory, addOptimisticEntry] = useOptimistic<BodyMetricEntry[], BodyMetricEntry>(
    history,
    (curr, entry) => {
      const rest = curr.filter((e) => e.measuredOn !== entry.measuredOn);
      return [...rest, entry].sort((a, b) => a.measuredOn.localeCompare(b.measuredOn));
    },
  );

  // Zavrieť len po úspešnom uložení — pri okamžitom zatvorení pri submite by
  // prípadná chybová hláška zmizla skôr, než ju klient stihne prečítať.
  useEffect(() => {
    if (state === initialState || state.error) return;
    setOpen(false);
    setShowMeasurements(false);
    setEditing(null);
    setLocalError(null);
  }, [state]);

  function startEdit(e: BodyMetricEntry) {
    setEditing(e);
    setShowMeasurements(EXTRA_FIELDS.some(({ key }) => e[key] != null));
    setLocalError(null);
    setOpen(true);
  }

  function closeForm() {
    setOpen(false);
    setEditing(null);
    setLocalError(null);
  }

  async function handleDelete(e: BodyMetricEntry) {
    if (!window.confirm(t("deleteConfirm", { date: dateLabel(e.measuredOn, locale as Locale) }))) return;
    setDeleting(true);
    const res = await deleteOwnBodyMetricAction(e.measuredOn);
    setDeleting(false);
    setLocalError(res.error);
  }

  function num(fd: FormData, key: string): number | null {
    const raw = fd.get(key);
    if (typeof raw !== "string" || raw.trim() === "") return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const entry: BodyMetricEntry = {
      measuredOn: (fd.get("measured_on") as string) || today,
      weightKg: num(fd, "weight_kg"),
      waistCm: num(fd, "waist_cm"),
      chestCm: num(fd, "chest_cm"),
      hipsCm: num(fd, "hips_cm"),
      armCm: num(fd, "arm_cm"),
      thighCm: num(fd, "thigh_cm"),
      note: null,
    };
    if (
      entry.weightKg == null &&
      entry.waistCm == null &&
      entry.chestCm == null &&
      entry.hipsCm == null &&
      entry.armCm == null &&
      entry.thighCm == null
    ) {
      // rovnaká validácia ako server — nech optimistic vrstva nepridá prázdny riadok, ale klient vidí prečo
      setLocalError(t("atLeastOne"));
      return;
    }
    setLocalError(null);
    // rovnaký deň bez úpravy = doplnenie (server mení len zadané stĺpce) — optimistický riadok to musí zrkadliť
    const prev = editing ? null : history.find((h) => h.measuredOn === entry.measuredOn);
    const shown: BodyMetricEntry = prev
      ? {
          ...entry,
          weightKg: entry.weightKg ?? prev.weightKg,
          waistCm: entry.waistCm ?? prev.waistCm,
          chestCm: entry.chestCm ?? prev.chestCm,
          hipsCm: entry.hipsCm ?? prev.hipsCm,
          armCm: entry.armCm ?? prev.armCm,
          thighCm: entry.thighCm ?? prev.thighCm,
        }
      : entry;
    startTransition(() => {
      addOptimisticEntry(shown);
      formAction(fd);
    });
  }

  // Najnovšie prvé — `history` zo servera je najstaršie prvé (rovnaký tvar ako graf).
  const recent = useMemo(() => [...optimisticHistory].reverse(), [optimisticHistory]);
  const kg = (n: number) => n.toLocaleString(intlLocale(locale), { maximumFractionDigits: 1 });

  // výška zoznamu = presne posledné 3 merania (riadky majú rôznu výšku — s obvodmi aj bez)
  const listRef = useRef<HTMLDivElement>(null);
  const [listMax, setListMax] = useState<number | null>(null);
  // Závislosť je OBSAH zoznamu, nie identita poľa: `useOptimistic` pri rozpracovanej
  // akcii vracia pri každom renderi nové pole → efekt s `[recent]` volal setListMax
  // v slučke („Maximum update depth exceeded“ → error boundary „Niečo sa pokazilo“
  // hneď po kliknutí na Uložiť meranie).
  const recentKey = recent.map((e) => `${e.measuredOn}|${extrasSummary(e, (k) => k)}`).join(";");
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const measure = () => {
      const rows = el.children;
      if (rows.length <= VISIBLE_ROWS) return setListMax(null);
      const last = rows[VISIBLE_ROWS - 1] as HTMLElement;
      setListMax(last.offsetTop - el.offsetTop + last.offsetHeight);
      // (rovnaká hodnota → React stav nemení, žiadny ďalší render)
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [recentKey]);

  return (
    <>
      {open ? (
        <form key={editing?.measuredOn ?? "new"} onSubmit={handleSubmit} className={styles.addPanel}>
          <span className={styles.addPanelLabel}>{editing ? t("editing") : t("newMeasurement")}</span>
          {editing && <input type="hidden" name="replace" value="1" />}

          <div className={styles.metricRow}>
            <input type="date" name="measured_on" defaultValue={editing?.measuredOn ?? today} max={today} readOnly={!!editing} disabled={pending} className={styles.metricInput} />
            <div className={styles.metricField}>
              <input
                name="weight_kg"
                defaultValue={editing?.weightKg ?? undefined}
                type="number"
                inputMode="decimal"
                step="0.1"
                placeholder={t("weight")}
                disabled={pending}
                className={styles.metricInput}
              />
              <span className={styles.gramUnit}>kg</span>
            </div>
          </div>

          {!showMeasurements ? (
            <button type="button" className={styles.metricToggle} onClick={() => setShowMeasurements(true)}>
              {t("withCircumferences")}
            </button>
          ) : (
            <div className={styles.metricRowWrap}>
              <input name="waist_cm" defaultValue={editing?.waistCm ?? undefined} type="number" inputMode="decimal" step="0.1" placeholder={t("waistCm")} disabled={pending} className={styles.metricInputSm} />
              <input name="chest_cm" defaultValue={editing?.chestCm ?? undefined} type="number" inputMode="decimal" step="0.1" placeholder={t("chestCm")} disabled={pending} className={styles.metricInputSm} />
              <input name="hips_cm" defaultValue={editing?.hipsCm ?? undefined} type="number" inputMode="decimal" step="0.1" placeholder={t("hipsCm")} disabled={pending} className={styles.metricInputSm} />
              <input name="arm_cm" defaultValue={editing?.armCm ?? undefined} type="number" inputMode="decimal" step="0.1" placeholder={t("armCm")} disabled={pending} className={styles.metricInputSm} />
              <input name="thigh_cm" defaultValue={editing?.thighCm ?? undefined} type="number" inputMode="decimal" step="0.1" placeholder={t("thighCm")} disabled={pending} className={styles.metricInputSm} />
            </div>
          )}

          <div className={styles.metricActions}>
            <button type="submit" className="btn btn-primary btn-sm" disabled={pending}>
              {pending ? t("saving") : t("save")}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={closeForm} disabled={pending}>
              {t("cancel")}
            </button>
          </div>
          {(localError ?? state.error) && <p className={styles.addError}>{localError ?? state.error}</p>}
        </form>
      ) : (
        <button type="button" className="btn btn-ghost btn-sm" style={{ width: "100%", justifyContent: "center" }} onClick={() => setOpen(true)}>
          {t("add")}
        </button>
      )}
      {!open && localError && <p className={styles.addError}>{localError}</p>}

      {recent.length > 0 && (
        <div className={styles.metricHistory}>
          <div
            ref={listRef}
            className={styles.metricHistoryList}
            style={listMax != null ? { maxHeight: listMax } : undefined}
            data-scroll={recent.length > VISIBLE_ROWS || undefined}
            data-testid="metric-history"
          >
            {recent.map((e) => {
              const extras = extrasSummary(e, (k) => t(k));
              return (
                <div key={e.measuredOn} className={styles.metricHistoryRow}>
                  <div className={styles.metricHistoryMain}>
                    <span className={styles.metricHistoryDate}>{dateLabel(e.measuredOn, locale)}</span>
                    <span className={styles.metricHistoryWeight}>{e.weightKg != null ? `${kg(e.weightKg)} kg` : "—"}</span>
                  </div>
                  {extras && <p className={styles.metricHistoryExtra}>{extras}</p>}
                  <div className={styles.metricRowActions}>
                    <button type="button" className="btn btn-ghost btn-sm" data-testid="metric-edit" onClick={() => startEdit(e)} disabled={pending || deleting}>
                      {t("edit")}
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" data-testid="metric-delete" onClick={() => handleDelete(e)} disabled={pending || deleting}>
                      {t("delete")}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
