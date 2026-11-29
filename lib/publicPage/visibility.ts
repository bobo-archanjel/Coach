// FitPilot — kedy je verejná stránka trénera viditeľná a ako sa pre tarifu vykreslí. Čistý modul
// (testy: e2e/public-page.spec.ts). Zrkadlí SQL get_public_trainer_page() z migrácie 0093: stránka je verejná,
// len ak ju tréner PUBLIKOVAL a má teraz AKTÍVNU tarifu (Starter, Pro aj Business; billing_effective_tier nie je null).
// Inak 404 — rovnaká odpoveď pre neexistujúci, nepublikovaný aj „vypnutý“ účet (nedá sa rozlíšiť).
//
// Vzhľad podľa tarify: Business má všetky šablóny, palety, vlastnú farbu tlačidiel, logo a názov značky. Starter a Pro
// majú stránku vždy v šablóne Klasik s predvolenou paletou, bez vlastnej farby tlačidiel, bez loga a s menom z profilu.
// Uložené hodnoty (template, palette, page_accent) sa pri nižšej tarife nemenia — len sa inak vykreslia.

import { TIERS, type Tier } from "@/lib/billing/plans";
import { deriveBrandTheme } from "@/lib/branding/colors";
import { DEFAULT_PALETTE, type PaletteId } from "./palettes";
import { DEFAULT_TEMPLATE, type TemplateId } from "./templates";
import type { PublicPageData } from "./types";

/** Je to platná tarifa (Starter, Pro, Business)? Neznáma hodnota, null aj undefined = žiadny prístup. */
export function isActiveTier(tier: unknown): tier is Tier {
  return typeof tier === "string" && (TIERS as readonly string[]).includes(tier);
}

export function isPageVisible(input: { published: boolean; tier: string | null | undefined }): boolean {
  return input.published === true && isActiveTier(input.tier);
}

/** Smie stránka používať celý vzhľad (všetky šablóny, palety, vlastná farba tlačidiel, logo a farba značky)? Len Business. */
export function hasFullPageLook(tier: string | null | undefined): boolean {
  return tier === "business";
}

/** Vzhľad, ktorý sa pre tarifu skutočne použije z uložených hodnôt. */
export function effectiveLook(input: { tier: string | null | undefined; template: TemplateId; palette: PaletteId; pageAccent: string | null }): {
  template: TemplateId;
  palette: PaletteId;
  pageAccent: string | null;
} {
  if (hasFullPageLook(input.tier)) return { template: input.template, palette: input.palette, pageAccent: input.pageAccent };
  return { template: DEFAULT_TEMPLATE, palette: DEFAULT_PALETTE, pageAccent: null };
}

/**
 * Dáta stránky tak, ako ich uvidí verejnosť pri danej tarife: Business bez zmeny; Starter/Pro vždy Klasik s predvolenou
 * paletou, bez vlastnej farby tlačidiel, bez loga a farby značky. `fallbackName` = meno z profilu (nie názov značky);
 * bez neho sa meno nemení. Druhá vrstva obrany popri SQL, ktoré robí to isté.
 */
export function applyTierLook(page: PublicPageData, tier: string | null | undefined, fallbackName?: string): PublicPageData {
  if (hasFullPageLook(tier)) return page;
  return {
    ...page,
    ...effectiveLook({ tier, template: page.template, palette: page.palette, pageAccent: page.pageAccent }),
    displayName: fallbackName !== undefined ? fallbackName : page.displayName,
    logoUrl: null,
    logoDarkUrl: null,
    theme: deriveBrandTheme(null),
  };
}

/** Stav stránky pre nastavenia trénera (čo mu ukázať). „locked“ = tréner nemá aktívnu tarifu (read-only). */
export type PageState = "locked" | "draft" | "live";

export function pageState(input: { unlocked: boolean; hasHandle: boolean; published: boolean }): PageState {
  if (!input.unlocked) return "locked";
  return input.hasHandle && input.published ? "live" : "draft";
}
