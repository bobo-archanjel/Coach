// FitPilot — bezpečné načítanie cudzej stránky (import receptu z odkazu, migrácia 0095). Čistý Node modul bez Next/Supabase
// (testy: e2e/safeFetch.spec.ts). Ochrana proti SSRF:
//  * len http/https, žiadne prihlasovacie údaje v URL, len bežné porty (80, 443, 8080, 8443), žiadne „localhost“ ani
//    interné koncovky (.local, .internal …),
//  * hostiteľ sa preloží cez DNS a KAŽDÁ adresa musí byť verejná (nie súkromná, loopback, link-local, multicast,
//    vyhradená; IPv4-mapované a vložené IPv4 v IPv6 sa posudzujú podľa vloženej IPv4) — kontrola prebieha pri
//    pripájaní (vlastná `lookup` funkcia soketu), takže sa overená adresa aj použije (bez DNS rebindingu),
//  * presmerovania sa spracúvajú ručne (najviac 3) a každý cieľ prejde celou kontrolou odznova,
//  * časový limit ~8 s na celé stiahnutie, telo najviac ~2 MB (číta sa ako prúd a pri prekročení sa preruší;
//    limit platí aj pre rozbalené dáta gzip/deflate/br),
//  * prijíma sa len text/html, application/xhtml+xml, application/ld+json (a text/plain).

import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import zlib from "node:zlib";
import type { IncomingMessage } from "node:http";

export const SAFE_FETCH_TIMEOUT_MS = 8000;
export const SAFE_FETCH_MAX_BYTES = 2 * 1024 * 1024;
export const SAFE_FETCH_MAX_REDIRECTS = 3;
const ALLOWED_PORTS = new Set([80, 443, 8080, 8443]);
const ALLOWED_TYPES = ["text/html", "application/xhtml+xml", "application/ld+json", "text/plain"];

// ---------------------------------------------------------------- IP adresy

function parseIpv4(ip: string): number[] | null {
  if (!net.isIPv4(ip)) return null;
  return ip.split(".").map(Number);
}

/** Je IPv4 adresa verejne smerovateľná (nie súkromná / loopback / link-local / CGNAT / multicast / vyhradená)? */
export function isPublicIpv4(ip: string): boolean {
  const p = parseIpv4(ip);
  if (!p) return false;
  const [a, b, c] = p;
  if (a === 0) return false; // 0.0.0.0/8 „tento počítač“
  if (a === 10) return false; // súkromná 10/8
  if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT 100.64/10
  if (a === 127) return false; // loopback
  if (a === 169 && b === 254) return false; // link-local (aj cloud metadata 169.254.169.254)
  if (a === 172 && b >= 16 && b <= 31) return false; // súkromná 172.16/12
  if (a === 192 && b === 0 && c === 0) return false; // 192.0.0.0/24 IETF
  if (a === 192 && b === 0 && c === 2) return false; // dokumentácia
  if (a === 192 && b === 88 && c === 99) return false; // 6to4 relay
  if (a === 192 && b === 168) return false; // súkromná 192.168/16
  if (a === 198 && (b === 18 || b === 19)) return false; // benchmark 198.18/15
  if (a === 198 && b === 51 && c === 100) return false; // dokumentácia
  if (a === 203 && b === 0 && c === 113) return false; // dokumentácia
  if (a >= 224) return false; // multicast 224/4 + vyhradené 240/4 + broadcast
  return true;
}

/** IPv6 → 8 skupín po 16 bitov (null = neplatný zápis). Podporuje „::“, vloženú IPv4 na konci a zónu (%eth0 sa odreže). */
export function parseIpv6(input: string): number[] | null {
  let ip = input.trim();
  const zone = ip.indexOf("%");
  if (zone !== -1) ip = ip.slice(0, zone);
  if (!net.isIPv6(ip)) return null;
  let tail: number[] = [];
  const lastColon = ip.lastIndexOf(":");
  const maybeV4 = ip.slice(lastColon + 1);
  if (maybeV4.includes(".")) {
    const v4 = parseIpv4(maybeV4);
    if (!v4) return null;
    tail = [(v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]];
    ip = ip.slice(0, lastColon + 1) + "0:0";
  }
  const dbl = ip.split("::");
  if (dbl.length > 2) return null;
  const parse = (s: string) => (s === "" ? [] : s.split(":").map((h) => parseInt(h, 16)));
  const head = parse(dbl[0]);
  const rest = dbl.length === 2 ? parse(dbl[1]) : [];
  const groups = dbl.length === 2 ? [...head, ...Array(Math.max(0, 8 - head.length - rest.length)).fill(0), ...rest] : head;
  if (groups.length !== 8 || groups.some((g) => !Number.isInteger(g) || g < 0 || g > 0xffff)) return null;
  if (tail.length) {
    groups[6] = tail[0];
    groups[7] = tail[1];
  }
  return groups;
}

const v4FromGroups = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

/** Je IPv6 adresa verejná? Vložená IPv4 (mapovaná ::ffff:a.b.c.d, NAT64 64:ff9b::/96, 6to4 2002::/16, kompatibilná ::a.b.c.d) sa posudzuje ako IPv4. */
export function isPublicIpv6(ip: string): boolean {
  const g = parseIpv6(ip);
  if (!g) return false;
  const allZeroUpTo = (n: number) => g.slice(0, n).every((x) => x === 0);
  // ::ffff:0:0/96 (IPv4-mapované) a ::/96 (IPv4-kompatibilné, ::1 a :: sem patria tiež → IPv4 0.0.0.1 / 0.0.0.0 = neverejné)
  if (allZeroUpTo(5) && (g[5] === 0xffff || g[5] === 0)) return isPublicIpv4(v4FromGroups(g[6], g[7]));
  // NAT64 64:ff9b::/96
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return isPublicIpv4(v4FromGroups(g[6], g[7]));
  // 6to4 2002::/16 — vložená IPv4 je v bitoch 16–48
  if (g[0] === 0x2002) return isPublicIpv4(v4FromGroups(g[1], g[2]));
  // povolený je len globálny unicast 2000::/3
  if ((g[0] & 0xe000) !== 0x2000) return false;
  if (g[0] === 0x2001 && g[1] === 0x0db8) return false; // dokumentácia 2001:db8::/32
  if (g[0] === 0x2001 && g[1] === 0) return false; // Teredo 2001::/32
  if (g[0] === 0x2001 && (g[1] & 0xfff0) === 0x0010) return false; // ORCHID 2001:10::/28
  if (g[0] === 0x2001 && (g[1] & 0xfff0) === 0x0020) return false; // ORCHIDv2 2001:20::/28
  if (g[0] === 0x3fff && (g[1] & 0xf000) === 0) return false; // dokumentácia 3fff::/20
  return true;
}

/** Je IP adresa (v4 alebo v6) verejná? Čokoľvek, čo nie je platná IP, je neverejné. */
export function isPublicIp(ip: string): boolean {
  const s = ip.trim().replace(/^\[|\]$/g, "");
  if (net.isIPv4(s)) return isPublicIpv4(s);
  if (net.isIPv6(s.split("%")[0])) return isPublicIpv6(s);
  return false;
}

// ---------------------------------------------------------------- URL

export type UrlCheck =
  | { ok: true; url: URL }
  | { ok: false; code: "invalid" | "protocol" | "credentials" | "host" | "port" };

const BLOCKED_HOST_SUFFIXES = [".localhost", ".local", ".internal", ".intranet", ".lan", ".home", ".corp", ".private", ".localdomain"];

/** Základná kontrola URL (bez DNS): schéma, prihlasovacie údaje, port, zjavne interné názvy a IP literály. */
export function validateImportUrl(raw: string): UrlCheck {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text || text.length > 2000) return { ok: false, code: "invalid" };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, code: "invalid" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return { ok: false, code: "protocol" };
  if (url.username || url.password) return { ok: false, code: "credentials" };
  const port = url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80;
  if (!ALLOWED_PORTS.has(port)) return { ok: false, code: "port" };
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (!host) return { ok: false, code: "invalid" };
  // IP literál (WHATWG URL už previedol desiatkové/hex tvary na bodkovanú IPv4)
  if (net.isIP(host)) return isPublicIp(host) ? { ok: true, url } : { ok: false, code: "host" };
  if (host === "localhost" || BLOCKED_HOST_SUFFIXES.some((s) => host.endsWith(s)) || !host.includes(".")) return { ok: false, code: "host" };
  return { ok: true, url };
}

// ---------------------------------------------------------------- DNS

export type Resolver = (hostname: string) => Promise<string[]>;

/** Preloží hostiteľa na všetky jeho adresy (IP literál vráti sám). */
export const defaultResolver: Resolver = async (hostname) => {
  const host = hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) return [host];
  const res = await dns.promises.lookup(host, { all: true, verbatim: true });
  return res.map((r) => r.address);
};

/** Platí len, ak sa hostiteľ preložil a VŠETKY jeho adresy sú verejné. */
export async function hostResolvesPublic(hostname: string, resolve: Resolver = defaultResolver): Promise<boolean> {
  // IP literál sa nepreklada — posudzuje sa priamo (nezávisle od resolvera)
  const literal = hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(literal.split("%")[0])) return isPublicIp(literal);
  try {
    const addrs = await resolve(hostname);
    return addrs.length > 0 && addrs.every(isPublicIp);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- transport

export interface TransportResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  /** telo odpovede (už rozbalené podľa Content-Encoding); zrušenie = zahodenie prúdu */
  body: AsyncIterable<Uint8Array>;
  /** preruší spojenie */
  destroy: () => void;
}

export type Transport = (url: URL, opts: { signal: AbortSignal }) => Promise<TransportResponse>;

/** `lookup` soketu: preloží a odmietne neverejné adresy — overená adresa sa tak aj reálne použije. */
function safeLookup(
  hostname: string,
  options: dns.LookupOptions,
  cb: (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void,
): void {
  dns.lookup(hostname, { ...options, all: true }, (err, addrs) => {
    if (err) return cb(err, "", 4);
    const list = addrs as dns.LookupAddress[];
    if (list.length === 0 || !list.every((a) => isPublicIp(a.address))) {
      const e: NodeJS.ErrnoException = new Error("blocked address");
      e.code = "EBLOCKED";
      return cb(e, "", 4);
    }
    if (options.all) return cb(null, list);
    cb(null, list[0].address, list[0].family);
  });
}

function decodeStream(res: IncomingMessage): AsyncIterable<Uint8Array> {
  const enc = String(res.headers["content-encoding"] ?? "").toLowerCase().trim();
  if (enc === "gzip" || enc === "x-gzip") return res.pipe(zlib.createGunzip());
  if (enc === "deflate") return res.pipe(zlib.createInflate());
  if (enc === "br") return res.pipe(zlib.createBrotliDecompress());
  return res;
}

/** Skutočný transport: node:http(s) s kontrolou adresy pri pripájaní, bez cookies a bez automatických presmerovaní. */
export const nodeTransport: Transport = (url, { signal }) =>
  new Promise((resolve, reject) => {
    const lib = url.protocol === "https:" ? https : http;
    const req = lib.request(
      url,
      {
        method: "GET",
        lookup: safeLookup as never,
        signal,
        headers: {
          "user-agent": "FitPilotRecipeImport/1.0 (+https://fitpilot.app)",
          accept: "text/html,application/xhtml+xml,application/ld+json;q=0.9,text/plain;q=0.5",
          "accept-encoding": "gzip, deflate, br",
          "accept-language": "sk,cs;q=0.9,en;q=0.7",
        },
      },
      (res) => {
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers,
          body: decodeStream(res),
          destroy: () => res.destroy(),
        });
      },
    );
    req.on("error", reject);
    req.end();
  });

// ---------------------------------------------------------------- stiahnutie

export type SafeFetchError = "invalid" | "protocol" | "credentials" | "host" | "port" | "dns" | "redirect" | "status" | "contentType" | "tooLarge" | "timeout" | "network";

export type SafeFetchResult =
  | { ok: true; finalUrl: string; contentType: string; text: string }
  | { ok: false; code: SafeFetchError; status?: number };

export interface SafeFetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  transport?: Transport;
  resolver?: Resolver;
}

const headerOne = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

function charsetOf(contentType: string, headBytes: Uint8Array): string {
  const m = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType);
  if (m) return m[1].toLowerCase();
  const head = new TextDecoder("latin1").decode(headBytes.subarray(0, 2048));
  const meta = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(head);
  return meta ? meta[1].toLowerCase() : "utf-8";
}

function decodeBody(bytes: Uint8Array, contentType: string): string {
  const cs = charsetOf(contentType, bytes);
  try {
    return new TextDecoder(cs).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

/**
 * Bezpečne stiahne stránku ako text. Každý krok (aj každé presmerovanie) prejde validateImportUrl + DNS kontrolou;
 * odpoveď sa číta ako prúd a pri prekročení limitu sa preruší.
 */
export async function safeFetchText(rawUrl: string, options: SafeFetchOptions = {}): Promise<SafeFetchResult> {
  const timeoutMs = options.timeoutMs ?? SAFE_FETCH_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? SAFE_FETCH_MAX_BYTES;
  const maxRedirects = options.maxRedirects ?? SAFE_FETCH_MAX_REDIRECTS;
  const transport = options.transport ?? nodeTransport;
  const resolver = options.resolver ?? defaultResolver;

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    let current = rawUrl;
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const check = validateImportUrl(current);
      if (!check.ok) return { ok: false, code: check.code };
      if (!(await hostResolvesPublic(check.url.hostname, resolver))) return { ok: false, code: "dns" };

      let res: TransportResponse;
      try {
        res = await transport(check.url, { signal: controller.signal });
      } catch {
        return { ok: false, code: timedOut ? "timeout" : "network" };
      }

      if (res.status >= 300 && res.status < 400) {
        res.destroy();
        const loc = headerOne(res.headers.location);
        if (!loc || hop === maxRedirects) return { ok: false, code: "redirect" };
        try {
          current = new URL(loc, check.url).toString();
        } catch {
          return { ok: false, code: "redirect" };
        }
        continue;
      }
      if (res.status < 200 || res.status >= 300) {
        res.destroy();
        return { ok: false, code: "status", status: res.status };
      }

      const contentType = headerOne(res.headers["content-type"]).toLowerCase();
      const mime = contentType.split(";")[0].trim();
      if (!ALLOWED_TYPES.includes(mime)) {
        res.destroy();
        return { ok: false, code: "contentType" };
      }
      const declared = Number(headerOne(res.headers["content-length"]));
      if (Number.isFinite(declared) && declared > maxBytes && !headerOne(res.headers["content-encoding"])) {
        res.destroy();
        return { ok: false, code: "tooLarge" };
      }

      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        for await (const chunk of res.body) {
          size += chunk.byteLength;
          if (size > maxBytes) {
            res.destroy();
            return { ok: false, code: "tooLarge" };
          }
          chunks.push(chunk);
        }
      } catch {
        res.destroy();
        return { ok: false, code: timedOut ? "timeout" : "network" };
      }
      const bytes = new Uint8Array(size);
      let off = 0;
      for (const c of chunks) {
        bytes.set(c, off);
        off += c.byteLength;
      }
      return { ok: true, finalUrl: check.url.toString(), contentType: mime, text: decodeBody(bytes, contentType) };
    }
    return { ok: false, code: "redirect" };
  } finally {
    clearTimeout(timer);
  }
}
