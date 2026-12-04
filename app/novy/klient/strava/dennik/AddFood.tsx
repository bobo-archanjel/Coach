"use client";

import { useState } from "react";
import type { MealSlot } from "@/lib/meals";
import type { BarcodeLookupResult, PortalFoodOption } from "@/lib/portal/types";
import { Button, Sheet, Tabs } from "../../../ui";
import { useK } from "../../i18n";
import s from "../strava.module.css";
import k from "../../_ui/kui.module.css";

type Mode = "search" | "barcode" | "custom";

/** Pridanie jedla do denníka: hľadanie v potravinách, čiarový kód (číslo) alebo vlastná potravina. */
export function AddFood({
  open,
  slot,
  staples,
  pending,
  onClose,
  onSubmit,
}: {
  open: boolean;
  slot: MealSlot;
  date: string;
  staples: PortalFoodOption[];
  pending: boolean;
  onClose: () => void;
  onSubmit: (fd: FormData) => void;
}) {
  const t = useK();
  const [mode, setMode] = useState<Mode>("search");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<PortalFoodOption | null>(null);
  const [grams, setGrams] = useState("100");
  const [ean, setEan] = useState("");
  const [lookupMsg, setLookupMsg] = useState<string | null>(null);
  const [custom, setCustom] = useState({ name: "", kcal: "", p: "", c: "", f: "" });
  const [err, setErr] = useState<string | null>(null);

  const query = q.trim().toLowerCase();
  const results = staples.filter((f) => !query || f.name.toLowerCase().includes(query)).slice(0, 30);

  function pick(f: PortalFoodOption) {
    setPicked(f);
    setGrams(String(f.servingGrams ?? 100));
  }

  async function lookup() {
    setLookupMsg(null);
    const code = ean.replace(/\D/g, "");
    if (code.length < 8) return setLookupMsg(t("diary.barcodeInvalid"));
    try {
      const res = await fetch(`/api/potraviny/kod/${code}`, { cache: "no-store" });
      const json = (await res.json()) as BarcodeLookupResult;
      if (json.status === "found") pick(json.food);
      else if (json.status === "not_found") {
        setCustom({ name: json.food.name ?? "", kcal: String(json.food.kcal100g ?? ""), p: String(json.food.protein100g ?? ""), c: String(json.food.carbs100g ?? ""), f: String(json.food.fat100g ?? "") });
        setMode("custom");
        setLookupMsg(t("diary.barcodeNotFound"));
      } else setLookupMsg(t("diary.barcodeError"));
    } catch {
      setLookupMsg(t("diary.barcodeError"));
    }
  }

  function submitPicked() {
    if (!picked) return;
    const g = Number(grams.replace(",", "."));
    if (!Number.isFinite(g) || g <= 0 || g > 5000) return setErr(t("diary.gramsRange"));
    setErr(null);
    const fd = new FormData();
    fd.set("food_id", picked.foodId ?? "");
    fd.set("food_name", picked.name);
    fd.set("grams", String(g));
    fd.set("portion_unit", "g");
    fd.set("portion_qty", String(g));
    fd.set("portion_base", picked.unitBase === "ml" ? "ml" : "g");
    fd.set("kcal_100g", String(picked.kcal100g));
    fd.set("protein_100g", String(picked.protein100g));
    fd.set("carbs_100g", String(picked.carbs100g));
    fd.set("fat_100g", String(picked.fat100g));
    onSubmit(fd);
  }

  function submitCustom() {
    const g = Number(grams.replace(",", "."));
    if (!custom.name.trim() || custom.kcal.trim() === "") return setErr(t("diary.customRequired"));
    if (!Number.isFinite(g) || g <= 0 || g > 5000) return setErr(t("diary.gramsRange"));
    setErr(null);
    const num = (v: string) => v.replace(",", ".") || "0";
    const fd = new FormData();
    fd.set("custom", "1");
    fd.set("food_name", custom.name.trim());
    fd.set("grams", String(g));
    fd.set("portion_unit", "g");
    fd.set("portion_qty", String(g));
    fd.set("portion_base", "g");
    fd.set("kcal_100g", num(custom.kcal));
    fd.set("protein_100g", num(custom.p));
    fd.set("carbs_100g", num(custom.c));
    fd.set("fat_100g", num(custom.f));
    onSubmit(fd);
  }

  const field = (label: string, value: string, set: (v: string) => void, decimal = true) => (
    <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, color: "var(--text-2)" }}>
      {label}
      <input className={k.field} inputMode={decimal ? "decimal" : "text"} value={value} onChange={(e) => set(e.target.value)} />
    </label>
  );

  return (
    <Sheet open={open} onClose={onClose} title={t("diary.addTitle", { slot: t(`slot.${slot}` as "slot.ranajky") })} closeLabel={t("common.close")}>
      <div className={k.stack}>
        <Tabs
          variant="segmented"
          label={t("diary.addMode")}
          value={mode}
          onChange={(m) => {
            setMode(m);
            setPicked(null);
            setErr(null);
          }}
          items={[
            { value: "search", label: t("diary.modeSearch") },
            { value: "barcode", label: t("diary.modeBarcode") },
            { value: "custom", label: t("diary.modeCustom") },
          ]}
        />
        {mode === "search" && !picked && (
          <>
            <input className={k.field} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("diary.searchFood")} aria-label={t("diary.searchFood")} autoFocus />
            <div className={s.results}>
              {results.map((f, i) => (
                <button key={`${f.foodId ?? f.name}-${i}`} type="button" className={s.result} onClick={() => pick(f)}>
                  <span>{f.name}</span>
                  <span className={s.entryMeta}>{Math.round(f.kcal100g)} kcal / 100 g</span>
                </button>
              ))}
              {results.length === 0 && <p className={k.muted} style={{ padding: "12px 0" }}>{t("train.noResults")}</p>}
            </div>
          </>
        )}
        {mode === "barcode" && !picked && (
          <>
            <div className={s.formGrid}>
              <div className={s.wide}>{field(t("diary.barcode"), ean, setEan, false)}</div>
            </div>
            <Button variant="secondary" onClick={lookup}>
              {t("diary.lookup")}
            </Button>
            {lookupMsg && <p className={k.muted}>{lookupMsg}</p>}
          </>
        )}
        {picked && mode !== "custom" && (
          <>
            <p style={{ fontWeight: 500 }}>{picked.name}</p>
            <p className={k.muted}>{Math.round(picked.kcal100g)} kcal / 100 g</p>
            {field(t("diary.grams"), grams, setGrams)}
            <div className={k.row} style={{ gap: 8 }}>
              <Button variant="secondary" onClick={() => setPicked(null)}>
                {t("common.back")}
              </Button>
              <Button onClick={submitPicked} busy={pending}>
                {t("log.add")}
              </Button>
            </div>
          </>
        )}
        {mode === "custom" && (
          <>
            <div className={s.formGrid}>
              <div className={s.wide}>{field(t("diary.foodName"), custom.name, (v) => setCustom({ ...custom, name: v }), false)}</div>
              {field(t("diary.kcal100"), custom.kcal, (v) => setCustom({ ...custom, kcal: v }))}
              {field(t("diary.grams"), grams, setGrams)}
              {field(t("diary.protein100"), custom.p, (v) => setCustom({ ...custom, p: v }))}
              {field(t("diary.carbs100"), custom.c, (v) => setCustom({ ...custom, c: v }))}
              {field(t("diary.fat100"), custom.f, (v) => setCustom({ ...custom, f: v }))}
            </div>
            {lookupMsg && <p className={k.muted}>{lookupMsg}</p>}
            <Button onClick={submitCustom} busy={pending}>
              {t("log.add")}
            </Button>
          </>
        )}
        {err && (
          <p role="alert" style={{ color: "var(--error)", fontSize: 14 }}>
            {err}
          </p>
        )}
      </div>
    </Sheet>
  );
}
