// i18n-ignore-file: DEV náhľad (vymyslené dáta)
import type { SettingsData } from "../_data-ostatne/nastavenia";

export const PREVIEW_SETTINGS: SettingsData = {
  fullName: "Mária Trénerová",
  email: "maria@example.com",
  deletionRequestedAt: null,
  comms: { welcomeBody: "Ahoj {meno}! Som rada, že budeme spolu pracovať. Ozvi sa mi kedykoľvek.", welcomeEnabled: true, mailConfigured: true, invitesLeft: 18, business: true },
  brandingUnlocked: true,
  branding: { brandName: "Fit s Máriou", welcomeText: "Ahoj! Vytvor si účet a poďme na to.", accent: "#c2553a", logoUrl: null, invitePath: "/pozvanka/abc123" },
  pageUnlocked: true,
  fullLook: true,
  page: {
    handle: "fit-s-mariou",
    published: true,
    headline: "Osobná trénerka pre ženy po 30-tke",
    bio: "Pomáham ženám získať silu a istotu bez extrémnych diét. Trénujeme pravidelne, jednoducho a so zameraním na dlhodobý výsledok.",
    location: "Bratislava, Ružinov",
    online: true,
    specializations: ["silový tréning", "chudnutie", "mobilita"],
    socials: { instagram: "https://instagram.com/fitsmariou" },
    services: [
      { name: "Online vedenie", description: "Plán na mieru\nTýždenné kontroly\nChat", priceText: "od 59 € / mesiac", featured: true },
      { name: "Osobný tréning", description: "Hodina 1:1 v štúdiu", priceText: "35 € / hodina", featured: false },
    ],
    testimonials: [{ author: "Jana", body: "Za tri mesiace som schudla 8 kg." }],
    galleryCount: 3,
    saved: true,
    loadFailed: false,
  },
  publicBase: { siteHost: "myfitpilot.sk", siteOrigin: "https://myfitpilot.sk", subdomainBase: null },
  aiUsage: { todayCount: 3, todayCostUsd: 0.042, weekCount: 21, weekCostUsd: 0.31 },
  leadsCount: 4,
};
