"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { Button, Icon } from "../../../ui";
import { addCustomExerciseAction, addCustomExerciseToDayAction, addExerciseToDayAction } from "@/app/dashboard/treningy/actions";
import {
  LIBRARY_EQUIPMENT_FILTERS,
  LIBRARY_MUSCLE_FILTERS,
  exerciseMatchesEquipmentFilter,
  exerciseMatchesMuscleFilter,
  type LibraryEquipmentFilter,
  type LibraryMuscleFilter,
} from "@/lib/exerciseFilters";
import { displayExerciseName } from "@/lib/exercises";
import { muscleGroupLabel } from "@/lib/i18n/muscles";
import { useTr, useTrLocale } from "../_i18n";
import { XIcon } from "./icons";
import { Thumb } from "./Thumb";
import type { LibItem } from "./types";
import s from "./library.module.css";
import c from "./common.module.css";

const PAGE = 40;
const norm = (x: string) => x.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export type LibCtx = { planId: string; preview: boolean; dayId: string | null; onAdded: (entryId: string | null, name: string) => void; onDetail: (id: string, name: string) => void; notify: (text: string, error?: boolean) => void };

/** Knižnica cvikov (hľadanie, filtre, pridanie do aktívneho dňa, vlastný cvik). Panel vpravo / obsah sheetu. */
export function Library({ items, ctx, sheet }: { items: LibItem[]; ctx: LibCtx; sheet?: boolean }) {
  const t = useTr();
  const lang = useTrLocale().startsWith("cs") ? "cs" : "sk";
  const [q, setQ] = useState("");
  const [muscle, setMuscle] = useState<LibraryMuscleFilter | null>(null);
  const [equip, setEquip] = useState<LibraryEquipmentFilter | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [custom, setCustom] = useState(false);
  const [cName, setCName] = useState("");
  const [cMuscle, setCMuscle] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setLimit(PAGE), [q, muscle, equip]);

  const filtered = useMemo(() => {
    const n = norm(q.trim());
    return items.filter((e) => {
      if (muscle && !exerciseMatchesMuscleFilter(e.muscle, muscle)) return false;
      if (equip && !exerciseMatchesEquipmentFilter(e.equipment, equip)) return false;
      return !n || norm(e.name).includes(n) || norm(e.nameSk ?? "").includes(n) || norm(e.muscle ?? "").includes(n);
    });
  }, [items, q, muscle, equip]);

  function add(e: LibItem) {
    if (!ctx.dayId) return setError(t("tr.b.addDayFirstDot"));
    if (ctx.preview) return ctx.notify(t("tr.previewNote"));
    setError(null);
    const fd = new FormData();
    fd.set("exercise_id", e.id);
    fd.set("plan_id", ctx.planId);
    fd.set("day_id", ctx.dayId);
    start(async () => {
      const res = await addExerciseToDayAction({ error: null }, fd);
      if (res.error) return setError(res.error);
      ctx.onAdded(res.entryId ?? null, displayExerciseName(e.name, e.nameSk));
    });
  }

  function addCustom(toDay: boolean) {
    if (!cName.trim()) return;
    if (toDay && !ctx.dayId) return setError(t("tr.b.addDayFirstDot"));
    if (ctx.preview) return ctx.notify(t("tr.previewNote"));
    setError(null);
    const fd = new FormData();
    fd.set("name", cName.trim());
    fd.set("muscle_group", cMuscle.trim());
    fd.set("plan_id", ctx.planId);
    fd.set("day_id", ctx.dayId ?? "");
    start(async () => {
      const res = toDay ? await addCustomExerciseToDayAction({ error: null }, fd) : await addCustomExerciseAction({ error: null }, fd);
      if (res.error) return setError(res.error);
      ctx.onAdded(toDay ? (res.entryId ?? null) : null, cName.trim());
      setCName("");
      setCMuscle("");
    });
  }

  return (
    <div className={`${s.lib} ${sheet ? s.inSheet : ""}`}>
      <div className={s.top}>
        <div className={s.search}>
          <Icon name="search" size={16} />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("tr.b.search")} aria-label={t("tr.b.search")} />
        </div>
        <div className={c.chipRow} role="group" aria-label={t("tr.b.filterMuscle")}>
          <button type="button" className={c.chipBtn} aria-pressed={muscle === null} onClick={() => setMuscle(null)}>
            {t("tr.b.allMuscles")}
          </button>
          {LIBRARY_MUSCLE_FILTERS.map((f) => (
            <button key={f} type="button" className={c.chipBtn} aria-pressed={muscle === f} onClick={() => setMuscle(muscle === f ? null : f)}>
              {t(`tr.lbl.muscle.${f}`)}
            </button>
          ))}
        </div>
        <div className={c.chipRow} role="group" aria-label={t("tr.b.filterEquipment")}>
          {LIBRARY_EQUIPMENT_FILTERS.map((f) => (
            <button key={f} type="button" className={c.chipBtn} aria-pressed={equip === f} onClick={() => setEquip(equip === f ? null : f)}>
              {t(`tr.lbl.equipment.${f}`)}
            </button>
          ))}
        </div>
        {!ctx.dayId && <p className={s.hint}>{t("tr.b.libraryHint")}</p>}
        {error && (
          <p className={c.errorLine} role="alert">
            {error}
          </p>
        )}
      </div>

      <ul className={s.list}>
        {filtered.slice(0, limit).map((e) => {
          const name = displayExerciseName(e.name, e.nameSk);
          return (
            <li key={e.id} className={s.item}>
              <button type="button" className={s.itemMain} onClick={() => add(e)} disabled={pending} title={ctx.dayId ? t("tr.b.addToDay", { name }) : t("tr.b.addDayFirst")}>
                <Thumb src={e.img} size={36} />
                <span className={s.itemText}>
                  <span className={s.itemName}>{name}</span>
                  {e.muscle && <span className={s.itemMuscle}>{muscleGroupLabel(e.muscle, lang)}</span>}
                </span>
                <span className={s.plus} aria-hidden="true">
                  <Icon name="plus" size={16} />
                </span>
              </button>
              <button type="button" className={s.info} onClick={() => ctx.onDetail(e.id, name)} aria-label={t("tr.b.exerciseDetail", { name })}>
                <XIcon name="info" />
              </button>
            </li>
          );
        })}
        {filtered.length === 0 && <li className={s.none}>{t("tr.b.noMatch")}</li>}
        {filtered.length > limit && (
          <li className={s.more}>
            <Button variant="ghost" size="sm" onClick={() => setLimit((l) => l + PAGE)}>
              {t("tr.b.showMore", { count: filtered.length - limit })}
            </Button>
          </li>
        )}
      </ul>

      <div className={s.custom}>
        <button type="button" className={s.customToggle} aria-expanded={custom} onClick={() => setCustom((o) => !o)}>
          <Icon name="plus" size={16} />
          {t("tr.b.customHeading")}
        </button>
        {custom && (
          <div className={s.customBody}>
            <input className={c.inp} value={cName} onChange={(e) => setCName(e.target.value)} placeholder={t("tr.b.customName")} aria-label={t("tr.b.customName")} />
            <input className={c.inp} value={cMuscle} onChange={(e) => setCMuscle(e.target.value)} placeholder={t("tr.b.customMuscle")} aria-label={t("tr.b.customMuscle")} />
            <div className={s.customActions}>
              <Button variant="secondary" size="sm" onClick={() => addCustom(true)} disabled={!cName.trim() || pending} title={t("tr.b.customToDayTitle")}>
                {t("tr.b.addToWorkout")}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => addCustom(false)} disabled={!cName.trim() || pending}>
                {t("tr.b.addToLibrary")}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
