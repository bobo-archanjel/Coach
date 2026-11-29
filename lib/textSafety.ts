// FitPilot — čistenie nedôveryhodného textu (import receptu): riadiace a neviditeľné znaky (zero-width, bidi override,
// oddeľovače riadkov LS/PS, BOM) sa nahradia medzerou. Rozsahy kódov sú číselné (nie regex), rovnako ako v
// lib/ai/promptSafety.ts — bez rizika, že sa escape sekvencia v zdroji prepíše na skutočný znak.

const UNSAFE: ReadonlyArray<readonly [number, number]> = [
  [0x00, 0x08],
  [0x0b, 0x0c],
  [0x0e, 0x1f],
  [0x7f, 0x9f],
  [0x200b, 0x200f],
  [0x2028, 0x202e],
  [0x2060, 0x2069],
  [0xfeff, 0xfeff],
];

/** Je znak riadiaci / neviditeľný (okrem tabulátora, nového riadku a CR)? */
export function isUnsafeChar(code: number): boolean {
  return UNSAFE.some(([from, to]) => code >= from && code <= to);
}

/** Nahradí riadiace a neviditeľné znaky medzerou (tab, LF a CR ostávajú). */
export function replaceUnsafeChars(s: string): string {
  let out = "";
  for (const ch of s) out += isUnsafeChar(ch.codePointAt(0) ?? 0) ? " " : ch;
  return out;
}
