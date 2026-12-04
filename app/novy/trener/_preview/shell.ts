// i18n-ignore-file: DEV náhľad (vymyslené dáta)
/** Dev náhľad obalu (bez session, len mimo produkcie). */
export const PREVIEW_SHELL = {
  userName: "Mária Trénerová",
  counts: { klienti: 7, spravy: 5 } as Record<string, number>,
  plan: { name: "Starter 10", used: 7, limit: 10 },
};

export const IS_DEV_PREVIEW = process.env.NODE_ENV !== "production";
