// Odkazy v texte správy — čistá funkcia bez Reactu (testuje sa v e2e/linkify.spec.ts).
// Len http(s):// a www.; iné schémy (javascript:, data:) sa odkazom nikdy nestanú.

export type TextPart = { text: string; href?: string };

// Bez lookbehind — Safari pred 16.4 ho nepozná a spadol by celý chat; znak pred odkazom sa overí nižšie.
const URL_RE = /(?:https?:\/\/|www\.)[^\s<>"„“”]+/giu;

/** Interpunkcia na konci vety k odkazu nepatrí; zátvorka len keď v ňom nemá pár (Wikipedia). */
function trimEnd(url: string): string {
  for (;;) {
    const last = url.slice(-1);
    if (!last) return url;
    if (/[.,;:!?'*…]/.test(last)) url = url.slice(0, -1);
    else if (last === ")" && url.split(")").length > url.split("(").length) url = url.slice(0, -1);
    else return url;
  }
}

function toHref(raw: string): string | null {
  try {
    const url = new URL(/^https?:/i.test(raw) ? raw : `https://${raw}`);
    // https://banka.sk@podvod.sk vedie na podvod.sk — taký odkaz sa neurobí
    if (url.username || url.password) return null;
    return url.hostname.replace(/^www\./, "").includes(".") ? url.href : null;
  } catch {
    return null;
  }
}

export function linkify(body: string): TextPart[] {
  const parts: TextPart[] = [];
  let pos = 0;
  for (const m of body.matchAll(URL_RE)) {
    if (m.index > 0 && /[\p{L}\p{N}@./-]/u.test(body[m.index - 1])) continue;
    const raw = trimEnd(m[0]);
    const href = toHref(raw);
    if (!href) continue;
    if (m.index > pos) parts.push({ text: body.slice(pos, m.index) });
    parts.push({ text: raw, href });
    pos = m.index + raw.length;
  }
  if (pos < body.length) parts.push({ text: body.slice(pos) });
  return parts;
}
