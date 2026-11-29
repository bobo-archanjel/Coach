"use client";

// Nastavenia → „Verejná stránka“ → karta „Vzhľad stránky“: šablóna a pri šablóne s paletou (Klasik) aj farby
// stránky — 8 paliet a voliteľná vlastná farba tlačidiel. Mení sa len prezentácia (obsah ostáva), takže prepnutie
// o nič nepripraví. Celý výber je len pre Business (fullLook); Starter a Pro majú vždy Klasik s predvolenou paletou:
// ostatné šablóny, palety a vlastná farba sú viditeľné, ale zamknuté (zámok, štítok Business, odkaz na predplatné),
// klik výber nezmení. Uložený výber po prechode na nižšiu tarifu ostáva v DB (obnoví sa s Business), tu len informácia. Rádiové skupiny (šípky/Tab fungujú natívne), „Náhľad“ otvorí vlastné dáta vo vybranom vzhľade
// bez uloženia (?sablona=&paleta=&akcent=). Jedno tlačidlo uloží šablónu aj farby. Pravidlá (Business, existujúca
// stránka, hodnoty) znova overuje server (saveTemplateAction); farby sa posielajú len keď je ich blok zapnutý.

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { AppLink as Link } from "@/app/components/AppLink";
import { hexToRgb, normalizeHex, rgbToHex } from "@/lib/branding/colors";
import { DEFAULT_PALETTE, PALETTE_IDS, PALETTES, pageAccentTone, paletteSwatchBackground, parseRgba, type PaletteId } from "@/lib/publicPage/palettes";
import { DEFAULT_TEMPLATE, TEMPLATE_IDS, TEMPLATES, type TemplateId } from "@/lib/publicPage/templates";
import { saveTemplateAction, type TemplateState } from "./publicPageActions";
import b from "./branding.module.css";
import tp from "./templatePicker.module.css";

const initialState: TemplateState = { error: null, saved: false };

const UPGRADE_HREF = "/dashboard/predplatne";

/** Malý zámok pri zamknutých voľbách (ikona je dekoratívna, význam nesie text štítka). */
function LockGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="4" y="11" width="16" height="9" rx="2.5" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

/** Farebná škvrna za sklom (radiálny prechod) — rovnaký princíp ako pozadie webu. */
function Blob({ id, cx, cy, r, color, opacity }: { id: string; cx: number; cy: number; r: number; color: string; opacity: number }) {
  return (
    <>
      <defs>
        <radialGradient id={id}>
          <stop offset="0" stopColor={color} stopOpacity={opacity} />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx={cx} cy={cy} r={r} fill={`url(#${id})`} />
    </>
  );
}

/** Sklenený panel: priesvitná výplň + svetlá hrana (v miniatúre bez rozostrenia). */
function Pane(p: { x: number; y: number; w: number; h: number; r: number; fill: string; op: number; edge: string; edgeOp: number }) {
  return (
    <>
      <rect x={p.x} y={p.y} width={p.w} height={p.h} rx={p.r} fill={p.fill} fillOpacity={p.op} />
      <rect x={p.x + 0.4} y={p.y + 0.4} width={p.w - 0.8} height={p.h - 0.8} rx={p.r} fill="none" stroke={p.edge} strokeOpacity={p.edgeOp} strokeWidth="0.8" />
    </>
  );
}

/** Schematický náhľad webu šablóny (plávajúca lišta, hrdina, ceny — sklo nad farebnými škvrnami) — čisté SVG, bez obrázkov.
 *  Šablóna s paletou (Klasik) sa kreslí vo farbách práve vybranej palety a vlastnej farby tlačidiel. */
function Thumb({ id, palette, accent }: { id: TemplateId; palette: PaletteId; accent: string | null }) {
  const common = { viewBox: "0 0 120 84", width: "100%", height: "100%", "aria-hidden": true, focusable: false } as const;
  if (id === "sport") {
    // Bold: čierne pozadie, obrovské meno cez celú šírku s akcentovou bodkou, mono riadok, ostrá fotka a pás služieb
    return (
      <svg {...common}>
        <rect width="120" height="84" fill="#0a0a0a" />
        <rect x={8} y={6} width={26} height={2.4} rx={0} fill="#f2f1ed" />
        <rect x={80} y={6} width={8} height={1.4} fill="#94938d" />
        <rect x={92} y={6} width={8} height={1.4} fill="#94938d" />
        <rect x={104} y={4.4} width={8} height={4.6} fill="#c8f031" />
        <rect x={0} y={12} width={120} height={0.5} fill="#f2f1ed" fillOpacity="0.2" />
        <rect x={8} y={17} width={40} height={1.6} fill="#94938d" />
        <rect x={8} y={22} width={88} height={13} fill="#f2f1ed" />
        <rect x={8} y={37} width={70} height={13} fill="#f2f1ed" />
        <circle cx={82} cy={47.2} r={2.6} fill="#c8f031" />
        <rect x={86} y={22} width={26} height={30} fill="#3b3f47" />
        <rect x={8} y={55} width={104} height={0.5} fill="#f2f1ed" fillOpacity="0.3" />
        <rect x={8} y={60} width={6} height={2} fill="#c8f031" />
        <rect x={20} y={60} width={46} height={3} fill="#f2f1ed" />
        <rect x={96} y={60} width={16} height={3} fill="#f2f1ed" fillOpacity="0.6" />
        <rect x={8} y={68} width={104} height={0.5} fill="#f2f1ed" fillOpacity="0.3" />
        <rect x={8} y={73} width={6} height={2} fill="#c8f031" />
        <rect x={20} y={73} width={38} height={3} fill="#f2f1ed" />
        <rect x={96} y={73} width={16} height={3} fill="#f2f1ed" fillOpacity="0.6" />
      </svg>
    );
  }
  if (id === "minimal") {
    // Editorial: krémový papier, obrovské tenké verzálky s kapsulovou fotkou, tenké linky, obsah čísla
    return (
      <svg {...common}>
        <rect width="120" height="84" fill="#f3efe7" />
        <rect x={8} y={5} width={26} height={2.4} rx={1} fill="#14130f" />
        <rect x={72} y={5.4} width={8} height={1.4} rx={0.7} fill="#6a6458" />
        <rect x={84} y={5.4} width={8} height={1.4} rx={0.7} fill="#6a6458" />
        <rect x={96} y={5.4} width={16} height={1.4} rx={0.7} fill="#14130f" />
        <rect x={0} y={11} width={120} height={0.5} fill="#14130f" />
        <rect x={8} y={17} width={52} height={9} rx={1} fill="#14130f" />
        <rect x={64} y={18} width={24} height={7} rx={3.5} fill="#8a8f98" />
        <rect x={42} y={29} width={70} height={9} rx={1} fill="#14130f" />
        <rect x={8} y={43} width={104} height={0.5} fill="#14130f" />
        <rect x={8} y={48} width={30} height={2} rx={1} fill="#6a6458" />
        <rect x={50} y={48} width={36} height={2.6} rx={1} fill="#14130f" fillOpacity="0.8" />
        <rect x={8} y={56} width={104} height={0.5} fill="#14130f" fillOpacity="0.3" />
        <rect x={8} y={60} width={44} height={3.4} rx={1} fill="#14130f" />
        <rect x={56} y={64} width={44} height={0.7} fill="#14130f" fillOpacity="0.4" />
        <rect x={102} y={60} width={10} height={3.4} rx={1} fill="#14130f" />
        <rect x={8} y={70} width={104} height={0.5} fill="#14130f" fillOpacity="0.3" />
        <rect x={8} y={74} width={36} height={3.4} rx={1} fill="#14130f" />
        <rect x={56} y={78} width={44} height={0.7} fill="#14130f" fillOpacity="0.4" />
        <rect x={102} y={74} width={10} height={3.4} rx={1} fill="#14130f" />
      </svg>
    );
  }
  if (id === "wellness") {
    // Fresh: biele pozadie, plávajúca pill lišta, „Ahoj, som (fotka) meno“, bento karty a sivé karty služieb
    return (
      <svg {...common}>
        <rect width="120" height="84" fill="#ffffff" />
        <rect x={10} y={4} width={100} height={10} rx={5} fill="#ffffff" stroke="#111114" strokeOpacity="0.12" strokeWidth="0.6" />
        <rect x={16} y={8} width={20} height={2.4} rx={1.2} fill="#111114" />
        <rect x={52} y={8.4} width={7} height={1.6} rx={0.8} fill="#62626b" />
        <rect x={62} y={8.4} width={7} height={1.6} rx={0.8} fill="#62626b" />
        <rect x={88} y={6} width={20} height={6} rx={3} fill="#3f7a5c" />
        <rect x={10} y={20} width={30} height={7} rx={3.5} fill="#8a8a92" />
        <circle cx={46} cy={23.5} r={4.4} fill="#c9ccd2" />
        <circle cx={46} cy={22.4} r={1.6} fill="#6b6f78" />
        <rect x={10} y={30} width={56} height={7} rx={3.5} fill="#111114" />
        <rect x={10} y={40} width={44} height={2} rx={1} fill="#8a8a92" />
        <rect x={10} y={45} width={20} height={6} rx={3} fill="#3f7a5c" />
        <rect x={33} y={45} width={14} height={6} rx={3} fill="#f5f5f7" />
        <rect x={10} y={56} width={48} height={22} rx={5} fill="#f5f5f7" />
        <rect x={15} y={61} width={34} height={2} rx={1} fill="#111114" fillOpacity="0.7" />
        <rect x={15} y={66} width={26} height={1.4} rx={0.7} fill="#111114" fillOpacity="0.3" />
        <rect x={15} y={70} width={30} height={1.4} rx={0.7} fill="#111114" fillOpacity="0.3" />
        <rect x={62} y={56} width={22} height={22} rx={5} fill="#f5f5f7" />
        <rect x={67} y={61} width={12} height={5} rx={2.5} fill="#ffffff" />
        <rect x={67} y={69} width={10} height={1.6} rx={0.8} fill="#111114" fillOpacity="0.3" />
        <rect x={88} y={20} width={22} height={32} rx={5} fill="#d9dce2" />
        <circle cx={99} cy={33} r={5} fill="#8d929b" />
        <path d="M91 52c0-8 4-12 8-12s8 4 8 12Z" fill="#8d929b" />
        <rect x={88} y={56} width={22} height={22} rx={5} fill="#f5f5f7" />
        <rect x={92} y={60} width={14} height={3} rx={1.5} fill="#3f7a5c" />
      </svg>
    );
  }
  return <KlasikThumb palette={palette} accent={accent} />;
}

/** rgba(...) z palety → farba + krytie pre SVG (zlý tvar = priehľadná). */
function svgRgba(s: string): { color: string; opacity: number } {
  const c = parseRgba(s);
  return c ? { color: `rgb(${c.r}, ${c.g}, ${c.b})`, opacity: c.a } : { color: "#000", opacity: 0 };
}

/** Lineárne zmiešanie dvoch #rrggbb (t = podiel b). */
function mixHex(a: string, b: string, t: number): string {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return rgbToHex({ r: x.r + (y.r - x.r) * t, g: x.g + (y.g - x.g) * t, b: x.b + (y.b - x.b) * t });
}

/* Klasik 2.0 v miniatúre vo farbách vybranej palety (a vlastnej farby tlačidiel): plávajúca lišta, meno, tlačidlo
   a krúžky sietí pod ním, fotka v sklenenom ráme so štítkami, cenník so zvýraznenou kartou v strede. */
function KlasikThumb({ palette, accent }: { palette: PaletteId; accent: string | null }) {
  const p = PALETTES[palette];
  const tone = pageAccentTone(p, accent);
  const dark = p.tone === "dark";
  const glass = `rgb(${p.glassRgb.split(" ").join(", ")})`;
  const pane = { fill: glass, op: dark ? 0.72 : 0.66, edge: "#ffffff", edgeOp: dark ? 0.22 : 0.95 };
  const [b1, b2, b3, , , b6] = tone.blobs.map(svgRgba);
  const photo = mixHex(p.ink, p.bg, dark ? 0.62 : 0.72);
  const line = mixHex(p.ink, p.bg, 0.82);
  return (
    <svg viewBox="0 0 120 84" width="100%" height="100%" aria-hidden focusable={false}>
      <rect width="120" height="84" fill={p.bg} />
      <Blob id="tka" cx={10} cy={6} r={48} color={b1.color} opacity={b1.opacity} />
      <Blob id="tkb" cx={114} cy={20} r={40} color={b2.color} opacity={b2.opacity} />
      <Blob id="tkc" cx={12} cy={70} r={30} color={b3.color} opacity={b3.opacity} />
      <Blob id="tkd" cx={110} cy={78} r={30} color={b6.color} opacity={b6.opacity} />
      <Pane x={6} y={4} w={108} h={9} r={4.5} {...pane} />
      <rect x={11} y={7.3} width={17} height={2.4} rx={1.2} fill={p.ink} />
      <rect x={52} y={7.7} width={7} height={1.6} rx={0.8} fill={p.ink3} />
      <rect x={62} y={7.7} width={7} height={1.6} rx={0.8} fill={p.ink3} />
      <rect x={72} y={7.7} width={7} height={1.6} rx={0.8} fill={p.ink3} />
      <rect x={92} y={5.6} width={19} height={4.8} rx={2.4} fill={tone.fill} />
      {/* meno, nadpis, tlačidlá a siete */}
      <rect x={8} y={20} width={44} height={6.2} rx={2} fill={p.ink} />
      <rect x={8} y={28.4} width={30} height={6.2} rx={2} fill={p.ink} />
      <rect x={8} y={37.6} width={40} height={2.2} rx={1.1} fill={p.ink3} />
      <rect x={8} y={43} width={23} height={5.6} rx={2.8} fill={tone.fill} />
      <Pane x={33} y={43} w={15} h={5.6} r={2.8} {...pane} />
      {[0, 1, 2, 3].map((i) => (
        <circle key={i} cx={10.5 + i * 5.2} cy={53.6} r={1.9} fill={glass} fillOpacity={pane.op} stroke={p.ink3} strokeOpacity={0.55} strokeWidth={0.5} />
      ))}
      {/* fotka v ráme so štítkami */}
      <Pane x={73} y={16} w={38} h={42} r={8.5} {...pane} />
      <rect x={75.6} y={18.6} width={32.8} height={36.8} rx={6.4} fill={photo} />
      <circle cx={92} cy={31} r={5.4} fill={mixHex(photo, "#ffffff", 0.35)} />
      <path d="M81 55.4c0-8 5-11.6 11-11.6s11 3.6 11 11.6Z" fill={mixHex(photo, p.ink, 0.35)} />
      <Pane x={68} y={21} w={17} h={4.6} r={2.3} {...pane} />
      <circle cx={70.5} cy={23.3} r={1.3} fill={tone.fill} />
      <Pane x={70} y={48} w={19} h={4.6} r={2.3} {...pane} />
      <circle cx={72.5} cy={50.3} r={1.3} fill={tone.fill} />
      {/* cenník: zvýraznená karta v strede je vyššie, má rám a tlačidlo v akcente */}
      {[8, 44, 80].map((x, i) => {
        const featured = i === 1;
        const y = featured ? 61 : 63;
        return (
          <g key={x}>
            <Pane x={x} y={y} w={32} h={featured ? 20 : 18} r={5} {...pane} edge={featured ? tone.fill : pane.edge} edgeOp={featured ? 1 : pane.edgeOp} />
            <rect x={x + 4} y={y + 3.4} width={13} height={3.2} rx={1} fill={p.ink} />
            <rect x={x + 4} y={y + 8.4} width={20} height={1.2} rx={0.6} fill={line} />
            <rect x={x + 4} y={y + 11} width={16} height={1.2} rx={0.6} fill={line} />
            <rect x={x + 4} y={y + (featured ? 14.6 : 13.6)} width={24} height={2.6} rx={1.3} fill={featured ? tone.fill : glass} fillOpacity={featured ? 1 : 0.9} />
            {featured && <rect x={x + 10} y={y - 1.6} width={12} height={3.2} rx={1.6} fill={tone.fill} />}
          </g>
        );
      })}
    </svg>
  );
}

export type PickerDisabled = "locked" | null;

const PREVIEW_PATH = "/dashboard/nastavenia/stranka-nahlad";

export function TemplatePicker({
  initial,
  ready,
  hasPage,
  disabledReason,
  fullLook,
  palette = DEFAULT_PALETTE,
  pageAccent = null,
  colorsReady = false,
}: {
  /** uložená šablóna (môže byť nedostupná po prechode na nižšiu tarifu) */
  initial: TemplateId;
  ready: boolean;
  hasPage: boolean;
  /** "locked" = tréner nemá aktívnu tarifu (celá stránka je zamknutá) */
  disabledReason: PickerDisabled;
  /** tarifa Business: všetky šablóny, palety a vlastná farba tlačidiel (inak len Klasik s predvolenou paletou) */
  fullLook: boolean;
  /** uložená paleta a vlastná farba tlačidiel (null = farba palety) */
  palette?: PaletteId;
  pageAccent?: string | null;
  /** stĺpce farieb existujú (migrácia 0091 prebehla) */
  colorsReady?: boolean;
}) {
  const t = useTranslations("publicPage.templates");
  const [state, formAction, pending] = useActionState(saveTemplateAction, initialState);
  // bez Business sa vždy použije Klasik s predvolenou paletou a bez vlastnej farby (uložené hodnoty sa nemenia)
  const savedTemplate: TemplateId = fullLook ? initial : DEFAULT_TEMPLATE;
  const savedPalette: PaletteId = fullLook ? palette : DEFAULT_PALETTE;
  const savedAccent: string | null = fullLook ? pageAccent : null;
  const active: TemplateId = state.saved && state.template ? state.template : savedTemplate;
  const activePalette: PaletteId = state.saved && state.palette ? state.palette : savedPalette;
  const activeAccent: string | null = state.saved && state.pageAccent !== undefined ? state.pageAccent : savedAccent;
  // uložený výber, ktorý tarifa teraz nepustí (po prechode z Business) — len informácia, nič sa neprepíše
  const hasHiddenChoice = !fullLook && disabledReason === null && (initial !== DEFAULT_TEMPLATE || palette !== DEFAULT_PALETTE || pageAccent !== null);
  const [picked, setPicked] = useState<TemplateId>(savedTemplate);
  const [pickedPalette, setPickedPalette] = useState<PaletteId>(savedPalette);
  const [accent, setAccent] = useState<string | null>(savedAccent);
  // naposledy vybraná vlastná farba (po vypnutí a zapnutí sa vráti) a rozpísaný hex v textovom poli
  const [lastAccent, setLastAccent] = useState<string | null>(savedAccent);
  const [hexDraft, setHexDraft] = useState((savedAccent ?? "").toUpperCase());

  // dôvod vypnutia: aktívna tarifa → ešte neuložená stránka → databáza bez migrácie (voľby len pre Business sa zamykajú osobitne)
  const reason = disabledReason === "locked" ? t("disabled.locked") : !hasPage ? t("disabled.needPage") : !ready ? t("disabled.notReady") : null;
  const disabled = reason !== null;
  /** zámok jednej voľby: bez Business sa dá vybrať len Klasik a predvolená paleta */
  const templateLocked = (id: TemplateId) => !fullLook && id !== DEFAULT_TEMPLATE;
  const paletteLocked = (id: PaletteId) => !fullLook && id !== DEFAULT_PALETTE;
  // farby stránky má zatiaľ len šablóna s paletou (Klasik); bez migrácie 0091 sú vypnuté a nič sa neposiela
  const colorsShown = TEMPLATES[picked].colors === "palette";
  const colorsOn = colorsShown && colorsReady && !disabled && fullLook;
  const dirty = picked !== active || (colorsOn && (pickedPalette !== activePalette || accent !== activeAccent));

  function changeAccent(next: string | null) {
    setAccent(next);
    setHexDraft((next ?? "").toUpperCase());
    if (next) setLastAccent(next);
  }

  /** Náhľad bez uloženia: šablóna + pri palete aj neuložené farby (akcent=paleta = bez vlastnej farby). */
  function previewHref(id: TemplateId): string {
    const q = new URLSearchParams({ sablona: id });
    if (TEMPLATES[id].colors === "palette" && colorsReady && fullLook) {
      q.set("paleta", pickedPalette);
      if (accent) q.set("akcent", accent.slice(1));
      else if (activeAccent) q.set("akcent", "paleta");
    }
    return `${PREVIEW_PATH}?${q.toString()}`;
  }

  return (
    <section className={tp.wrap} aria-labelledby="tpl-title" data-testid="template-picker">
      <h4 id="tpl-title" className={tp.title}>
        {t("title")}
      </h4>
      <p className={b.sub}>{t("subtitle")}</p>
      {reason && (
        <p className={tp.note} role="note" data-testid="template-picker-note">
          {reason}
        </p>
      )}
      {!reason && !fullLook && (
        <p className={tp.tierNote} data-testid="template-picker-tier-note">
          <LockGlyph /> {t("tier.note")}{" "}
          <Link href={UPGRADE_HREF} className={tp.unlock} data-testid="template-picker-unlock">
            {t("tier.unlock")}
          </Link>
        </p>
      )}
      {hasHiddenChoice && (
        <p className={tp.note} role="note" data-testid="template-picker-downgrade">
          {t("tier.downgraded", { name: t(`names.${initial}`) })}
        </p>
      )}
      <form action={formAction}>
        <fieldset className={tp.group} disabled={disabled || pending}>
          <legend className={tp.legend}>{t("legend")}</legend>
          {TEMPLATE_IDS.map((id) => {
            const isActive = id === active;
            const locked = templateLocked(id);
            return (
              <div key={id} className={`${tp.option} ${picked === id ? tp.optionOn : ""} ${locked ? tp.optionLocked : ""}`} data-template-option={id} data-locked={locked ? "true" : undefined}>
                <label className={tp.label}>
                  <input type="radio" name="template" value={id} checked={picked === id} disabled={locked} onChange={() => !locked && setPicked(id)} className={tp.radio} />
                  <span className={tp.thumb}>
                    <Thumb id={id} palette={pickedPalette} accent={accent} />
                  </span>
                  <span className={tp.name}>
                    {t(`names.${id}`)}
                    {isActive && <span className={tp.badge}>{t("active")}</span>}
                    {locked && (
                      <span className={tp.lockTag} data-testid={`template-lock-${id}`}>
                        <LockGlyph /> {t("tier.badge")}
                      </span>
                    )}
                  </span>
                  <span className={tp.desc}>{t(`descriptions.${id}`)}</span>
                </label>
                {locked && (
                  <Link href={UPGRADE_HREF} className={tp.preview} data-testid={`template-unlock-${id}`}>
                    {t("tier.unlock")}
                  </Link>
                )}
                {hasPage && !locked && (
                  <Link href={previewHref(id)} className={tp.preview} data-testid={`template-preview-${id}`}>
                    {t("preview")}
                  </Link>
                )}
              </div>
            );
          })}
        </fieldset>

        <div className={tp.colors} data-testid="page-colors">
          <h5 className={tp.colorsTitle}>{t("colorsTitle")}</h5>
          {!colorsShown ? (
            <p className={tp.colorsNote} data-testid="page-colors-klasik-only">
              {t("colorsOnlyPalette", { name: t("names.klasik") })}
            </p>
          ) : (
            <>
              <p className={b.hint}>{t("colorsHint")}</p>
              {!colorsReady && !disabled && (
                <p className={tp.note} role="note" data-testid="page-colors-note">
                  {t("colorsNotReady")}
                </p>
              )}
              {!fullLook && !disabled && (
                <p className={tp.tierNote} data-testid="page-colors-tier-note">
                  <LockGlyph /> {t("tier.colors")}{" "}
                  <Link href={UPGRADE_HREF} className={tp.unlock} data-testid="page-colors-unlock">
                    {t("tier.unlock")}
                  </Link>
                </p>
              )}
              <fieldset className={tp.palettes} disabled={!colorsOn || pending}>
                <legend className={tp.legend}>{t("paletteLegend")}</legend>
                {PALETTE_IDS.map((id) => {
                  const p = PALETTES[id];
                  const on = pickedPalette === id;
                  const locked = paletteLocked(id);
                  // bodka = farba tlačidiel v tejto palete (pri vybranej aj s vlastnou farbou)
                  const dot = pageAccentTone(p, on ? accent : null).fill;
                  return (
                    <label key={id} className={`${tp.pal} ${on ? tp.palOn : ""} ${locked ? tp.palLocked : ""}`} data-palette-option={id} data-locked={locked ? "true" : undefined}>
                      <input type="radio" name="palette" value={id} checked={on} disabled={locked} onChange={() => !locked && setPickedPalette(id)} className={tp.radio} />
                      <span className={tp.palSwatch} style={{ background: paletteSwatchBackground(p, on ? accent : null) }} data-tone={p.tone} aria-hidden="true">
                        <span className={tp.palDot} style={{ background: dot }} />
                      </span>
                      <span className={tp.palName}>
                        {t(`palettes.${id}`)}
                        {colorsReady && id === activePalette && active === "klasik" && <span className={tp.badge}>{t("active")}</span>}
                        {locked && <LockGlyph />}
                      </span>
                    </label>
                  );
                })}
              </fieldset>

              {/* fieldset len kvôli vypnutiu všetkých ovládačov naraz; názov nesie samotný checkbox */}
              <fieldset className={tp.accent} disabled={!colorsOn || pending}>
                <label className={tp.check}>
                  <input
                    type="checkbox"
                    checked={accent !== null}
                    onChange={(e) => changeAccent(e.target.checked ? (lastAccent ?? PALETTES[pickedPalette].accent) : null)}
                    data-testid="page-accent-toggle"
                  />
                  <span>{t("customAccent")}</span>
                </label>
                {accent !== null && (
                  <div className={b.colorRow}>
                    <input type="color" className={b.picker} value={accent} aria-label={t("customAccentPicker")} onChange={(e) => changeAccent(normalizeHex(e.target.value) ?? accent)} data-testid="page-accent-color" />
                    <input
                      className={`${b.input} ${tp.hex}`}
                      value={hexDraft}
                      maxLength={7}
                      spellCheck={false}
                      autoCapitalize="none"
                      autoCorrect="off"
                      aria-label={t("customAccentHex")}
                      onChange={(e) => {
                        setHexDraft(e.target.value);
                        const next = normalizeHex(e.target.value);
                        if (next) {
                          setAccent(next);
                          setLastAccent(next);
                        }
                      }}
                      onBlur={() => setHexDraft((accent ?? "").toUpperCase())}
                      data-testid="page-accent-hex"
                    />
                    <button type="button" className={b.linkBtn} onClick={() => changeAccent(null)} data-testid="page-accent-reset">
                      {t("usePaletteAccent")}
                    </button>
                  </div>
                )}
                <p className={b.hint}>{t("customAccentHint")}</p>
              </fieldset>
              {colorsOn && <input type="hidden" name="page_accent" value={accent ?? ""} />}
              {hasPage && colorsReady && (
                <Link href={previewHref("klasik")} className={tp.preview} data-testid="page-colors-preview">
                  {t("previewColors")}
                </Link>
              )}
            </>
          )}
        </div>

        <div className={tp.actions}>
          <button type="submit" className="btn btn-primary" disabled={disabled || pending || !dirty} data-testid="template-save">
            {pending ? t("saving") : t("save")}
          </button>
          <span role="status" aria-live="polite" className={tp.status}>
            {state.error ? <span className={tp.err}>{state.error}</span> : state.notice ? <span className={tp.warn}>{state.notice}</span> : state.saved && !dirty ? t("saved") : null}
          </span>
        </div>
      </form>
    </section>
  );
}
