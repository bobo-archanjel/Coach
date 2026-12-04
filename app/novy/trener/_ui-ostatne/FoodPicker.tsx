"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Icon, NumberField, SheetFallback, Tabs, TextField } from "../../ui";
import dynamic from "next/dynamic";

import { createUserFoodAction } from "@/app/components/food/actions";
import { scaleFoodMacros } from "@/lib/meals";
import { baseUnitOf, defaultPortion, MAX_PORTION_GRAMS, portionGrams, portionOptions, type PortionUnit } from "@/lib/portions";
import { ensureFoodIndex, getFoodIndexStatus, lookupFoodIndexBarcode, searchFoodIndex, subscribeFoodIndex } from "@/lib/foodIndex";
import { filterByQuery } from "@/lib/foodIndexCore";
import type { BarcodeLookupResult, BarcodePrefill, PortalFoodOption } from "@/lib/portal/types";
import { useIsPreview } from "../_i18n-ostatne";
import { ScanIcon } from "./icons";
import p from "./picker.module.css";

// kamera + dekodér sa sťahujú až po ťuknutí na skener
const BarcodeScanner = dynamic(() => import("@/app/components/food/BarcodeScanner").then((m) => m.BarcodeScanner), { ssr: false, loading: () => <SheetFallback /> });

/* Výber potraviny („Pridať jedlo“): knižnica, databáza online (Open Food Facts) + offline balík, skener čiarových
   kódov a nová potravina. Logika podľa app/components/food/FoodPickerSheet.tsx, vzhľad /novy. Panel je obyčajná
   vrstva (nie <dialog>), aby skener kamery (portál do body) ostal nad ním. */

const DEBOUNCE_MS = 500;
const MIN_ONLINE = 3;
const MIN_OFFLINE = 2;
const STAPLES_SHOWN = 8;
const OFFLINE_SHOWN = 30;
const dedupeKey = (o: PortalFoodOption) => o.barcode ?? o.foodId ?? o.name.toLowerCase();

type Source = "library" | "online" | "new";
type Lookup = { kind: "loading"; code: string } | { kind: "not_found"; prefill: BarcodePrefill } | { kind: "error"; code: string; message: string };

export function FoodPicker({
  title,
  note,
  library,
  staples = [],
  onSubmit,
  onFoodCreated,
  onClose,
}: {
  title: string;
  note?: string | null;
  library: PortalFoodOption[];
  staples?: PortalFoodOption[];
  onSubmit: (food: PortalFoodOption, grams: number, portion: { unit: PortionUnit; qty: number }) => void;
  onFoodCreated?: (food: PortalFoodOption) => void;
  onClose: () => void;
}) {
  const t = useTranslations("food");
  const preview = useIsPreview();
  const [source, setSource] = useState<Source>("library");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PortalFoodOption[]>([]);
  const [resultsQuery, setResultsQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const seq = useRef(0);
  const [picked, setPicked] = useState<PortalFoodOption | null>(null);
  const [unit, setUnit] = useState<PortionUnit>("g");
  const [qty, setQty] = useState("100");
  const [justAdded, setJustAdded] = useState<string | null>(null);
  const [scanOpen, setScanOpen] = useState(false);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const lookupSeq = useRef(0);

  const indexStatus = useSyncExternalStore(subscribeFoodIndex, getFoodIndexStatus, () => "idle" as const);
  useEffect(() => {
    if (!preview) void ensureFoodIndex();
  }, [preview]);

  const trimmed = query.trim();
  const libraryMatches = useMemo(() => filterByQuery(library, trimmed, (f) => f.name).slice(0, 60), [library, trimmed]);
  const stapleMatches = useMemo(() => (trimmed.length >= MIN_OFFLINE ? filterByQuery(staples, trimmed, (f) => f.name).slice(0, STAPLES_SHOWN) : []), [staples, trimmed]);
  const offlineMatches = useMemo(
    () => (trimmed.length >= MIN_OFFLINE && !preview ? searchFoodIndex(trimmed, OFFLINE_SHOWN) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trimmed, indexStatus, preview],
  );
  const merged = useMemo(() => {
    const seen = new Set<string>();
    const out: PortalFoodOption[] = [];
    for (const o of [...stapleMatches, ...offlineMatches, ...(resultsQuery === trimmed ? results : [])]) {
      const k = dedupeKey(o);
      if (!seen.has(k)) {
        seen.add(k);
        out.push(o);
      }
    }
    return out;
  }, [stapleMatches, offlineMatches, results, resultsQuery, trimmed]);

  // živé hľadanie online (GET, po pauze v písaní, zrušiteľné)
  useEffect(() => {
    if (source !== "online" || preview) return;
    if (trimmed.length < MIN_ONLINE || (typeof navigator !== "undefined" && navigator.onLine === false)) {
      setResults([]);
      setSearchError(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    const mine = ++seq.current;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/foods/search?q=${encodeURIComponent(trimmed)}`, { signal: ctrl.signal })
        .then((r) => r.json() as Promise<{ error: string | null; results: PortalFoodOption[] }>)
        .catch((err: unknown) => (err instanceof DOMException && err.name === "AbortError" ? null : { error: t("searchFailed"), results: [] }))
        .then((res) => {
          if (!res || seq.current !== mine) return;
          setSearching(false);
          setSearchError(res.error);
          setResults(res.results ?? []);
          setResultsQuery(trimmed);
        });
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [trimmed, source, t, preview]);

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  const scanRef = useRef(scanOpen);
  useEffect(() => {
    scanRef.current = scanOpen;
  }, [scanOpen]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !scanRef.current) onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, []);

  function pick(o: PortalFoodOption) {
    const d = defaultPortion(o);
    setPicked(o);
    setJustAdded(null);
    setUnit(d.unit);
    setQty(String(d.qty));
  }

  function lookupCode(code: string) {
    setScanOpen(false);
    setPicked(null);
    setJustAdded(null);
    setLookup({ kind: "loading", code });
    const mine = ++lookupSeq.current;
    // tréner potrebuje riadok v `foods` (food_id), preto vždy cez route, ktorá produkt uloží
    const hit = preview ? null : lookupFoodIndexBarcode(code);
    if (hit && hit.foodId) {
      setLookup(null);
      pick(hit);
      return;
    }
    fetch(`/api/potraviny/kod/${encodeURIComponent(code)}`)
      .then((r) => r.json() as Promise<BarcodeLookupResult>)
      .catch((): BarcodeLookupResult => ({ status: "error", error: t("lookupFailed") }))
      .then((res) => {
        if (lookupSeq.current !== mine) return;
        if (res.status === "found") {
          setLookup(null);
          pick(res.food);
        } else if (res.status === "not_found") setLookup({ kind: "not_found", prefill: res.food });
        else setLookup({ kind: "error", code, message: res.error });
      });
  }

  function choose(o: PortalFoodOption) {
    if (!o.foodId) {
      if (o.barcode) lookupCode(o.barcode);
      else setLookup({ kind: "error", code: "—", message: t("noBarcode") });
      return;
    }
    pick(o);
  }

  const qtyNum = Number(qty.replace(",", "."));
  const unitOptions = picked ? portionOptions(picked) : [];
  const base = picked ? baseUnitOf(picked) : "g";
  const raw = picked ? portionGrams(unit, qtyNum, picked) : null;
  const grams = raw !== null && raw <= MAX_PORTION_GRAMS ? raw : null;
  const m = picked
    ? scaleFoodMacros({ kcal_100g: picked.kcal100g, protein_100g: picked.protein100g, carbs_100g: picked.carbs100g, fat_100g: picked.fat100g }, grams ?? 0)
    : null;

  function changeUnit(next: PortionUnit) {
    if (!picked || next === unit) return;
    setUnit(next);
    setQty(next === "g" || next === "ml" ? String(Math.round(grams ?? 100)) : "1");
  }

  function submit() {
    if (!picked || grams === null) return;
    onSubmit(picked, grams, { unit, qty: qtyNum });
    setJustAdded(picked.name);
    setPicked(null);
  }

  const row = (o: PortalFoodOption, i: number) => (
    <li key={`${o.foodId ?? o.name}-${i}`}>
      <button type="button" className={p.result} onClick={() => choose(o)}>
        <span className={p.resultName}>{o.name}</span>
        <span className={p.resultMacro}>{t("per100Short", { kcal: Math.round(o.kcal100g), unit: baseUnitOf(o) })}</span>
      </button>
    </li>
  );

  return (
    <div className={p.layer}>
      <button type="button" className={p.scrim} aria-label={t("close")} tabIndex={-1} onClick={onClose} />
      <div className={p.panel} role="dialog" aria-modal="true" aria-labelledby="novy-food-title">
        <div className={p.head}>
          <h2 id="novy-food-title" className={p.title}>
            {title}
          </h2>
          <Button variant="ghost" size="sm" iconOnly aria-label={t("close")} onClick={onClose}>
            <Icon name="x" />
          </Button>
        </div>
        {note && <p style={{ fontSize: 13, color: "var(--text-3)" }}>{note}</p>}

        {picked && m ? (
          <>
            <p className={p.pickedName}>{picked.name}</p>
            <div className={p.qtyRow}>
              <NumberField label={t("quantity")} decimal value={qty} onChange={(e) => setQty(e.target.value)} onFocus={(e) => e.target.select()} unit={unitOptions.length > 1 ? undefined : base} data-testid="food-qty" autoFocus />
              {unitOptions.length > 1 && <Tabs variant="segmented" label={t("unitGroup")} value={unit} onChange={changeUnit} items={unitOptions.map((u) => ({ value: u, label: t(`unit.${u}`) }))} />}
            </div>
            {unit !== "g" && unit !== "ml" && (
              <div className={p.chips} role="group" aria-label={t("quickQty")}>
                {([0.5, 1, 2] as const).map((q) => (
                  <Button key={q} size="sm" variant={qtyNum === q ? "primary" : "secondary"} onClick={() => setQty(String(q))}>
                    {q === 0.5 ? "½" : q}
                  </Button>
                ))}
              </div>
            )}
            {(grams === null || unit !== base) && <p style={{ fontSize: 13, color: grams === null ? "var(--error)" : "var(--text-3)" }}>{grams === null ? t("qtyInvalid", { max: MAX_PORTION_GRAMS, unit: base }) : t("total", { grams, unit: base })}</p>}
            <div className={p.macroGrid}>
              <span className={p.macroCell}>
                kcal<b>{m.kcal}</b>
              </span>
              <span className={p.macroCell}>
                B<b>{m.proteinG} g</b>
              </span>
              <span className={p.macroCell}>
                S<b>{m.carbsG} g</b>
              </span>
              <span className={p.macroCell}>
                T<b>{m.fatG} g</b>
              </span>
            </div>
            {picked.source === "off" && <p style={{ fontSize: 12, color: "var(--text-3)" }}>{t("sourceOff")}</p>}
            <div className={p.foot}>
              <Button variant="ghost" onClick={() => setPicked(null)}>
                {t("otherFood")}
              </Button>
              <Button onClick={submit} disabled={grams === null}>
                {t("add")}
              </Button>
            </div>
          </>
        ) : lookup ? (
          lookup.kind === "not_found" ? (
            <FoodCreate prefill={lookup.prefill} onCreated={(f) => (setLookup(null), onFoodCreated?.(f), pick(f))} onCancel={() => setLookup(null)} />
          ) : lookup.kind === "loading" ? (
            <div role="status" style={{ display: "grid", gap: 8 }}>
              <p>{t("lookingUp")}</p>
              <p className={p.resultMacro}>{t("code", { code: lookup.code })}</p>
              <Button variant="ghost" onClick={() => (lookupSeq.current++, setLookup(null))}>
                {t("cancel")}
              </Button>
            </div>
          ) : (
            <div style={{ display: "grid", gap: 12 }}>
              <p role="alert" style={{ color: "var(--error)", fontSize: 14 }}>
                {lookup.message}
              </p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Button size="sm" onClick={() => setScanOpen(true)}>
                  {t("scanAgain")}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setLookup({ kind: "not_found", prefill: { barcode: lookup.code === "—" ? "" : lookup.code, name: null, brand: null, kcal100g: null, protein100g: null, carbs100g: null, fat100g: null } })}>
                  {t("createFood")}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setLookup(null)}>
                  {t("back")}
                </Button>
              </div>
            </div>
          )
        ) : (
          <>
            <Tabs
              variant="segmented"
              label={t("sourceGroup")}
              value={source}
              onChange={setSource}
              items={[
                { value: "library", label: t("tabLibrary") },
                { value: "online", label: t("tabOnline") },
                { value: "new", label: t("tabNew") },
              ]}
            />
            {source === "new" ? (
              <FoodCreate
                prefill={null}
                onCreated={(f) => {
                  onFoodCreated?.(f);
                  pick(f);
                }}
              />
            ) : (
              <>
                <div className={p.searchRow}>
                  <TextField label={source === "library" ? t("searchLibrary") : t("searchOnline")} type="search" placeholder={source === "library" ? t("searchLibraryPlaceholder") : t("searchOnlinePlaceholder")} value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
                  <Button variant="secondary" onClick={() => setScanOpen(true)}>
                    <ScanIcon />
                    {t("scan")}
                  </Button>
                </div>
                {source === "library" ? (
                  <ul className={p.results}>
                    {libraryMatches.map(row)}
                    {libraryMatches.length === 0 && <li className={p.empty}>{t("libraryEmpty")}</li>}
                  </ul>
                ) : (
                  trimmed.length >= MIN_OFFLINE && (
                    <ul className={p.results}>
                      {merged.map(row)}
                      {searching && <li className={p.empty}>{t("searching")}</li>}
                      {!searching && merged.length === 0 && !searchError && indexStatus !== "loading" && <li className={p.empty}>{t("onlineEmpty")}</li>}
                      {searchError && merged.length === 0 && <li className={p.empty}>{searchError}</li>}
                    </ul>
                  )
                )}
              </>
            )}
            {justAdded && (
              <p role="status" style={{ fontSize: 14, color: "var(--moss)" }}>
                {t("added", { name: justAdded })}
              </p>
            )}
          </>
        )}
      </div>
      {scanOpen && <BarcodeScanner onDetected={lookupCode} onClose={() => setScanOpen(false)} />}
    </div>
  );
}

/** Nová vlastná potravina (hodnoty na 100 g). Zápis robí createUserFoodAction. */
function FoodCreate({ prefill, onCreated, onCancel }: { prefill: BarcodePrefill | null; onCreated: (f: PortalFoodOption) => void; onCancel?: () => void }) {
  const t = useTranslations("food.create");
  const [v, setV] = useState({
    barcode: prefill?.barcode ?? "",
    name: prefill?.name ?? "",
    brand: prefill?.brand ?? "",
    kcal: prefill?.kcal100g != null ? String(prefill.kcal100g) : "",
    protein: prefill?.protein100g != null ? String(prefill.protein100g) : "",
    carbs: prefill?.carbs100g != null ? String(prefill.carbs100g) : "",
    fat: prefill?.fat100g != null ? String(prefill.fat100g) : "",
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((s) => ({ ...s, [k]: e.target.value }));

  async function save() {
    setBusy(true);
    setError(null);
    const res = await createUserFoodAction(v);
    setBusy(false);
    if (res.error || !res.food) setError(res.error ?? t("saveFailed"));
    else onCreated(res.food);
  }

  return (
    <form
      style={{ display: "grid", gap: 12 }}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      {prefill ? (
        <div style={{ display: "grid", gap: 4 }}>
          <Badge tone="amber">{t("unknownTitle")}</Badge>
          <p style={{ fontSize: 13, color: "var(--text-3)" }}>{t("unknownText")}</p>
        </div>
      ) : (
        <p style={{ fontSize: 13, color: "var(--text-3)" }}>{t("intro")}</p>
      )}
      <TextField label={t("name")} placeholder={t("namePlaceholder")} value={v.name} onChange={set("name")} maxLength={100} required />
      <TextField label={t("brand")} placeholder={t("brandPlaceholder")} value={v.brand} onChange={set("brand")} maxLength={60} />
      <TextField label={t("barcode")} placeholder={t("barcodePlaceholder")} value={v.barcode} onChange={set("barcode")} inputMode="numeric" />
      <p style={{ fontSize: 13, color: "var(--text-3)" }}>{t("per100Hint")}</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 12 }}>
        <NumberField label={t("kcal")} decimal value={v.kcal} onChange={set("kcal")} />
        <NumberField label={t("protein")} decimal value={v.protein} onChange={set("protein")} />
        <NumberField label={t("carbs")} decimal value={v.carbs} onChange={set("carbs")} />
        <NumberField label={t("fat")} decimal value={v.fat} onChange={set("fat")} />
      </div>
      {error && (
        <p role="alert" style={{ color: "var(--error)", fontSize: 13 }}>
          {error}
        </p>
      )}
      <div style={{ display: "flex", gap: 8 }}>
        <Button type="submit" busy={busy}>
          {busy ? t("saving") : t("save")}
        </Button>
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            {t("cancel")}
          </Button>
        )}
      </div>
    </form>
  );
}
