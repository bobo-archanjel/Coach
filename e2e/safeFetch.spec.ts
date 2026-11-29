// i18n-ignore-file: testovacie vety (SK) pre bezpečné sťahovanie stránok
import { test, expect } from "@playwright/test";
import {
  hostResolvesPublic,
  isPublicIp,
  isPublicIpv4,
  isPublicIpv6,
  parseIpv6,
  safeFetchText,
  validateImportUrl,
  type Resolver,
  type Transport,
  type TransportResponse,
} from "../lib/safeFetch";

/** SSRF ochrana importu receptu z odkazu (lib/safeFetch.ts). Čisté testy — žiadna sieť, DNS ani transport sa nevolajú naozaj. */

test.describe("IPv4: neverejné rozsahy", () => {
  for (const ip of [
    "0.0.0.0",
    "0.1.2.3",
    "10.0.0.1",
    "10.255.255.255",
    "100.64.0.1",
    "100.127.255.254",
    "127.0.0.1",
    "127.1.2.3",
    "169.254.169.254",
    "172.16.0.1",
    "172.31.255.255",
    "192.0.0.8",
    "192.0.2.5",
    "192.168.1.1",
    "198.18.0.1",
    "198.19.255.255",
    "198.51.100.7",
    "203.0.113.9",
    "224.0.0.1",
    "239.255.255.250",
    "240.0.0.1",
    "255.255.255.255",
  ]) {
    test(`${ip} je neverejná`, () => expect(isPublicIpv4(ip)).toBe(false));
  }
  for (const ip of ["8.8.8.8", "1.1.1.1", "93.184.216.34", "172.15.0.1", "172.32.0.1", "100.63.255.255", "100.128.0.1", "198.17.0.1", "198.20.0.1", "11.0.0.1", "169.253.0.1"]) {
    test(`${ip} je verejná`, () => expect(isPublicIpv4(ip)).toBe(true));
  }
  test("neplatné zápisy nie sú verejné", () => {
    for (const bad of ["", "abc", "256.1.1.1", "1.2.3", "1.2.3.4.5", "01.2.3.4x"]) expect(isPublicIpv4(bad)).toBe(false);
  });
});

test.describe("IPv6: neverejné rozsahy a vložená IPv4", () => {
  for (const ip of [
    "::",
    "::1",
    "fe80::1",
    "fe80::abcd%eth0",
    "fc00::1",
    "fd12:3456:789a::1",
    "ff02::1",
    "ff00::",
    "fec0::1",
    "2001:db8::1",
    "2001::1",
    "2002:7f00:0001::1", // 6to4 s vloženou 127.0.0.1
    "2002:0a00:0001::", // 6to4 s vloženou 10.0.0.1
    "::ffff:127.0.0.1", // IPv4-mapované
    "::ffff:10.0.0.1",
    "::ffff:169.254.169.254",
    "::ffff:7f00:1", // mapované v hex zápise
    "::ffff:c0a8:0101", // 192.168.1.1
    "::7f00:1", // IPv4-kompatibilné
    "64:ff9b::7f00:1", // NAT64 na loopback
    "64:ff9b::a00:1",
    "100::1",
    "3fff::1",
  ]) {
    test(`${ip} je neverejná`, () => expect(isPublicIpv6(ip)).toBe(false));
  }
  for (const ip of ["2606:4700:4700::1111", "2a00:1450:4014:80b::200e", "::ffff:8.8.8.8", "64:ff9b::808:808", "2002:0808:0808::1"]) {
    test(`${ip} je verejná`, () => expect(isPublicIpv6(ip)).toBe(true));
  }
  test("parseIpv6 rozbalí skrátené zápisy", () => {
    expect(parseIpv6("::1")).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
    expect(parseIpv6("::ffff:1.2.3.4")).toEqual([0, 0, 0, 0, 0, 0xffff, 0x0102, 0x0304]);
    expect(parseIpv6("2001:db8::ff00:42:8329")).toEqual([0x2001, 0xdb8, 0, 0, 0, 0xff00, 0x42, 0x8329]);
    expect(parseIpv6("not-an-ip")).toBeNull();
  });
  test("isPublicIp rozlišuje v4/v6 a zátvorky", () => {
    expect(isPublicIp("8.8.8.8")).toBe(true);
    expect(isPublicIp("[::1]")).toBe(false);
    expect(isPublicIp("[2606:4700:4700::1111]")).toBe(true);
    expect(isPublicIp("example.com")).toBe(false);
  });
});

test.describe("validateImportUrl", () => {
  test("povolí bežné verejné adresy", () => {
    for (const u of ["https://example.com/recept", "http://example.com/", "https://www.varecha.sk/recept/abc?x=1#y", "https://example.com:8443/x", "https://8.8.8.8/x"]) {
      expect(validateImportUrl(u).ok, u).toBe(true);
    }
  });
  test("zamietne schémy mimo http/https", () => {
    for (const u of ["file:///etc/passwd", "ftp://example.com/x", "gopher://example.com", "javascript:alert(1)", "data:text/html,hi"]) {
      const r = validateImportUrl(u);
      expect(r.ok, u).toBe(false);
    }
    expect(validateImportUrl("ftp://example.com/x")).toEqual({ ok: false, code: "protocol" });
  });
  test("zamietne prihlasovacie údaje v URL", () => {
    expect(validateImportUrl("https://user:pw@example.com/")).toEqual({ ok: false, code: "credentials" });
    expect(validateImportUrl("https://user@example.com/")).toEqual({ ok: false, code: "credentials" });
  });
  test("zamietne neplatné a prázdne vstupy", () => {
    for (const u of ["", "   ", "nie je url", "https://", "http://exa mple.com", "x".repeat(2100)]) expect(validateImportUrl(u).ok, u).toBe(false);
  });
  test("zamietne localhost, interné názvy a IP literály v neverejných rozsahoch", () => {
    for (const u of [
      "http://localhost/",
      "http://LOCALHOST:8080/",
      "http://app.localhost/",
      "http://printer.local/",
      "http://db.internal/",
      "http://intranet/",
      "http://127.0.0.1/",
      "http://0.0.0.0/",
      "http://10.1.2.3/",
      "http://192.168.0.10/",
      "http://169.254.169.254/latest/meta-data/",
      "http://[::1]/",
      "http://[::ffff:127.0.0.1]/",
      "http://[fe80::1]/",
      "http://[fd00::1]/",
      // alternatívne zápisy IPv4, ktoré WHATWG URL prevedie na bodkovanú 127.0.0.1
      "http://2130706433/",
      "http://0x7f000001/",
      "http://0177.0.0.1/",
      "http://127.1/",
    ]) {
      expect(validateImportUrl(u).ok, u).toBe(false);
    }
  });
  test("povolené sú len bežné porty", () => {
    for (const u of ["http://example.com:22/", "http://example.com:6379/", "https://example.com:3000/", "http://example.com:25/"]) {
      expect(validateImportUrl(u), u).toEqual({ ok: false, code: "port" });
    }
    expect(validateImportUrl("http://example.com:8080/").ok).toBe(true);
  });
});

// ---------------------------------------------------------------- safeFetchText s falošným transportom a DNS

const ok = (body: string, headers: Record<string, string> = { "content-type": "text/html; charset=utf-8" }, status = 200): TransportResponse => ({
  status,
  headers,
  body: (async function* () {
    yield new TextEncoder().encode(body);
  })(),
  destroy: () => undefined,
});

const redirect = (to: string, status = 302): TransportResponse => ({
  status,
  headers: { location: to },
  body: (async function* () {
    /* prázdne */
  })(),
  destroy: () => undefined,
});

const dnsMap = (table: Record<string, string[]>): Resolver => async (host) => {
  const r = table[host];
  if (!r) throw new Error("ENOTFOUND");
  return r;
};

test.describe("hostResolvesPublic", () => {
  test("verejná adresa prejde, jedna neverejná zo skupiny zamietne celý hostiteľ", async () => {
    const resolve = dnsMap({ "ok.example": ["93.184.216.34"], "mixed.example": ["93.184.216.34", "10.0.0.5"], "v6.example": ["::1"], "mapped.example": ["::ffff:127.0.0.1"] });
    expect(await hostResolvesPublic("ok.example", resolve)).toBe(true);
    expect(await hostResolvesPublic("mixed.example", resolve)).toBe(false);
    expect(await hostResolvesPublic("v6.example", resolve)).toBe(false);
    expect(await hostResolvesPublic("mapped.example", resolve)).toBe(false);
    expect(await hostResolvesPublic("neexistuje.example", resolve)).toBe(false);
  });
  test("IP literál sa nepreklada a posudzuje sa priamo", async () => {
    const never: Resolver = async () => {
      throw new Error("nemá sa volať");
    };
    expect(await hostResolvesPublic("8.8.8.8", never)).toBe(true);
    expect(await hostResolvesPublic("127.0.0.1", never)).toBe(false);
    expect(await hostResolvesPublic("[::1]", never)).toBe(false);
  });
});

test.describe("safeFetchText", () => {
  const resolver = dnsMap({
    "good.example": ["93.184.216.34"],
    "other.example": ["93.184.216.35"],
    "evil.example": ["10.0.0.7"],
    "rebind.example": ["93.184.216.34", "127.0.0.1"],
  });

  test("stiahne text/html a dekóduje ho", async () => {
    const transport: Transport = async () => ok("<html><body>Recept</body></html>");
    const res = await safeFetchText("https://good.example/r", { transport, resolver });
    expect(res).toMatchObject({ ok: true, contentType: "text/html", text: "<html><body>Recept</body></html>" });
  });

  test("prijme aj application/ld+json", async () => {
    const transport: Transport = async () => ok("{}", { "content-type": "application/ld+json" });
    expect((await safeFetchText("https://good.example/r", { transport, resolver })).ok).toBe(true);
  });

  test("zamietne neplatnú URL ešte pred transportom", async () => {
    let called = false;
    const transport: Transport = async () => {
      called = true;
      return ok("x");
    };
    expect(await safeFetchText("file:///etc/passwd", { transport, resolver })).toMatchObject({ ok: false, code: "protocol" });
    expect(await safeFetchText("http://127.0.0.1/", { transport, resolver })).toMatchObject({ ok: false, code: "host" });
    expect(called).toBe(false);
  });

  test("zamietne hostiteľa, ktorý sa preloží na neverejnú adresu (aj čiastočne)", async () => {
    let called = false;
    const transport: Transport = async () => {
      called = true;
      return ok("x");
    };
    expect(await safeFetchText("https://evil.example/", { transport, resolver })).toMatchObject({ ok: false, code: "dns" });
    expect(await safeFetchText("https://rebind.example/", { transport, resolver })).toMatchObject({ ok: false, code: "dns" });
    expect(await safeFetchText("https://neexistuje.example/", { transport, resolver })).toMatchObject({ ok: false, code: "dns" });
    expect(called).toBe(false);
  });

  test("sleduje presmerovania ručne a každý cieľ kontroluje znova", async () => {
    const seen: string[] = [];
    const transport: Transport = async (url) => {
      seen.push(url.toString());
      if (url.hostname === "good.example") return redirect("https://other.example/ciel");
      return ok("cielova stranka");
    };
    const res = await safeFetchText("https://good.example/start", { transport, resolver });
    expect(res).toMatchObject({ ok: true, text: "cielova stranka", finalUrl: "https://other.example/ciel" });
    expect(seen).toEqual(["https://good.example/start", "https://other.example/ciel"]);
  });

  test("presmerovanie na interný cieľ sa zamietne (SSRF cez redirect)", async () => {
    for (const target of ["http://127.0.0.1/admin", "http://169.254.169.254/latest/meta-data/", "https://evil.example/x", "http://[::1]/", "file:///etc/passwd", "http://localhost/"]) {
      const seen: string[] = [];
      const transport: Transport = async (url) => {
        seen.push(url.hostname);
        return redirect(target);
      };
      const res = await safeFetchText("https://good.example/start", { transport, resolver });
      expect(res.ok, target).toBe(false);
      expect(seen, target).toEqual(["good.example"]); // k internému cieľu sa transport vôbec nezavolal
    }
  });

  test("relatívne presmerovanie sa vyhodnotí voči aktuálnej URL", async () => {
    const transport: Transport = async (url) => (url.pathname === "/a" ? redirect("/b") : ok(`path=${url.pathname}`));
    const res = await safeFetchText("https://good.example/a", { transport, resolver });
    expect(res).toMatchObject({ ok: true, text: "path=/b" });
  });

  test("najviac 3 presmerovania", async () => {
    let n = 0;
    const transport: Transport = async () => {
      n++;
      return redirect(`https://good.example/hop${n}`);
    };
    expect(await safeFetchText("https://good.example/", { transport, resolver })).toMatchObject({ ok: false, code: "redirect" });
    expect(n).toBe(4); // pôvodná požiadavka + 3 presmerovania
    // presne 3 presmerovania ešte prejdú
    let m = 0;
    const transport3: Transport = async () => {
      m++;
      return m <= 3 ? redirect(`https://good.example/h${m}`) : ok("hotovo");
    };
    expect(await safeFetchText("https://good.example/", { transport: transport3, resolver })).toMatchObject({ ok: true, text: "hotovo" });
  });

  test("presmerovanie bez Location je chyba", async () => {
    const transport: Transport = async () => ({ status: 302, headers: {}, body: (async function* () {})(), destroy: () => undefined });
    expect(await safeFetchText("https://good.example/", { transport, resolver })).toMatchObject({ ok: false, code: "redirect" });
  });

  test("zamietne iné typy obsahu (obrázok, PDF, JSON bez ld)", async () => {
    for (const ct of ["image/png", "application/pdf", "application/json", "application/octet-stream", ""]) {
      const transport: Transport = async () => ok("x", { "content-type": ct });
      expect(await safeFetchText("https://good.example/", { transport, resolver }), ct).toMatchObject({ ok: false, code: "contentType" });
    }
  });

  test("HTTP chyby sa hlásia so stavom", async () => {
    const transport: Transport = async () => ok("nenajdene", { "content-type": "text/html" }, 404);
    expect(await safeFetchText("https://good.example/", { transport, resolver })).toEqual({ ok: false, code: "status", status: 404 });
  });

  test("telo nad limit sa preruší (prúd sa nečíta celý)", async () => {
    let pulled = 0;
    let destroyed = false;
    const transport: Transport = async () => ({
      status: 200,
      headers: { "content-type": "text/html" },
      body: (async function* () {
        for (let i = 0; i < 1000; i++) {
          pulled++;
          yield new Uint8Array(1024);
        }
      })(),
      destroy: () => {
        destroyed = true;
      },
    });
    const res = await safeFetchText("https://good.example/", { transport, resolver, maxBytes: 10 * 1024 });
    expect(res).toMatchObject({ ok: false, code: "tooLarge" });
    expect(pulled).toBeLessThan(20);
    expect(destroyed).toBe(true);
  });

  test("deklarovaný Content-Length nad limit sa zamietne bez čítania", async () => {
    let pulled = 0;
    const transport: Transport = async () => ({
      status: 200,
      headers: { "content-type": "text/html", "content-length": "99999999" },
      body: (async function* () {
        pulled++;
        yield new Uint8Array(1);
      })(),
      destroy: () => undefined,
    });
    expect(await safeFetchText("https://good.example/", { transport, resolver })).toMatchObject({ ok: false, code: "tooLarge" });
    expect(pulled).toBe(0);
  });

  test("časový limit: pomalý transport skončí kódom timeout", async () => {
    const transport: Transport = (_url, { signal }) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("aborted")));
      });
    const t0 = Date.now();
    const res = await safeFetchText("https://good.example/", { transport, resolver, timeoutMs: 150 });
    expect(res).toMatchObject({ ok: false, code: "timeout" });
    expect(Date.now() - t0).toBeLessThan(2000);
  });

  test("chyba siete sa hlási ako network", async () => {
    const transport: Transport = async () => {
      throw new Error("ECONNRESET");
    };
    expect(await safeFetchText("https://good.example/", { transport, resolver })).toMatchObject({ ok: false, code: "network" });
  });

  test("dekóduje kódovanie z hlavičky (windows-1250)", async () => {
    const bytes = Uint8Array.from([0x52, 0x65, 0x63, 0x65, 0x70, 0x74, 0x20, 0xe8]); // „Recept č“ v cp1250
    const transport: Transport = async () => ({
      status: 200,
      headers: { "content-type": "text/html; charset=windows-1250" },
      body: (async function* () {
        yield bytes;
      })(),
      destroy: () => undefined,
    });
    const res = await safeFetchText("https://good.example/", { transport, resolver });
    expect(res).toMatchObject({ ok: true, text: "Recept č" });
  });
});
