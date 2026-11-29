// FitPilot — farebné palety verejnej stránky trénera (bez importov servera, použiteľné aj v klientskych komponentoch;
// testy: e2e/stranka-farby.spec.ts). Paleta je nezávislá od farby značky trénera (tá ostáva v appke klienta) —
// tréner ju vyberá vo Verejnej stránke (trainer_public_profiles.palette, migrácia 0091), zatiaľ ju používa šablóna Klasik.
// Paleta = pevný tón (svetlý / tmavý), pozadie, farby textu, tónovanie skla, 6 farebných škvŕn za sklom a predvolený
// akcent (tlačidlá). Voliteľná vlastná farba tlačidiel (page_accent) nahradí akcent palety a zafarbí jednu škvrnu.
// Kontrast textu sa tu dopočíta (lib/branding/colors.ts) proti pozadiu PALETY, nie proti povrchom appky.
// Názvy paliet sú v prekladoch: publicPage.templates.palettes.<id>.

import { contrastRatio, ensureContrast, hexToRgb, luminance, normalizeHex, pickOnColor, rgbToHex } from "@/lib/branding/colors";

export const PALETTE_IDS = ["ocean", "aurora", "sunset", "forest", "berry", "sand", "midnight", "neon"] as const;
export type PaletteId = (typeof PALETTE_IDS)[number];
export const DEFAULT_PALETTE: PaletteId = "ocean";

export function isPaletteId(v: unknown): v is PaletteId {
  return typeof v === "string" && (PALETTE_IDS as readonly string[]).includes(v);
}

/** Neplatná / chýbajúca hodnota (napr. pred migráciou 0091) → predvolená paleta. */
export function coercePalette(v: unknown): PaletteId {
  return isPaletteId(v) ? v : DEFAULT_PALETTE;
}

export interface PaletteDef {
  id: PaletteId;
  /** pevný tón stránky — podľa neho sa vyberá svetlý / tmavý vzhľad skla, polí a čiar */
  tone: "light" | "dark";
  /** základné pozadie stránky (pod škvrnami) */
  bg: string;
  /** hlavný text, vedľajší text, tlmený text (všetky ≥ 4.5:1 voči pozadiu aj voči tónovanému pozadiu pod škvrnou) */
  ink: string;
  ink2: string;
  ink3: string;
  /** farba skla ako „r g b“ (pre rgb(var(--glass-rgb) / var(--glass-op))) a jeho krytie */
  glassRgb: string;
  glassOp: number;
  /** 6 farebných škvŕn za sklom (rgba) — poradie zodpovedá polohám v CSS (vľavo hore, vpravo hore, … vpravo dole) */
  blobs: readonly [string, string, string, string, string, string];
  /** predvolený akcent (výplň tlačidiel); text v akcente a text na ňom sa dopočítajú */
  accent: string;
}

export const PALETTES: Record<PaletteId, PaletteDef> = {
  // nebeská modrá, indigo a trocha aqua na takmer bielej (pôvodný vzhľad Klasiku)
  ocean: {
    id: "ocean",
    tone: "light",
    bg: "#e9f0fb",
    ink: "#0c1a3a",
    ink2: "#2e3f66",
    ink3: "#3f5079",
    glassRgb: "255 255 255",
    glassOp: 0.5,
    blobs: ["rgba(110, 190, 255, 0.95)", "rgba(140, 135, 255, 0.81)", "rgba(110, 232, 220, 0.65)", "rgba(190, 170, 255, 0.72)", "rgba(120, 190, 255, 0.78)", "rgba(66, 88, 240, 0.52)"],
    accent: "#4258f0",
  },
  // polárna žiara: mätová, tyrkys a fialová na bledej mäte
  aurora: {
    id: "aurora",
    tone: "light",
    bg: "#e8f6f2",
    ink: "#08292a",
    ink2: "#244a4b",
    ink3: "#365b5c",
    glassRgb: "255 255 255",
    glassOp: 0.5,
    blobs: ["rgba(110, 231, 196, 0.85)", "rgba(167, 139, 250, 0.62)", "rgba(45, 212, 191, 0.5)", "rgba(196, 181, 253, 0.7)", "rgba(103, 232, 249, 0.5)", "rgba(15, 118, 110, 0.36)"],
    accent: "#0f766e",
  },
  // západ slnka: broskyňa, koral a ružová na teplej krémovej
  sunset: {
    id: "sunset",
    tone: "light",
    bg: "#fff3ec",
    ink: "#391b17",
    ink2: "#5c352f",
    ink3: "#6e443d",
    glassRgb: "255 251 247",
    glassOp: 0.54,
    blobs: ["rgba(255, 186, 140, 0.92)", "rgba(255, 140, 120, 0.6)", "rgba(255, 158, 200, 0.62)", "rgba(255, 207, 150, 0.82)", "rgba(251, 168, 206, 0.58)", "rgba(207, 63, 46, 0.34)"],
    accent: "#c93f2c",
  },
  // les: smaragd, šalvia a limetka na bledej šalvii
  forest: {
    id: "forest",
    tone: "light",
    bg: "#eef5ec",
    ink: "#0f2518",
    ink2: "#2c4434",
    ink3: "#3c5645",
    glassRgb: "255 255 255",
    glassOp: 0.5,
    blobs: ["rgba(52, 211, 153, 0.5)", "rgba(166, 204, 160, 0.85)", "rgba(190, 242, 100, 0.5)", "rgba(134, 239, 172, 0.6)", "rgba(187, 214, 140, 0.7)", "rgba(21, 128, 61, 0.34)"],
    accent: "#15803d",
  },
  // malina: purpurová, ružová a levanduľa na bledoružovej
  berry: {
    id: "berry",
    tone: "light",
    bg: "#fcf0f6",
    ink: "#380d2a",
    ink2: "#5a2a4a",
    ink3: "#6c3a5b",
    glassRgb: "255 255 255",
    glassOp: 0.5,
    blobs: ["rgba(236, 110, 196, 0.5)", "rgba(253, 164, 196, 0.72)", "rgba(196, 181, 253, 0.72)", "rgba(232, 121, 249, 0.45)", "rgba(251, 182, 215, 0.78)", "rgba(190, 24, 93, 0.32)"],
    accent: "#be185d",
  },
  // piesok: béžová, terakota a olivová na teplom piesku
  sand: {
    id: "sand",
    tone: "light",
    bg: "#f6f0e6",
    ink: "#281e15",
    ink2: "#4b3f32",
    ink3: "#5c4f40",
    glassRgb: "255 252 245",
    glassOp: 0.56,
    blobs: ["rgba(236, 211, 170, 0.95)", "rgba(224, 142, 104, 0.5)", "rgba(176, 186, 116, 0.5)", "rgba(240, 192, 152, 0.68)", "rgba(232, 218, 176, 0.85)", "rgba(180, 83, 45, 0.32)"],
    accent: "#b4532d",
  },
  // polnoc: tmavomodrá s modrou a fialovou žiarou
  midnight: {
    id: "midnight",
    tone: "dark",
    bg: "#070b1d",
    ink: "#f3f5ff",
    ink2: "#c9d0ea",
    ink3: "#a3aed0",
    glassRgb: "18 24 54",
    glassOp: 0.55,
    blobs: ["rgba(59, 99, 255, 0.5)", "rgba(139, 92, 246, 0.45)", "rgba(56, 189, 248, 0.26)", "rgba(99, 102, 241, 0.42)", "rgba(37, 64, 200, 0.5)", "rgba(141, 162, 255, 0.28)"],
    accent: "#8da2ff",
  },
  // neón: takmer čierna s limetkovou, tyrkysovou a purpurovou žiarou
  neon: {
    id: "neon",
    tone: "dark",
    bg: "#07070c",
    ink: "#ffffff",
    ink2: "#dadae8",
    ink3: "#b0b0c6",
    glassRgb: "24 22 42",
    glassOp: 0.58,
    blobs: ["rgba(217, 70, 239, 0.36)", "rgba(34, 211, 238, 0.26)", "rgba(124, 58, 237, 0.48)", "rgba(190, 242, 60, 0.18)", "rgba(236, 72, 153, 0.28)", "rgba(200, 240, 49, 0.2)"],
    accent: "#c8f031",
  },
};

export function paletteFor(id: PaletteId): PaletteDef {
  return PALETTES[id];
}

// ------------------------------------------------------------------ výpočet CSS premenných

const RGBA_RE = /^rgba\((\d{1,3}), (\d{1,3}), (\d{1,3}), (0|1|0?\.\d+)\)$/;

/** `rgba(r, g, b, a)` z definície palety → zložky (zlý tvar → null; definície sú konštanty, test ich overuje). */
export function parseRgba(s: string): { r: number; g: number; b: number; a: number } | null {
  const m = RGBA_RE.exec(s);
  if (!m) return null;
  const [r, g, b, a] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  return r <= 255 && g <= 255 && b <= 255 && a <= 1 ? { r, g, b, a } : null;
}

function rgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Škvrny palety; s vlastnou farbou tlačidiel je posledná (vpravo dole) v tejto farbe. */
export function paletteBlobs(p: PaletteDef, customAccent: string | null): string[] {
  const blobs = [...p.blobs];
  if (customAccent) blobs[5] = rgba(customAccent, p.tone === "light" ? 0.5 : 0.3);
  return blobs;
}

/**
 * „Najhorší“ podklad textu ležiaceho priamo na pozadí: škvrna zložená cez pozadie s polovičným krytím (text
 * nebýva v strede škvrny — tie sú pri okrajoch stránky). Svetlý tón = najtmavšia taká plocha, tmavý = najsvetlejšia.
 */
export function textBackdrop(p: PaletteDef, blobs: readonly string[] = p.blobs): string {
  const base = hexToRgb(p.bg);
  let worst = p.bg;
  for (const s of blobs) {
    const c = parseRgba(s);
    if (!c) continue;
    const a = c.a * 0.5;
    const hex = rgbToHex({ r: base.r + (c.r - base.r) * a, g: base.g + (c.g - base.g) * a, b: base.b + (c.b - base.b) * a });
    const l = luminance(hex);
    if (p.tone === "light" ? l < luminance(worst) : l > luminance(worst)) worst = hex;
  }
  return worst;
}

/** Akcentové hodnoty stránky z palety a voliteľnej vlastnej farby (neplatná vlastná farba = akcent palety). */
export function pageAccentTone(p: PaletteDef, customAccent: string | null) {
  const custom = normalizeHex(customAccent);
  const base = custom ?? p.accent;
  const dir = p.tone === "light" ? "darken" : "lighten";
  // výplň tlačidiel: ≥ 3:1 voči pozadiu (netextový prvok), text na nej ≥ 4.5:1
  let fill = ensureContrast(base, p.bg, 3, dir);
  let on = pickOnColor(fill);
  if (contrastRatio(fill, on) < 4.5) {
    fill = ensureContrast(fill, on, 4.5, on === "#ffffff" ? "darken" : "lighten");
    on = pickOnColor(fill);
  }
  // text v akcente (odkazy, ceny, nadpisy nad nadpismi): ≥ 4.5:1 voči pozadiu aj voči tónovanému podkladu pod škvrnou
  const blobs = paletteBlobs(p, custom);
  const ink = ensureContrast(ensureContrast(base, p.bg, 4.5, dir), textBackdrop(p, blobs), 4.5, dir);
  return { custom, base, fill, on, ink, blobs };
}

/**
 * CSS premenné stránky (inline `style` na koreni webu): pozadie, texty, sklo, škvrny a akcent. Hodnoty sú VÝHRADNE
 * z konštánt palety a z overeného `#rrggbb` (normalizeHex) — žiadny voľný text od používateľa.
 *   --bg, --ink, --ink-2, --ink-3, --glass-rgb, --glass-op, --blob-1 … --blob-6,
 *   --a (výplň tlačidiel), --a-ink (text v akcente), --a-on (text na výplni), --a-soft (jemný podklad), --a-glow (farba žiary)
 */
export function pageColorVars(palette: PaletteId, customAccent: string | null): Record<string, string> {
  const p = PALETTES[coercePalette(palette)];
  const a = pageAccentTone(p, customAccent);
  const vars: Record<string, string> = {
    "--bg": p.bg,
    "--ink": p.ink,
    "--ink-2": p.ink2,
    "--ink-3": p.ink3,
    "--glass-rgb": p.glassRgb,
    "--glass-op": String(p.glassOp),
    "--a": a.fill,
    "--a-ink": a.ink,
    "--a-on": a.on,
    "--a-soft": rgba(a.fill, p.tone === "light" ? 0.13 : 0.18),
    "--a-glow": rgba(a.fill, p.tone === "light" ? 0.45 : 0.5),
  };
  a.blobs.forEach((b, i) => (vars[`--blob-${i + 1}`] = b));
  return vars;
}

/** Miniatúra palety pre výber v nastaveniach: pozadie so škvrnami (CSS gradienty) — z rovnakých konštánt ako web. */
export function paletteSwatchBackground(p: PaletteDef, customAccent: string | null = null): string {
  const b = paletteBlobs(p, normalizeHex(customAccent));
  const at = ["18% 22%", "86% 18%", "22% 82%", "84% 78%", "50% 50%", "92% 96%"];
  return [...b.map((c, i) => `radial-gradient(circle at ${at[i]}, ${c}, transparent 62%)`), p.bg].join(", ");
}
