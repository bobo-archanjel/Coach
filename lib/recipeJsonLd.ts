// FitPilot — import receptu: čistý parser schema.org Recipe (JSON-LD) a výťažok viditeľného textu stránky.
// Bez Next/Supabase/siete; testy: e2e/recipeImport.spec.ts. Vstup je NEDÔVERYHODNÝ (cudzia stránka) — všetky výstupy
// sú len texty a čísla s orezanou dĺžkou, nič sa nevykonáva.

import { replaceUnsafeChars } from "@/lib/textSafety";

export interface ParsedJsonLdRecipe {
  name: string;
  description: string;
  /** riadky surovín tak, ako sú na stránke („200 g múky“) */
  ingredients: string[];
  steps: string[];
  /** počet porcií z recipeYield (null = nezistené) */
  servings: number | null;
  /** čas v minútach: totalTime, inak prepTime + cookTime (null = nezistené) */
  minutes: number | null;
  /** adresa obrázka z JSON-LD — v tejto fáze sa NESŤAHUJE (autorské práva), len sa eviduje */
  imageUrl: string | null;
}

export const JSONLD_MAX_BLOCK_CHARS = 600_000;
const MAX_INGREDIENTS = 120;
const MAX_STEPS = 80;
const MAX_LINE = 600;
const MAX_NAME = 300;
const MAX_DESC = 3000;
const MAX_DEPTH = 8;

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  frac12: "½",
  frac14: "¼",
  frac34: "¾",
  deg: "°",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
};

/** HTML entity → znaky (pomenované základné + číselné), nič iné. */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|[a-z][a-z0-9]*);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (!Number.isFinite(code) || code < 32 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return " ";
      return String.fromCodePoint(code);
    }
    return NAMED_ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Text z (možno HTML) hodnoty JSON-LD: bez značiek, entity dekódované, jeden riadok, orezaný. */
export function cleanText(v: unknown, max = MAX_LINE): string {
  if (typeof v !== "string") return "";
  return replaceUnsafeChars(decodeEntities(v.replace(/<[^>]*>/g, " ")))
    .replace(/ {2,}/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** ISO 8601 trvanie („PT1H30M“, „P0DT45M“, „PT90M“, „P1DT2H“) → minúty (zaokrúhlené); neplatné = null. */
export function parseIsoDuration(v: unknown): number | null {
  if (typeof v !== "string") return null;
  const m = /^P(?:(\d+(?:[.,]\d+)?)W)?(?:(\d+(?:[.,]\d+)?)D)?(?:T(?:(\d+(?:[.,]\d+)?)H)?(?:(\d+(?:[.,]\d+)?)M)?(?:(\d+(?:[.,]\d+)?)S)?)?$/i.exec(v.trim());
  if (!m || v.trim().length <= 1) return null;
  const n = (x: string | undefined) => (x ? Number(x.replace(",", ".")) : 0);
  const minutes = n(m[1]) * 7 * 1440 + n(m[2]) * 1440 + n(m[3]) * 60 + n(m[4]) + n(m[5]) / 60;
  if (!Number.isFinite(minutes) || minutes <= 0) return null;
  return Math.max(1, Math.round(minutes));
}

/** recipeYield („4 porcie“, „Serves 4“, „4-6 servings“, 4, ["4", "4 servings"]) → prvé celé číslo 1…50 (inak null). */
export function parseYield(v: unknown): number | null {
  const first = Array.isArray(v) ? v.find((x) => x !== null && x !== undefined) : v;
  let n: number | null = null;
  if (typeof first === "number") n = first;
  else if (typeof first === "string") {
    const m = /(\d+(?:[.,]\d+)?)/.exec(first.replace(/&nbsp;/g, " "));
    n = m ? Number(m[1].replace(",", ".")) : null;
  }
  if (n === null || !Number.isFinite(n)) return null;
  const r = Math.round(n);
  return r >= 1 && r <= 50 ? r : null;
}

function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : v === undefined || v === null ? [] : [v];
}

function hasType(node: Record<string, unknown>, type: string): boolean {
  return asArray(node["@type"]).some((t) => typeof t === "string" && t.toLowerCase().replace(/^.*[/#]/, "") === type.toLowerCase());
}

/** Kroky postupu: reťazec (po riadkoch / „1.“), pole, HowToStep (text|name), HowToSection (itemListElement). */
export function parseInstructions(v: unknown, depth = 0): string[] {
  if (depth > MAX_DEPTH || v === undefined || v === null) return [];
  if (typeof v === "string") {
    const text = decodeEntities(v.replace(/<\s*(br|\/p|\/li|\/div)\s*\/?>/gi, "\n").replace(/<[^>]*>/g, " "));
    const lines = text
      .split(/\r?\n+/)
      .map((l) => cleanText(l.replace(/^\s*(?:krok\s*)?\d{1,2}\s*[.)]\s+/i, "").replace(/^\s*[-•*]\s+/, "")))
      .filter(Boolean);
    return lines;
  }
  if (Array.isArray(v)) return v.flatMap((x) => parseInstructions(x, depth + 1));
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (hasType(o, "HowToSection") || o.itemListElement !== undefined) {
      const inner = parseInstructions(o.itemListElement, depth + 1);
      const title = cleanText(o.name, 120);
      // názov sekcie nie je krok — ak je v sekcii niečo, nepridáva sa
      return inner.length ? inner : title ? [title] : [];
    }
    const text = o.text ?? o.name ?? o.description;
    return parseInstructions(text, depth + 1);
  }
  return [];
}

function imageOf(v: unknown, depth = 0): string | null {
  if (depth > 3 || v === undefined || v === null) return null;
  if (typeof v === "string") return /^https?:\/\//i.test(v.trim()) ? v.trim().slice(0, 500) : null;
  if (Array.isArray(v)) {
    for (const x of v) {
      const r = imageOf(x, depth + 1);
      if (r) return r;
    }
    return null;
  }
  if (typeof v === "object") return imageOf((v as Record<string, unknown>).url ?? (v as Record<string, unknown>).contentUrl, depth + 1);
  return null;
}

/** Jeden uzol typu Recipe → ParsedJsonLdRecipe (null, ak nemá ani suroviny, ani postup). */
export function parseRecipeNode(node: Record<string, unknown>): ParsedJsonLdRecipe | null {
  const ingredients = asArray(node.recipeIngredient ?? node.ingredients)
    .map((x) => cleanText(x))
    .filter(Boolean)
    .slice(0, MAX_INGREDIENTS);
  const steps = parseInstructions(node.recipeInstructions).slice(0, MAX_STEPS);
  if (ingredients.length === 0 && steps.length === 0) return null;

  const total = parseIsoDuration(node.totalTime);
  const prep = parseIsoDuration(node.prepTime);
  const cook = parseIsoDuration(node.cookTime);
  const minutes = total ?? (prep !== null || cook !== null ? (prep ?? 0) + (cook ?? 0) : null);

  return {
    name: cleanText(node.name, MAX_NAME),
    description: cleanText(node.description, MAX_DESC),
    ingredients,
    steps,
    servings: parseYield(node.recipeYield),
    minutes,
    imageUrl: imageOf(node.image),
  };
}

/** Všetky uzly typu Recipe z JSON-LD hodnoty (pole, @graph, vnorené mainEntity …). */
export function findRecipeNodes(json: unknown, depth = 0, out: Record<string, unknown>[] = []): Record<string, unknown>[] {
  if (depth > MAX_DEPTH || out.length >= 5) return out;
  if (Array.isArray(json)) {
    for (const x of json) findRecipeNodes(x, depth + 1, out);
    return out;
  }
  if (json && typeof json === "object") {
    const o = json as Record<string, unknown>;
    if (hasType(o, "Recipe")) out.push(o);
    for (const key of ["@graph", "mainEntity", "mainEntityOfPage", "itemListElement", "hasPart"]) {
      if (o[key] !== undefined) findRecipeNodes(o[key], depth + 1, out);
    }
  }
  return out;
}

/**
 * Obsah všetkých <script type="application/ld+json"> blokov ako rozparsované JSON hodnoty (neplatné sa preskočia).
 * Prehľadáva sa lineárne cez indexOf (žiadne regexy s vnoreným lenivým kvantifikátorom — vstup je nedôveryhodný a veľký).
 */
export function extractJsonLdBlocks(html: string): unknown[] {
  const out: unknown[] = [];
  const lower = html.toLowerCase();
  let pos = 0;
  while (out.length < 20) {
    const open = lower.indexOf("<script", pos);
    if (open === -1) break;
    const openEnd = lower.indexOf(">", open);
    if (openEnd === -1) break;
    const close = lower.indexOf("</script", openEnd);
    if (close === -1) break;
    pos = close + 8;
    const attrs = lower.slice(open, openEnd);
    if (!/\btype\s*=\s*["']?application\/ld\+json/.test(attrs)) continue;
    let body = html.slice(openEnd + 1, close).trim();
    if (!body || body.length > JSONLD_MAX_BLOCK_CHARS) continue;
    body = body.replace(/^<!--/, "").replace(/-->$/, "").replace(/^\/\*<!\[CDATA\[\*\//, "").replace(/\/\*\]\]>\*\/$/, "").replace(/^<!\[CDATA\[/, "").replace(/\]\]>$/, "").trim();
    try {
      out.push(JSON.parse(body));
    } catch {
      /* neplatný JSON — preskočiť */
    }
  }
  return out;
}

/** Prvý použiteľný recept zo stránky (JSON-LD), alebo null. */
export function parseJsonLdRecipe(html: string): ParsedJsonLdRecipe | null {
  for (const block of extractJsonLdBlocks(html)) {
    for (const node of findRecipeNodes(block)) {
      const parsed = parseRecipeNode(node);
      if (parsed) return parsed;
    }
  }
  return null;
}

export const PAGE_TEXT_MAX = 15_000;

const SKIP_TAGS = ["script", "style", "noscript", "template", "svg", "head", "nav", "footer", "aside", "form", "iframe", "button", "select"];

/** Vyhodí z HTML bloky <tag>…</tag> (lineárne cez indexOf; nezatvorený blok sa zahodí po koniec). */
function stripBlocks(html: string, tags: readonly string[]): string {
  let out = html;
  for (const tag of tags) {
    const lower = out.toLowerCase();
    const parts: string[] = [];
    let pos = 0;
    const open = `<${tag}`;
    const close = `</${tag}`;
    while (pos < out.length) {
      const i = lower.indexOf(open, pos);
      if (i === -1) break;
      // skutočná značka (nasleduje medzera, > alebo /), nie napr. <button2
      const next = lower.charAt(i + open.length);
      if (next && !/[\s>/]/.test(next)) {
        parts.push(out.slice(pos, i + open.length));
        pos = i + open.length;
        continue;
      }
      parts.push(out.slice(pos, i), " ");
      const c = lower.indexOf(close, i + open.length);
      if (c === -1) {
        pos = out.length;
        break;
      }
      const end = lower.indexOf(">", c);
      pos = end === -1 ? out.length : end + 1;
    }
    parts.push(out.slice(pos));
    out = parts.join("");
  }
  return out;
}

/** Hlavný obsah (<article>/<main>), ak existuje a je dosť veľký. */
function mainContent(html: string): string {
  const lower = html.toLowerCase();
  for (const tag of ["article", "main"]) {
    const i = lower.indexOf(`<${tag}`);
    if (i === -1) continue;
    const startEnd = lower.indexOf(">", i);
    const c = lower.indexOf(`</${tag}`, startEnd);
    if (startEnd !== -1 && c !== -1 && c - startEnd > 400) return html.slice(startEnd + 1, c);
  }
  return html;
}

/** Viditeľný text stránky (bez skriptov, štýlov, navigácie) zalomený po riadkoch, najviac `max` znakov. */
export function htmlToText(html: string, max = PAGE_TEXT_MAX): string {
  let s = html.replace(/<!--[\s\S]*?-->/g, " ");
  s = mainContent(stripBlocks(s, SKIP_TAGS));
  s = s
    .replace(/<\s*(br|hr)\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|ul|ol|h[1-6]|tr|section|table|header|figure|blockquote)\s*>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<[^>]*>/g, " ");
  s = replaceUnsafeChars(decodeEntities(s))
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.replace(/[^\S\n]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
  return s.slice(0, max);
}

export type ExtractedPage =
  | { kind: "jsonld"; recipe: ParsedJsonLdRecipe }
  | { kind: "text"; text: string };

/** Najprv schema.org Recipe, inak viditeľný text (pre AI). */
export function extractRecipeFromHtml(html: string): ExtractedPage {
  const recipe = parseJsonLdRecipe(html);
  if (recipe) return { kind: "jsonld", recipe };
  return { kind: "text", text: htmlToText(html) };
}

/** Telo stránky podľa typu obsahu: JSON(-LD) sa číta priamo, HTML cez extractRecipeFromHtml. */
export function extractRecipeFromBody(body: string, mime: string): ExtractedPage {
  if (mime.includes("json")) {
    try {
      for (const node of findRecipeNodes(JSON.parse(body))) {
        const recipe = parseRecipeNode(node);
        if (recipe) return { kind: "jsonld", recipe };
      }
    } catch {
      /* nie je platný JSON — spadne na text */
    }
    return { kind: "text", text: "" };
  }
  return extractRecipeFromHtml(body);
}
