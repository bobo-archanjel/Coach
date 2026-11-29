// Písma šablón verejnej stránky — samostatne hostované cez next/font (žiadne externé požiadavky v prehliadači).
// (subsets sa musia zadať doslova — next/font ich číta pri preklade.) Latin + latin-ext kvôli slovenskej a českej diakritike. Premenné sa nasadzujú LEN na koreň šablóny
// (TrainerPublicPage), takže ostatné časti appky ich nenačítavajú do štýlov. Každá šablóna má najviac 2 rodiny
// (Inter pre telo minimalu je to isté písmo ako v appke, preto sa berie jeho premenná z layoutu).
// `preload: false` pri šablónach, ktoré nie sú predvolené: prehliadač stiahne len písmo, ktoré sa naozaj použije.

import { Archivo, Cormorant, JetBrains_Mono, Nunito, Playfair_Display, Plus_Jakarta_Sans } from "next/font/google";
import type { TemplateId } from "@/lib/publicPage/templates";

const jakarta = Plus_Jakarta_Sans({ subsets: ["latin", "latin-ext"], variable: "--tpl-font-body", display: "swap" });

// Bold (sport): výrazný grotesk (os šírky wdth → úzke verzálky pre obrovské meno) + mono na drobné popisky
const archivo = Archivo({ subsets: ["latin", "latin-ext"], variable: "--tpl-font-display", display: "swap", preload: false, axes: ["wdth"] });
const jetbrains = JetBrains_Mono({ subsets: ["latin", "latin-ext"], variable: "--tpl-font-mono", display: "swap", preload: false });

// Editorial (minimal): tenký úzky serif pre obrovské verzálky; telo = Inter z layoutu (--font-inter)
const cormorant = Cormorant({ subsets: ["latin", "latin-ext"], variable: "--tpl-font-display", display: "swap", preload: false, style: ["normal", "italic"] });

const nunito = Nunito({ subsets: ["latin", "latin-ext"], variable: "--tpl-font-body", display: "swap", preload: false });
const playfair = Playfair_Display({ subsets: ["latin", "latin-ext"], variable: "--tpl-font-display", style: ["normal", "italic"], display: "swap", preload: false });

/** Trieda(y) s premennými písma pre koreň danej šablóny. */
export const TEMPLATE_FONT_CLASS: Record<TemplateId, string> = {
  klasik: jakarta.variable,
  sport: `${archivo.variable} ${jetbrains.variable}`,
  minimal: cormorant.variable,
  wellness: `${nunito.variable} ${playfair.variable}`,
};
