// Lom svetla (lensing) pre Liquid Glass na webe — zjednodušený port refraction.js zo skillu
// apple-liquid-glass (MIT licencia, © autori skillu). Len „backdrop“ režim: SVG displacement
// filter použitý ako backdrop-filter, funguje v Chromiu (Chrome, Edge, Android WebView).
// Lom je drahý (filter sa prepočítava pri každom posune), preto ho používajú len dva prvky: spodná
// záložková lišta klienta a horná lišta trénera na mobile. Inde (Safari, Firefox) sa nič nemení a ostáva bežný blur z .glass. Pri zníženej priehľadnosti
// alebo vyššom kontraste sa efekt vypína.

const SVG_NS = "http://www.w3.org/2000/svg";
let defs: SVGDefsElement | null = null;
let counter = 0;

function isChromium(): boolean {
  const brands = (navigator as Navigator & { userAgentData?: { brands: { brand: string }[] } }).userAgentData?.brands;
  if (brands?.some((b) => /Chromium/.test(b.brand))) return true;
  const ua = navigator.userAgent;
  return /Chrome\/\d+/.test(ua) && !/Firefox|FxiOS|EdgiOS|CriOS/.test(ua);
}

const MQ_RT = "(prefers-reduced-transparency: reduce)";
const MQ_CONTRAST = "(prefers-contrast: more)";

export function refractionSupported(): boolean {
  if (typeof window === "undefined" || !isChromium()) return false;
  if (!window.CSS?.supports("backdrop-filter", "url(#a)")) return false;
  return !window.matchMedia(MQ_RT).matches && !window.matchMedia(MQ_CONTRAST).matches;
}

function ensureDefs(): SVGDefsElement {
  if (defs && defs.isConnected) return defs;
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;pointer-events:none";
  defs = document.createElementNS(SVG_NS, "defs");
  svg.appendChild(defs);
  document.body.appendChild(svg);
  return defs;
}

/** Vzdialenosť bodu od zaobleného obdĺžnika so stredom v 0,0 (záporná vnútri) + normála von. */
function field(x: number, y: number, hw: number, hh: number, r: number) {
  const qx = Math.abs(x) - (hw - r);
  const qy = Math.abs(y) - (hh - r);
  const sx = x < 0 ? -1 : 1;
  const sy = y < 0 ? -1 : 1;
  if (qx > 0 && qy > 0) {
    const len = Math.hypot(qx, qy) || 1;
    return { d: len - r, nx: (qx / len) * sx, ny: (qy / len) * sy };
  }
  if (qx > qy) return { d: qx - r, nx: sx, ny: 0 };
  return { d: qy - r, nx: 0, ny: sy };
}

/** Mapa posunu: R = posun x, G = posun y, 128 = bez posunu. Na okraji (bezel) sa vzorkuje zvnútra. */
function buildMap(fw: number, fh: number, radius: number, bezel: number): string {
  // mapa v polovičnom rozlíšení (feImage ju natiahne) — 4× menej pixelov na výpočet aj na filter
  const w = Math.max(8, Math.round(fw / 2));
  const h = Math.max(8, Math.round(fh / 2));
  radius /= 2;
  bezel /= 2;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  const img = ctx.createImageData(w, h);
  const hw = w / 2;
  const hh = h / 2;
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const f = field(px + 0.5 - hw, py + 0.5 - hh, hw, hh, radius);
      const inside = -f.d;
      let vx = 0;
      let vy = 0;
      if (inside < bezel && inside > -1) {
        const t = 1 - Math.max(0, inside) / bezel;
        const m = Math.pow(t * t * (3 - 2 * t), 1.6);
        vx = -f.nx * m;
        vy = -f.ny * m;
      }
      const i = (py * w + px) * 4;
      img.data[i] = Math.round(128 + vx * 127);
      img.data[i + 1] = Math.round(128 + vy * 127);
      img.data[i + 2] = 128;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL("image/png");
}

export type RefractionOptions = { strength?: number; blur?: number };

/** Zapne lom na elemente; vráti funkciu na vypnutie. Bezpečné volať aj tam, kde sa nepodporuje. */
export function attachRefraction(el: HTMLElement, opts: RefractionOptions = {}): () => void {
  const { strength = 1, blur = 8 } = opts;
  let id: string | null = null;
  let lastKey = "";

  function clear() {
    if (id) document.getElementById(id)?.remove();
    id = null;
    lastKey = "";
    el.style.removeProperty("backdrop-filter");
    el.style.removeProperty("-webkit-backdrop-filter");
  }

  function apply() {
    if (!refractionSupported()) return clear();
    const rect = el.getBoundingClientRect();
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    if (w < 8 || h < 8) return;
    const radius = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, w / 2, h / 2);
    const bezel = Math.min(Math.max(8, Math.min(14, radius * 0.4 || 10)), Math.min(w, h) * 0.3);
    const scale = Math.round(bezel * 1.1 * strength);
    const key = [w, h, radius, bezel, scale].join("|");
    if (key === lastKey) return;
    lastKey = key;

    if (id) document.getElementById(id)?.remove();
    id = id ?? `lg-refract-${++counter}`;
    const filter = document.createElementNS(SVG_NS, "filter");
    filter.setAttribute("id", id);
    filter.setAttribute("x", "0");
    filter.setAttribute("y", "0");
    filter.setAttribute("width", String(w));
    filter.setAttribute("height", String(h));
    filter.setAttribute("filterUnits", "userSpaceOnUse");
    filter.setAttribute("color-interpolation-filters", "sRGB");
    const node = (tag: string, attrs: Record<string, string | number>) => {
      const n = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
      filter.appendChild(n);
    };
    // jediný prechod: mapa posunu → jeden feDisplacementMap (bez farebnej disperzie — tá stála 3 prechody)
    node("feImage", { href: buildMap(w, h, radius, bezel), x: 0, y: 0, width: w, height: h, preserveAspectRatio: "none", result: "map" });
    node("feDisplacementMap", { in: "SourceGraphic", in2: "map", scale, xChannelSelector: "R", yChannelSelector: "G" });
    ensureDefs().appendChild(filter);

    const value = `url(#${id}) blur(${blur}px) saturate(150%)`;
    el.style.setProperty("backdrop-filter", value);
    el.style.setProperty("-webkit-backdrop-filter", value);
  }

  apply();
  const ro = new ResizeObserver(apply);
  ro.observe(el);
  const mqs = [window.matchMedia(MQ_RT), window.matchMedia(MQ_CONTRAST)];
  mqs.forEach((m) => m.addEventListener("change", apply));
  return () => {
    ro.disconnect();
    mqs.forEach((m) => m.removeEventListener("change", apply));
    clear();
  };
}
