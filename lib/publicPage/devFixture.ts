// FitPilot — pevné ukážkové dáta pre vývojársky náhľad šablón (app/dev/sablony/[template]). Žiadna DB, žiadne externé
// obrázky (CSP povoľuje len 'self' a data:) — fotky sú inline SVG placeholdery. Používa to LEN dev stránka.

import { deriveBrandTheme } from "@/lib/branding/colors";
import type { TemplateId } from "./templates";
import type { PublicPageData } from "./types";

const svg = (body: string, w = 800, h = 1000) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${body}</svg>`)}`;

/** Portrét: silueta (hlava + plecia) na jemnom tónovom pozadí. */
const portrait = svg(
  `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8a8f98"/><stop offset="1" stop-color="#3b3f47"/></linearGradient></defs>
   <rect width="800" height="1000" fill="url(#g)"/>
   <circle cx="400" cy="380" r="150" fill="#1d2026" fill-opacity=".78"/>
   <path d="M90 1000c0-250 140-400 310-400s310 150 310 400z" fill="#1d2026" fill-opacity=".78"/>`,
);

/** Dlaždica galérie: dva tóny a jednoduchý tvar (činka / kruh / pruh) — len aby sa dalo posúdiť rozloženie a filter. */
function tile(a: string, b: string, shape: number) {
  const marks = [
    `<rect x="170" y="330" width="360" height="40" rx="8" fill="#fff" fill-opacity=".5"/><rect x="170" y="290" width="40" height="120" rx="8" fill="#fff" fill-opacity=".6"/><rect x="490" y="290" width="40" height="120" rx="8" fill="#fff" fill-opacity=".6"/>`,
    `<circle cx="350" cy="350" r="150" fill="#fff" fill-opacity=".35"/>`,
    `<path d="M0 520 220 300l140 140 140-200 200 280v280H0z" fill="#fff" fill-opacity=".3"/>`,
    `<rect x="120" y="120" width="460" height="460" rx="230" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="28"/>`,
    `<path d="M120 580 350 120l230 460z" fill="#fff" fill-opacity=".34"/>`,
    `<rect x="100" y="100" width="500" height="500" fill="#fff" fill-opacity=".2"/><rect x="200" y="200" width="300" height="300" fill="#fff" fill-opacity=".28"/>`,
  ];
  return svg(`<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="700" height="700" fill="url(#g)"/>${marks[shape]}`, 700, 700);
}

/** Logo: monogram „ĽŠ“ v kruhu. */
const logo = svg(`<circle cx="60" cy="60" r="56" fill="#ececec"/><text x="60" y="76" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="44" fill="#111">ĽŠ</text>`, 120, 120);

export const DEV_TEMPLATE_IDS: readonly TemplateId[] = ["klasik", "sport", "minimal", "wellness"];

/** `minimal: true` = len meno a kontakt (okrajový prípad bez fotky, služieb a galérie). */
export function devFixture(template: TemplateId, minimal = false): PublicPageData {
  const base = { handle: "lubomir-stastny", displayName: "Ľubomír Šťastný", template, palette: "ocean" as const, pageAccent: null, updatedAt: null, theme: deriveBrandTheme("#c8f031") };
  if (minimal) {
    return { ...base, headline: "", bio: "", location: "", online: false, specializations: [], socials: {}, services: [], testimonials: [], galleryUrls: [], logoUrl: null, logoDarkUrl: null, photoUrl: null };
  }
  return {
    ...base,
    headline: "Osobný tréner pre ľudí, ktorí chcú byť silní a nie unavení",
    bio: "Trénujem už 12 rokov, najprv športovcov a dnes hlavne bežných ľudí s kancelárskou prácou a bolavým chrbtom. Nesľubujem zázraky za tri týždne. Dohodneme si realistický plán, naučím ťa správne cvičiť a budem pri tebe, keď sa ti nebude chcieť.\n\nTrénujeme v malom štúdiu v Bratislave alebo online, tak ako ti to sedí do týždňa.",
    location: "Bratislava, Ružinov",
    online: true,
    specializations: ["Silový tréning", "Chudnutie", "Mobilita a chrbát", "Príprava na beh", "Tréning po 40-ke"],
    socials: { instagram: "https://www.instagram.com/lubomir.stastny/", youtube: "https://www.youtube.com/@lubomirstastny", web: "https://example.com/" },
    services: [
      { name: "Online vedenie", description: "Plán na mieru každý mesiac\nTýždenná kontrola techniky z videa\nPodpora v chate 6 dní v týždni", priceText: "49 € / mesiac", featured: false },
      { name: "Osobný tréning", description: "Hodina 1:1 v štúdiu v Ružinove\nTechnika a progres pod dohľadom\nZahrnuté meranie a jedálniček", priceText: "35 € / hodina", featured: true },
      { name: "Úvodná konzultácia", description: "Zhodnotíme postoj, pohyblivosť a ciele a navrhnem prvé kroky.", priceText: "zdarma", featured: false },
    ],
    testimonials: [
      { author: "Katarína M.", body: "Po rokoch ma prestal bolieť chrbát a prvýkrát ma cvičenie baví. Ľubo vždy vysvetlí, prečo robíme to, čo robíme." },
      { author: "Martin Z.", body: "Dostal som sa z 96 na 84 kíl bez hladovania. Plán bol realistický a dalo sa ho dodržať aj pri práci na smeny." },
      { author: "Zuzana P.", body: "Online vedenie mi sedí najviac, pretože si cvičím kedy chcem. A pritom mám pocit, že trénera mám pri sebe." },
    ],
    galleryUrls: [tile("#7c8794", "#2d333b", 0), tile("#9a8f84", "#3a332c", 1), tile("#7f9288", "#26332d", 2), tile("#8a84a0", "#2b2938", 3), tile("#a08785", "#3b2a29", 4), tile("#84949f", "#252f37", 5)],
    logoUrl: logo,
    logoDarkUrl: null,
    photoUrl: portrait,
  };
}
