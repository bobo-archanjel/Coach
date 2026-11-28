// FitPilot — tvary dát verejnej stránky trénera (bez importov servera, použiteľné aj v klientskych komponentoch).

import type { BrandTheme } from "@/lib/branding/colors";
import type { PaletteId } from "./palettes";
import type { Socials } from "./socials";
import type { TemplateId } from "./templates";

export interface PublicService {
  name: string;
  /** riadky popisu (šablóna ich môže ukázať ako zoznam bodov) */
  description: string;
  priceText: string;
  /** „Najobľúbenejšia“ služba — na stránke najviac jedna (prvá zvýraznená) */
  featured: boolean;
}

export interface PublicTestimonial {
  author: string;
  body: string;
}

/** Všetko, čo sa ukáže návštevníkovi — nikdy trainer_id, e-mail ani niečo interné. */
export interface PublicPageData {
  handle: string;
  /** názov značky, inak meno trénera */
  displayName: string;
  headline: string;
  bio: string;
  location: string;
  online: boolean;
  specializations: string[];
  socials: Socials;
  services: PublicService[];
  testimonials: PublicTestimonial[];
  galleryUrls: string[];
  logoUrl: string | null;
  logoDarkUrl: string | null;
  photoUrl: string | null;
  theme: BrandTheme | null;
  /** vzhľad stránky (mení len prezentáciu, nie obsah) */
  template: TemplateId;
  /** farebná paleta stránky (zatiaľ ju používa šablóna Klasik; nezávisí od farby značky) */
  palette: PaletteId;
  /** vlastná farba tlačidiel stránky (#rrggbb) alebo null = akcent palety */
  pageAccent: string | null;
  updatedAt: string | null;
}
