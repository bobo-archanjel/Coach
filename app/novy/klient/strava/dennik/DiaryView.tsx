"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MEAL_SLOT_ORDER, type MealSlot } from "@/lib/meals";
import { diaryMinDate, shiftDiaryDate } from "@/lib/portal/diaryDate";
import type { PortalDiaryData, PortalDiaryEntry, PortalFoodOption } from "@/lib/portal/types";
import { addFoodLogAction, removeFoodLogAction, updateFoodLogAction } from "@/app/portal/actions";
import { Button, Card, Icon, Sheet, useToast } from "../../../ui";
import { Bar, fmtNum } from "../../_ui/kui";
import { useIntlLocale, useK } from "../../i18n";
import { AddFood } from "./AddFood";
import s from "../strava.module.css";
import k from "../../_ui/kui.module.css";

export function DiaryView({ data, staples, preview }: { data: PortalDiaryData; staples: PortalFoodOption[]; preview: boolean }) {
  const t = useK();
  const locale = useIntlLocale();
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [addSlot, setAddSlot] = useState<MealSlot | null>(null);
  const [editing, setEditing] = useState<PortalDiaryEntry | null>(null);
  const [grams, setGrams] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { goal, date, today, totals } = data;
  const isToday = date === today;
  const prev = shiftDiaryDate(date, -1);
  const next = shiftDiaryDate(date, 1);
  const q = preview ? "&preview=ok" : "";
  const href = (d: string) => `/novy/klient/strava/dennik?date=${d}${q}`;
  const n0 = (n: number) => fmtNum(n, locale, 0);
  const dayLabel = isToday ? t("diary.today") : new Date(`${date}T12:00:00Z`).toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "numeric", timeZone: "UTC" });
  const kcalGoal = goal?.caloriesTarget ?? null;
  const over = kcalGoal != null && totals.kcal > kcalGoal;
  const groupOf = (slot: MealSlot) => data.groups.find((g) => g.slot === slot);

  function run(fn: () => Promise<{ error: string | null }>, after?: () => void) {
    if (preview) {
      toast(t("common.previewNoSave"));
      after?.();
      return;
    }
    start(async () => {
      const res = await fn();
      if (res.error) setError(res.error);
      else {
        setError(null);
        after?.();
        router.refresh();
      }
    });
  }

  function remove(id: string) {
    const fd = new FormData();
    fd.set("entry_id", id);
    run(() => removeFoodLogAction({ error: null }, fd));
  }

  function saveGrams() {
    if (!editing) return;
    const fd = new FormData();
    fd.set("entry_id", editing.id);
    fd.set("grams", grams.replace(",", "."));
    fd.set("portion_unit", "");
    fd.set("portion_qty", "");
    fd.set("portion_base", "");
    run(() => updateFoodLogAction({ error: null }, fd), () => setEditing(null));
  }

  return (
    <div className={k.stackLg}>
      <Card pad={20}>
        <nav className={s.dateNav} aria-label={t("diary.dayNav")}>
          {prev >= diaryMinDate(today) ? (
            <Link href={href(prev)} aria-label={t("diary.prevDay")} style={{ display: "grid", placeItems: "center", width: 40, height: 40, color: "var(--text-2)" }}>
              <Icon name="chevronLeft" />
            </Link>
          ) : (
            <span style={{ width: 40 }} />
          )}
          <h2 className={s.dateLabel}>{dayLabel}</h2>
          {!isToday ? (
            <Link href={href(next)} aria-label={t("diary.nextDay")} style={{ display: "grid", placeItems: "center", width: 40, height: 40, color: "var(--text-2)" }}>
              <Icon name="chevronRight" />
            </Link>
          ) : (
            <span style={{ width: 40 }} />
          )}
        </nav>
        <p className={`${s.kcalBig} ${over ? s.over : ""}`} style={{ marginTop: 12 }}>
          {n0(totals.kcal)}
          <span className={k.muted} style={{ marginLeft: 8, fontSize: 14, fontWeight: 400 }}>
            {kcalGoal != null ? t("today.ofKcal", { goal: n0(kcalGoal) }) : "kcal"}
          </span>
        </p>
        {kcalGoal != null && (
          <div style={{ marginTop: 10 }}>
            <Bar value={totals.kcal} max={kcalGoal} label={t("diary.kcalAria")} />
          </div>
        )}
        <div className={s.goalGrid}>
          {(
            [
              ["macro.protein", totals.proteinG, goal?.proteinG ?? null],
              ["macro.carbs", totals.carbsG, goal?.carbsG ?? null],
              ["macro.fat", totals.fatG, goal?.fatG ?? null],
            ] as const
          ).map(([key, v, g]) => (
            <div key={key} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", fontSize: 13, color: "var(--text-2)", fontVariantNumeric: "tabular-nums", gap: 4 }}>
                <span>{t(key)}</span>
                <span style={{ whiteSpace: "nowrap" }}>{g != null ? `${n0(v)} / ${n0(g)} g` : `${n0(v)} g`}</span>
              </div>
              {g != null && <Bar value={v} max={g} label={t(key)} />}
            </div>
          ))}
        </div>
      </Card>

      {error && (
        <p role="alert" style={{ color: "var(--error)", fontSize: 14 }}>
          {error}
        </p>
      )}

      <Card pad={20}>
        {MEAL_SLOT_ORDER.map((slot) => {
          const grp = groupOf(slot);
          const entries = grp?.entries ?? [];
          return (
            <section key={slot} className={s.slot} style={slot === MEAL_SLOT_ORDER[0] ? { borderTop: 0, paddingTop: 0 } : undefined}>
              <div className={s.slotHead}>
                <h3 className={s.slotName}>{grp?.slotLabel ?? t(`slot.${slot}` as "slot.ranajky")}</h3>
                <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {entries.length > 0 && <span className={s.entryMeta}>{n0(grp?.kcal ?? 0)} kcal</span>}
                  <Button variant="ghost" size="sm" iconOnly aria-label={t("diary.addTo", { slot: grp?.slotLabel ?? slot })} onClick={() => setAddSlot(slot)}>
                    <Icon name="plus" />
                  </Button>
                </span>
              </div>
              {entries.map((e) => (
                <div key={e.id} className={s.entry}>
                  <button type="button" className={s.entryBtn} onClick={() => { setEditing(e); setGrams(String(e.grams)); }} aria-label={t("diary.editEntry", { name: e.name })}>
                    <span>{e.name}</span>
                    <span className={s.entryMeta}>
                      {n0(e.grams)} g · {n0(e.kcal)} kcal
                    </span>
                  </button>
                  <Button variant="ghost" size="sm" iconOnly aria-label={t("diary.remove", { name: e.name })} onClick={() => remove(e.id)} disabled={pending}>
                    <Icon name="x" />
                  </Button>
                </div>
              ))}
            </section>
          );
        })}
      </Card>

      {addSlot && (
        <AddFood
          open
          slot={addSlot}
          date={date}
          staples={staples}
          pending={pending}
          onClose={() => setAddSlot(null)}
          onSubmit={(fd) => {
            fd.set("meal_slot", addSlot);
            fd.set("eaten_on", date);
            run(() => addFoodLogAction({ error: null }, fd), () => setAddSlot(null));
          }}
        />
      )}

      <Sheet open={editing != null} onClose={() => setEditing(null)} title={editing?.name ?? ""} closeLabel={t("common.close")}>
        <div className={k.stack}>
          <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 14, fontWeight: 500 }}>
            {t("diary.grams")}
            <input className={k.field} inputMode="decimal" value={grams} onChange={(e) => setGrams(e.target.value)} />
          </label>
          <Button block onClick={saveGrams} busy={pending}>
            {t("common.save")}
          </Button>
        </div>
      </Sheet>
    </div>
  );
}
