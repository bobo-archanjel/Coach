// FitPilot — šablóny verejnej stránky trénera (bez importov servera, použiteľné aj v klientskych komponentoch).
// Šablóna mení LEN vzhľad: obsah (texty, služby, galéria, referencie, fotka, logo, farba) je vždy rovnaký,
// takže prepnutie o nič nepripraví. Šablóna = „recept“ samostatného webu trénera: pevný tón (svetlý / tmavý),
// poradie sekcií a ich variant. Interné id sú stabilné kvôli DB (migrácia nie je), názvy v ponuke sú: klasik = Klasik,
// sport = Bold, minimal = Editorial, wellness = Fresh. Klasik (chrome "glass") má farby, písma a tvary v app/t/site.module.css;
// Bold, Editorial a Fresh majú vlastný rám, sekcie a CSS v app/t/sections/<bold|editorial|fresh>/*. Písma sú v app/t/fonts.ts,
// vykresľuje ich app/t/TrainerPublicPage.tsx podľa receptu. Hlavička (navigácia) a päta nie sú v recepte — sú súčasťou každej šablóny.

export const TEMPLATE_IDS = ["klasik", "sport", "minimal", "wellness"] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];
export const DEFAULT_TEMPLATE: TemplateId = "klasik";

export function isTemplateId(v: unknown): v is TemplateId {
  return typeof v === "string" && (TEMPLATE_IDS as readonly string[]).includes(v);
}

/** Neplatná / chýbajúca hodnota (napr. pred migráciou 0090) → predvolená šablóna. */
export function coerceTemplate(v: unknown): TemplateId {
  return isTemplateId(v) ? v : DEFAULT_TEMPLATE;
}

import type { PublicPageData } from "./types";

/** Sekcie obsahu webu (hlavička s navigáciou a päta sú pevné). */
export type SectionKind = "hero" | "about" | "services" | "testimonials" | "gallery" | "contact";

export interface SectionSpec {
  kind: SectionKind;
  /** variant sekcie — CSS ho číta z data-variant (zoznam platných hodnôt je pri komponente sekcie) */
  variant: string;
}

export interface TemplateRecipe {
  id: TemplateId;
  /** pevný tón šablóny — nezávisí od témy aplikácie ani telefónu (stránka sa kešuje, bez cookie); pri palete určuje tón paleta */
  tone: "light" | "dark";
  /** odkiaľ sú farby: "palette" = paleta stránky + voliteľná vlastná farba tlačidiel (lib/publicPage/palettes.ts),
   *  "brand" = vlastné farby šablóny s akcentom podľa farby značky trénera */
  colors: "palette" | "brand";
  /** kde sú odkazy na siete (okrem päty): "hero" = ikonky pod hlavným tlačidlom hrdinu, "contact" = blok „Sleduj ma“ v kontakte */
  socials: "hero" | "contact";
  /** rám stránky: "glass" = plávajúca sklenená lišta + farebné škvrny (Klasik), "bold" = vlastná lišta,
   *  bez škvŕn, vlastná päta (app/t/sections/bold/*; sekcie s variantom "bold"), "editorial" = papierový časopisecký rám
   *  (app/t/sections/editorial/*; sekcie s variantom "editorial"), "fresh" = biela plávajúca „pill“ lišta a bento karty
   *  (app/t/sections/fresh/*; sekcie s variantom "fresh") */
  chrome: "glass" | "bold" | "editorial" | "fresh";
  sections: SectionSpec[];
}

export const TEMPLATES: Record<TemplateId, TemplateRecipe> = {
  // moderný web trénera v sklenenom štýle: dvojstĺpcový hrdina so sieťami pod tlačidlom, cenník, ktorý predáva
  // (variant „pricing“: veľká cena, body so ✓, zvýraznená služba), bez referencií (píše ich tréner, nepôsobia dôveryhodne)
  klasik: {
    id: "klasik",
    tone: "light",
    colors: "palette",
    socials: "hero",
    chrome: "glass",
    sections: [
      { kind: "hero", variant: "split" },
      { kind: "about", variant: "split" },
      { kind: "services", variant: "pricing" },
      { kind: "gallery", variant: "grid" },
      { kind: "contact", variant: "split" },
    ],
  },
  // „Bold“ (id ostáva sport kvôli DB): tmavé portfólio trénera s obrovským menom, marquee špecializácií, číslovaným
  // zoznamom služieb a kontaktom „Poďme na to.“; akcent = farba značky trénera (striedmo). Vlastné sekcie: app/t/sections/bold/*
  sport: {
    id: "sport",
    tone: "dark",
    colors: "brand",
    socials: "contact",
    chrome: "bold",
    sections: [
      { kind: "hero", variant: "bold" },
      { kind: "about", variant: "bold" },
      { kind: "services", variant: "bold" },
      { kind: "gallery", variant: "bold" },
      { kind: "testimonials", variant: "bold" },
      { kind: "contact", variant: "bold" },
    ],
  },
  // „Editorial“ (id ostáva minimal kvôli DB): svetlé časopisecké portfólio na krémovom papieri, obrovské tenké serifové
  // verzálky s fotkou vloženou do nadpisu, služby ako „Obsah čísla“, veľké vytiahnuté citáty a kontakt ako list;
  // akcent = farba značky trénera (veľmi striedmo). Vlastné sekcie: app/t/sections/editorial/*
  minimal: {
    id: "minimal",
    tone: "light",
    colors: "brand",
    socials: "contact",
    chrome: "editorial",
    sections: [
      { kind: "hero", variant: "editorial" },
      { kind: "about", variant: "editorial" },
      { kind: "services", variant: "editorial" },
      { kind: "gallery", variant: "editorial" },
      { kind: "testimonials", variant: "editorial" },
      { kind: "contact", variant: "editorial" },
    ],
  },
  // „Fresh“ (id ostáva wellness kvôli DB): svetlé vzdušné portfólio v duchu Apple: veľké „Ahoj, som <fotka> meno.“,
  // bento karty namiesto O mne, služby ako jemné sivé karty, zaoblená galéria a kontakt v jednej veľkej karte;
  // akcent = farba značky trénera (tlačidlá, štítky). Vlastné sekcie: app/t/sections/fresh/*
  wellness: {
    id: "wellness",
    tone: "light",
    colors: "brand",
    socials: "contact",
    chrome: "fresh",
    sections: [
      { kind: "hero", variant: "fresh" },
      { kind: "about", variant: "fresh" },
      { kind: "services", variant: "fresh" },
      { kind: "gallery", variant: "fresh" },
      { kind: "testimonials", variant: "fresh" },
      { kind: "contact", variant: "fresh" },
    ],
  },
};

export function recipeFor(id: TemplateId): TemplateRecipe {
  return TEMPLATES[id];
}

/** Id kotvy sekcie (navigácia, `#kontakt` vedie z hrdinu aj z tlačidla v lište). */
export const SECTION_ANCHOR: Record<SectionKind, string> = {
  hero: "top",
  about: "o-mne",
  services: "sluzby",
  testimonials: "referencie",
  gallery: "galeria",
  contact: "kontakt",
};

/** Má sekcia čo ukázať? Sekcie bez dát sa nevykreslia a nie sú ani v navigácii. */
export function hasSectionData(kind: SectionKind, page: PublicPageData): boolean {
  switch (kind) {
    case "about":
      return page.bio.length > 0 || page.specializations.length > 0;
    case "services":
      return page.services.length > 0;
    case "testimonials":
      return page.testimonials.length > 0;
    case "gallery":
      return page.galleryUrls.length > 0;
    default:
      return true;
  }
}

/** Sekcie receptu, ktoré sa pre danú stránku skutočne vykreslia (v poradí šablóny). */
export function visibleSections(recipe: TemplateRecipe, page: PublicPageData): SectionSpec[] {
  return recipe.sections.filter((s) => hasSectionData(s.kind, page));
}
