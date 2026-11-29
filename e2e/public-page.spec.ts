// i18n-ignore-file: testy verejnej stránky trénera a záujemcov — čisté testy bez siete a bez DB (vymyslené mená a texty)
import { test, expect } from "@playwright/test";
import { readFileSync, readdirSync } from "node:fs";
import { HANDLE_MAX, HANDLE_MIN, RESERVED_HANDLES, isHandleShape, isReservedHandle, normalizeHandle, validateHandle } from "../lib/publicPage/handle";
import { EXTERNAL_REL, SOCIAL_KINDS, readSocials, validateSocialUrl, validateSocials } from "../lib/publicPage/socials";
import { LIMITS, parseTags, readServices, validateProfile } from "../lib/publicPage/profile";
import {
  LEAD_GOALS,
  LEAD_SERVICE_MAX,
  LEAD_SUBMIT_LIMITS,
  canSetStatus,
  cleanPhone,
  countLinks,
  decideLeadSubmit,
  isLeadStatus,
  resolveLeadService,
  statusAfterInvite,
  validateLead,
  LEAD_STATUSES,
} from "../lib/publicPage/leads";
import { applyTierLook, effectiveLook, hasFullPageLook, isActiveTier, isPageVisible, pageState } from "../lib/publicPage/visibility";
import { DEFAULT_PALETTE } from "../lib/publicPage/palettes";
import { DEFAULT_TEMPLATE } from "../lib/publicPage/templates";
import { deriveBrandTheme } from "../lib/branding/colors";
import type { PublicPageData } from "../lib/publicPage/types";
import { DESCRIPTION_MAX, buildPageMetadata, pageCanonical, pageDescription } from "../lib/publicPage/seo";
import { renderLeadMail } from "../lib/mail/templates";
import { applyDismissals, attentionTotal, buildAttentionItems } from "../lib/dashboard/attention";
import { effectiveTier, type SubscriptionRow } from "../lib/billing/entitlements";
import { isOwnBrandPath, brandObjectPath } from "../lib/branding/image";
import skPublic from "../messages/sk/publicPage.json";
import csPublic from "../messages/cs/publicPage.json";

/** Verejná stránka trénera (branding bod 3): handle, odkazy, obsah, formulár záujemcu, limity, stavy, viditeľnosť, SEO. */

const TRAINER = "11111111-1111-4111-8111-111111111111";
const UUID = "33333333-3333-4333-8333-333333333333";
const NOW = new Date("2026-12-01T12:00:00Z");

// ------------------------------------------------------------------ handle

test.describe("handle", () => {
  test("platné adresy (3–30 znakov, a-z, 0-9, pomlčka vnútri)", () => {
    for (const h of ["fitsmajom", "maja-fit", "a1b", "tomas-2026-fit", "x".repeat(HANDLE_MAX)]) {
      const r = validateHandle(h);
      expect(r.ok, h).toBe(true);
    }
    expect(HANDLE_MIN).toBe(3);
    expect(HANDLE_MAX).toBe(30);
  });

  test("zjednotí veľkosť písmen a medzery", () => {
    expect(normalizeHandle("  FitSMajom ")).toBe("fitsmajom");
    expect(validateHandle("  Maja-Fit ")).toEqual({ ok: true, value: "maja-fit" });
    expect(normalizeHandle(42)).toBe("");
  });

  test("zlý tvar: dĺžka, diakritika, pomlčky, znaky", () => {
    expect(validateHandle("ab")).toEqual({ ok: false, code: "handleTooShort" });
    expect(validateHandle("")).toEqual({ ok: false, code: "handleTooShort" });
    expect(validateHandle("x".repeat(HANDLE_MAX + 1))).toEqual({ ok: false, code: "handleTooLong" });
    for (const bad of ["majka_fit", "mája", "-maja", "maja-", "maja--fit", "ma ja", "maja.fit", "maja/fit", "maja@fit", "<script>", "../x", "m%20a"]) {
      expect(validateHandle(bad), bad).toEqual({ ok: false, code: "handleInvalid" });
    }
  });

  test("rezervované slová a „fitpilot“ kdekoľvek", () => {
    for (const r of ["admin", "api", "portal", "dashboard", "prihlasenie", "t", "www", "fitpilot", "support", "nahlad", "pozvanka", "nastavenia"]) {
      expect(isReservedHandle(r), r).toBe(true);
    }
    expect(validateHandle("admin")).toEqual({ ok: false, code: "handleReserved" });
    expect(validateHandle("Support")).toEqual({ ok: false, code: "handleReserved" });
    expect(validateHandle("fitpilot-maja")).toEqual({ ok: false, code: "handleReserved" });
    expect(validateHandle("mojfitpilot")).toEqual({ ok: false, code: "handleReserved" });
    expect(validateHandle("fitsmajom").ok).toBe(true);
  });

  test("tvar z URL (pred dopytom do DB) a zoznam rezervovaných zhodný s migráciou 0083", () => {
    expect(isHandleShape("fitsmajom")).toBe(true);
    expect(isHandleShape("Fit")).toBe(false);
    expect(isHandleShape("ab")).toBe(false);
    expect(isHandleShape("a--b")).toBe(false);
    const sql = readFileSync("supabase/migrations/0083_trainer_public_page.sql", "utf8");
    for (const r of RESERVED_HANDLES) expect(sql, r).toContain(`'${r}'`);
    const quoted = [...sql.matchAll(/handle <> all \(array\[([\s\S]*?)\]\)/g)][0][1].match(/'[^']+'/g) ?? [];
    expect(quoted.length).toBe(RESERVED_HANDLES.length);
  });
});

// ------------------------------------------------------------------ odkazy

test.describe("odkazy na siete a web", () => {
  test("platné: https, správna sieť, doplní schému a vyčistí hash", () => {
    expect(validateSocialUrl("instagram", "https://www.instagram.com/maja_fit")).toEqual({ ok: true, value: "https://www.instagram.com/maja_fit" });
    expect(validateSocialUrl("instagram", "instagram.com/maja")).toEqual({ ok: true, value: "https://instagram.com/maja" });
    expect(validateSocialUrl("youtube", "https://youtu.be/abc123#t=1")).toEqual({ ok: true, value: "https://youtu.be/abc123" });
    expect(validateSocialUrl("facebook", "https://m.facebook.com/maja")).toEqual({ ok: true, value: "https://m.facebook.com/maja" });
    expect(validateSocialUrl("tiktok", "https://www.tiktok.com/@maja")).toEqual({ ok: true, value: "https://www.tiktok.com/@maja" });
    expect(validateSocialUrl("web", "https://moja-stranka.sk/o-mne?x=1")).toEqual({ ok: true, value: "https://moja-stranka.sk/o-mne?x=1" });
  });

  test("prázdne = bez odkazu", () => {
    expect(validateSocialUrl("web", "")).toEqual({ ok: true, value: null });
    expect(validateSocialUrl("web", "   ")).toEqual({ ok: true, value: null });
    expect(validateSocialUrl("web", undefined)).toEqual({ ok: true, value: null });
  });

  test("zakázané schémy a nebezpečné tvary", () => {
    for (const bad of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "data:text/html;base64,AAAA",
      "http://moja-stranka.sk",
      "ftp://moja-stranka.sk",
      "//moja-stranka.sk",
      "https://user:pass@moja-stranka.sk",
      "https://moja-stranka.sk:8443/x",
      "https://localhost/x",
      "https://127.0.0.1/x",
      "https://moja stranka.sk",
      "https://moja-stranka.sk/\"onmouseover=\"x",
      "https://moja-stranka.sk/<script>",
      "https://" + "a".repeat(250) + ".sk",
    ]) {
      expect(validateSocialUrl("web", bad), bad).toEqual({ ok: false, code: "socialInvalid" });
    }
  });

  test("sociálna sieť musí mať doménu tej siete (nie zástupná adresa ani podobná doména)", () => {
    expect(validateSocialUrl("instagram", "https://evil.example/instagram.com")).toEqual({ ok: false, code: "socialHost" });
    expect(validateSocialUrl("instagram", "https://instagram.com.evil.example/x")).toEqual({ ok: false, code: "socialHost" });
    expect(validateSocialUrl("instagram", "https://notinstagram.com/x")).toEqual({ ok: false, code: "socialHost" });
    expect(validateSocialUrl("facebook", "https://instagram.com/x")).toEqual({ ok: false, code: "socialHost" });
    expect(validateSocialUrl("youtube", "https://vimeo.com/1")).toEqual({ ok: false, code: "socialHost" });
  });

  test("celý objekt: neznáme kľúče sa ignorujú, chyba nesie sieť; čítanie z DB potichu vynechá zlé", () => {
    const ok = validateSocials({ instagram: "instagram.com/maja", web: "https://x.sk", evil: "https://x.sk" });
    expect(ok).toEqual({ ok: true, value: { instagram: "https://instagram.com/maja", web: "https://x.sk/" } });
    expect(validateSocials({ instagram: "javascript:1" })).toEqual({ ok: false, code: "socialInvalid", kind: "instagram" });
    expect(readSocials({ instagram: "javascript:1", web: "https://x.sk" })).toEqual({ web: "https://x.sk/" });
    expect(readSocials(null)).toEqual({});
    expect(SOCIAL_KINDS).toEqual(["instagram", "facebook", "tiktok", "youtube", "web"]);
  });
});

// ------------------------------------------------------------------ obsah stránky

const base = { headline: "Tréner", bio: "Ahoj", location: "Bratislava", online: false, specializations: "", socials: {}, services: [], testimonials: [] };

test.describe("obsah stránky", () => {
  test("čistí texty (riadiace a obojsmerné znaky) a zachová zalomenia v bio", () => {
    const r = validateProfile({ ...base, headline: "  Maja‮  fit\u0000 ", bio: "Riadok 1\r\n\r\n\r\n\r\nRiadok 2​" });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.headline).toBe("Maja fit");
      expect(r.value.bio).toBe("Riadok 1\n\nRiadok 2");
    }
  });

  test("HTML sa neinterpretuje — zostáva obyčajný text (React ho pri vykreslení escapuje)", () => {
    const r = validateProfile({ ...base, bio: "<img src=x onerror=alert(1)> **tučné**" });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.bio).toBe("<img src=x onerror=alert(1)> **tučné**");
    // vykreslenie je rozdelené na sekcie (app/t/sections/*) — kontrola platí pre celú stránku
    const src = ["TrainerPublicPage.tsx", ...readdirSync("app/t/sections", { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx")).map((f) => `sections/${f}`)].map((f) => readFileSync(`app/t/${f}`, "utf8")).join("\n");
    expect(src.replace(/\/\*[\s\S]*?\*\//g, "")).not.toContain("dangerouslySetInnerHTML");
    expect(src).toContain("rel={EXTERNAL_REL}");
    expect(EXTERNAL_REL).toBe("nofollow noopener noreferrer");
  });

  test("limity dĺžky", () => {
    expect(validateProfile({ ...base, headline: "x".repeat(LIMITS.headline + 1) })).toMatchObject({ ok: false, code: "headlineTooLong" });
    expect(validateProfile({ ...base, bio: "x".repeat(LIMITS.bio + 1) })).toMatchObject({ ok: false, code: "bioTooLong" });
    expect(validateProfile({ ...base, bio: "x".repeat(LIMITS.bio) }).ok).toBe(true);
    expect(validateProfile({ ...base, location: "x".repeat(LIMITS.location + 1) })).toMatchObject({ ok: false, code: "locationTooLong" });
  });

  test("špecializácie: rozdelenie po čiarkach, duplicity preč, limity", () => {
    expect(parseTags("sila, Sila ,mobilita,,\nchudnutie")).toEqual(["sila", "mobilita", "chudnutie"]);
    expect(validateProfile({ ...base, specializations: "a,b,c,d,e,f,g,h,i" })).toMatchObject({ ok: false, code: "tooManySpecializations" });
    expect(validateProfile({ ...base, specializations: "x".repeat(31) })).toMatchObject({ ok: false, code: "specializationTooLong" });
  });

  test("služby: max. 6, prázdne riadky sa vynechajú, názov povinný, cena ako text", () => {
    const svc = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `S${i}`, description: "", priceText: "od 49 € / mesiac" }));
    const six = validateProfile({ ...base, services: svc(6) });
    expect(six.ok).toBe(true);
    if (six.ok) expect(six.value.services[0].priceText).toBe("od 49 € / mesiac");
    expect(validateProfile({ ...base, services: svc(7) })).toMatchObject({ ok: false, code: "tooManyServices" });
    expect(validateProfile({ ...base, services: [{ name: "", description: "", priceText: "" }] })).toMatchObject({ ok: true, value: { services: [] } });
    expect(validateProfile({ ...base, services: [{ name: "", description: "popis", priceText: "" }] })).toMatchObject({ ok: false, code: "serviceNameRequired", index: 1 });
    expect(validateProfile({ ...base, services: [{ name: "x".repeat(61), description: "", priceText: "" }] })).toMatchObject({ ok: false, code: "serviceNameTooLong" });
    expect(validateProfile({ ...base, services: [{ name: "A", description: "x".repeat(301), priceText: "" }] })).toMatchObject({ ok: false, code: "serviceDescTooLong" });
    expect(validateProfile({ ...base, services: [{ name: "A", description: "", priceText: "x".repeat(41) }] })).toMatchObject({ ok: false, code: "servicePriceTooLong" });
  });

  test("služby: „Najobľúbenejšia“ najviac jedna — prvá zaškrtnutá ostane, ostatné sa odškrtnú", () => {
    const svc = (flags: unknown[]) => flags.map((featured, i) => ({ name: `S${i}`, description: "", priceText: "", featured }));
    const r = validateProfile({ ...base, services: svc([false, true, true, true]) });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.services.map((x) => x.featured)).toEqual([false, true, false, false]);
    // len pravé true (nie "true", 1, "on") a bez príznaku = nezvýraznená
    const loose = validateProfile({ ...base, services: [...svc(["true", 1, "on"]), { name: "Bez", description: "", priceText: "" }] });
    if (loose.ok) expect(loose.value.services.map((x) => x.featured)).toEqual([false, false, false, false]);
    // prázdny (vynechaný) riadok so zaškrtnutím nič nezvýrazní a nezablokuje ďalšiu
    const skipped = validateProfile({ ...base, services: [{ name: "", description: "", priceText: "", featured: true }, { name: "A", description: "", priceText: "", featured: true }] });
    if (skipped.ok) expect(skipped.value.services).toEqual([{ name: "A", description: "", priceText: "", featured: true }]);
  });

  test("služby z DB (RPC aj tabuľka): čistenie, max. 6, zvýraznená najviac jedna, bez stĺpca featured = žiadna", () => {
    const rows = [
      { name: "  Online\u0000 vedenie ", description: "Riadok 1\r\nRiadok 2", price_text: "49 €", featured: false },
      { name: "", description: "bez názvu", price_text: "", featured: true },
      { name: "Osobný tréning", description: "", price_text: "35 €", featured: true },
      { name: "Konzultácia", description: "", price_text: "", featured: true },
    ];
    expect(readServices(rows)).toEqual([
      { name: "Online vedenie", description: "Riadok 1\nRiadok 2", priceText: "49 €", featured: false },
      { name: "Osobný tréning", description: "", priceText: "35 €", featured: true },
      { name: "Konzultácia", description: "", priceText: "", featured: false },
    ]);
    // pred migráciou 0091 RPC `featured` nevracia
    expect(readServices([{ name: "A", description: "", price_text: "" }])).toEqual([{ name: "A", description: "", priceText: "", featured: false }]);
    expect(readServices(Array.from({ length: 9 }, (_, i) => ({ name: `S${i}` })))).toHaveLength(LIMITS.services);
    expect(readServices(null)).toEqual([]);
    expect(readServices([{ name: "A", featured: "true" }])[0].featured).toBe(false);
  });

  test("referencie: max. 6, meno aj text povinné, žiadne hodnotenie hviezdičkami v dátach", () => {
    const t = (n: number) => Array.from({ length: n }, (_, i) => ({ author: `Jana ${i}`, body: "Super" }));
    expect(validateProfile({ ...base, testimonials: t(6) }).ok).toBe(true);
    expect(validateProfile({ ...base, testimonials: t(7) })).toMatchObject({ ok: false, code: "tooManyTestimonials" });
    expect(validateProfile({ ...base, testimonials: [{ author: "", body: "Super" }] })).toMatchObject({ ok: false, code: "testimonialAuthorRequired", index: 1 });
    expect(validateProfile({ ...base, testimonials: [{ author: "J.", body: "" }] })).toMatchObject({ ok: false, code: "testimonialBodyRequired" });
    expect(validateProfile({ ...base, testimonials: [{ author: "J.", body: "x".repeat(401) }] })).toMatchObject({ ok: false, code: "testimonialBodyTooLong" });
    const r = validateProfile({ ...base, testimonials: [{ author: "J.", body: "Super", rating: 5, stars: 5 }] });
    expect(r.ok).toBe(true);
    if (r.ok) expect(Object.keys(r.value.testimonials[0]).sort()).toEqual(["author", "body"]);
  });

  test("zlý odkaz zastaví uloženie a pomenuje sieť", () => {
    expect(validateProfile({ ...base, socials: { instagram: "javascript:1" } })).toMatchObject({ ok: false, code: "socialInvalid", kind: "instagram" });
    expect(validateProfile({ ...base, socials: { facebook: "https://instagram.com/x" } })).toMatchObject({ ok: false, code: "socialHost", kind: "facebook" });
  });

  test("cesta galérie: len vlastný priečinok a tvar gallery-<uuid>.webp", () => {
    const own = brandObjectPath(TRAINER, "gallery", UUID);
    expect(own).toBe(`${TRAINER}/gallery-${UUID}.webp`);
    expect(isOwnBrandPath(TRAINER, own, "gallery")).toBe(true);
    expect(isOwnBrandPath("22222222-2222-4222-8222-222222222222", own, "gallery")).toBe(false);
    expect(isOwnBrandPath(TRAINER, own, "logo")).toBe(false);
    expect(isOwnBrandPath(TRAINER, `${TRAINER}/gallery-../../x.webp`, "gallery")).toBe(false);
  });
});

// ------------------------------------------------------------------ formulár záujemcu

const lead = { name: "Jana Nováková", email: "Jana@Example.com ", phone: "+421 900 123 456", goal: "weight_loss", experience: "beginner", availability: "večer", message: "Chcem schudnúť.", consent: "on" };

test.describe("formulár záujemcu", () => {
  test("platný vstup: normalizuje e-mail, nepovinné polia", () => {
    const r = validateLead(lead);
    expect(r).toEqual({ ok: true, value: { name: "Jana Nováková", email: "jana@example.com", phone: "+421 900 123 456", goal: "weight_loss", experience: "beginner", availability: "večer", message: "Chcem schudnúť." } });
    const min = validateLead({ ...lead, phone: "", availability: "", message: "" });
    expect(min).toMatchObject({ ok: true, value: { phone: null, availability: "", message: "" } });
  });

  test("meno, e-mail, telefón", () => {
    expect(validateLead({ ...lead, name: "J" })).toEqual({ ok: false, code: "nameInvalid" });
    expect(validateLead({ ...lead, name: "x".repeat(81) })).toEqual({ ok: false, code: "nameInvalid" });
    expect(validateLead({ ...lead, name: undefined })).toEqual({ ok: false, code: "nameInvalid" });
    for (const e of ["", "nie-email", "a@b", "a b@example.com", "jana@example.com\r\nBcc: x@y.sk", "<x>@example.com"]) {
      expect(validateLead({ ...lead, email: e }), e).toEqual({ ok: false, code: "emailInvalid" });
    }
    for (const p of ["abc", "123", "+421 (900) 12-34-56 ext 5", "1".repeat(30)]) {
      expect(validateLead({ ...lead, phone: p }), p).toEqual({ ok: false, code: "phoneInvalid" });
    }
    expect(cleanPhone("0900 123 456")).toEqual({ ok: true, value: "0900 123 456" });
  });

  test("cieľ a skúsenosti len z povolených hodnôt", () => {
    expect(validateLead({ ...lead, goal: "hocico" })).toEqual({ ok: false, code: "goalInvalid" });
    expect(validateLead({ ...lead, goal: undefined })).toEqual({ ok: false, code: "goalInvalid" });
    expect(validateLead({ ...lead, experience: "guru" })).toEqual({ ok: false, code: "experienceInvalid" });
    for (const g of LEAD_GOALS) expect(validateLead({ ...lead, goal: g }).ok).toBe(true);
  });

  test("dĺžky a čistenie riadiacich znakov", () => {
    expect(validateLead({ ...lead, availability: "x".repeat(121) })).toEqual({ ok: false, code: "availabilityTooLong" });
    expect(validateLead({ ...lead, message: "x".repeat(1001) })).toEqual({ ok: false, code: "messageTooLong" });
    expect(validateLead({ ...lead, message: "x".repeat(1000) }).ok).toBe(true);
    const r = validateLead({ ...lead, name: "Jana\u0000‮ Nováková", message: "a​b\r\n\r\n\r\n\r\nc" });
    expect(r).toMatchObject({ ok: true, value: { name: "Jana Nováková", message: "ab\n\nc" } });
  });

  test("spam: priveľa odkazov", () => {
    expect(countLinks("pozri https://a.sk a www.b.sk a http://c.sk")).toBe(3);
    expect(validateLead({ ...lead, message: "https://a.sk https://b.sk https://c.sk" })).toEqual({ ok: false, code: "tooManyLinks" });
    expect(validateLead({ ...lead, message: "viď https://a.sk" }).ok).toBe(true);
  });

  test("vybraná služba: len presný názov jednej zo služieb trénera, inak bez služby", () => {
    const names = ["Online vedenie", "Osobný tréning", "Úvodná konzultácia"];
    expect(resolveLeadService("Osobný tréning", names)).toBe("Osobný tréning");
    // čistenie (okraje, riadiace znaky) pred porovnaním
    expect(resolveLeadService("  Osobný tréning ", names)).toBe("Osobný tréning");
    expect(resolveLeadService("Osobný\u0000 tréning", names)).toBe("Osobný tréning");
    // prázdne / „Ešte neviem“ / neznáme / podvrhnuté / iný typ = bez služby
    for (const bad of ["", "   ", "osobný tréning", "Osobný", "Iná služba", "<script>alert(1)</script>", null, undefined, 42, ["Osobný tréning"], {}]) {
      expect(resolveLeadService(bad, names), String(bad)).toBe("");
    }
    // dlhší než limit sa nikdy neuloží (ani keby sa zhodoval)
    const long = "x".repeat(LEAD_SERVICE_MAX + 1);
    expect(resolveLeadService(long, [long])).toBe("");
    expect(resolveLeadService("x".repeat(LEAD_SERVICE_MAX), ["x".repeat(LEAD_SERVICE_MAX)])).toBe("x".repeat(LEAD_SERVICE_MAX));
    // tréner bez služieb
    expect(resolveLeadService("Osobný tréning", [])).toBe("");
    // validateLead službu neobsahuje — rieši sa zvlášť (lead sa kvôli nej nikdy neodmietne)
    expect(Object.keys((validateLead({ ...lead, service: "Osobný tréning" } as Parameters<typeof validateLead>[0]) as { value: object }).value)).not.toContain("service");
  });

  test("súhlas je povinný", () => {
    expect(validateLead({ ...lead, consent: undefined })).toEqual({ ok: false, code: "consentRequired" });
    expect(validateLead({ ...lead, consent: "" })).toEqual({ ok: false, code: "consentRequired" });
    expect(validateLead({ ...lead, consent: "0" })).toEqual({ ok: false, code: "consentRequired" });
    expect(validateLead({ ...lead, consent: "1" }).ok).toBe(true);
  });
});

// ------------------------------------------------------------------ limity odosielania

test.describe("limity odosielania formulára", () => {
  const zero = { ipHour: 0, ipDay: 0, trainerHour: 0, trainerDay: 0, emailInWindow: 0 };
  const L = LEAD_SUBMIT_LIMITS;

  test("pod limitmi je ok", () => {
    expect(decideLeadSubmit(zero)).toBe("ok");
    expect(decideLeadSubmit({ ipHour: L.perIpHour - 1, ipDay: L.perIpDay - 1, trainerHour: L.perTrainerHour - 1, trainerDay: L.perTrainerDay - 1, emailInWindow: 0 })).toBe("ok");
  });

  test("každý limit zvlášť", () => {
    expect(decideLeadSubmit({ ...zero, ipHour: L.perIpHour })).toBe("ip_hour");
    expect(decideLeadSubmit({ ...zero, ipDay: L.perIpDay })).toBe("ip_day");
    expect(decideLeadSubmit({ ...zero, trainerHour: L.perTrainerHour })).toBe("trainer_hour");
    expect(decideLeadSubmit({ ...zero, trainerDay: L.perTrainerDay })).toBe("trainer_day");
    expect(decideLeadSubmit({ ...zero, emailInWindow: 1 })).toBe("duplicate");
  });

  test("poradie: duplicita → IP hodina → IP deň → tréner hodina → tréner deň (ako v SQL)", () => {
    const all = { ipHour: 99, ipDay: 99, trainerHour: 99, trainerDay: 99, emailInWindow: 1 };
    expect(decideLeadSubmit(all)).toBe("duplicate");
    expect(decideLeadSubmit({ ...all, emailInWindow: 0 })).toBe("ip_hour");
    expect(decideLeadSubmit({ ...all, emailInWindow: 0, ipHour: 0 })).toBe("ip_day");
    expect(decideLeadSubmit({ ...all, emailInWindow: 0, ipHour: 0, ipDay: 0 })).toBe("trainer_hour");
    expect(decideLeadSubmit({ ...all, emailInWindow: 0, ipHour: 0, ipDay: 0, trainerHour: 0 })).toBe("trainer_day");
  });

  test("SQL funkcia používa rovnaké poradie a nepúšťa anon", () => {
    const sql = readFileSync("supabase/migrations/0083_trainer_public_page.sql", "utf8");
    const order = ["'duplicate'", "'ip_hour'", "'ip_day'", "'trainer_hour'", "'trainer_day'"].map((k) => sql.indexOf(`select ${k}::text`));
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(sql).toMatch(/revoke execute on function public\.reserve_lead_submit[\s\S]*from public, anon, authenticated/);
  });
});

// ------------------------------------------------------------------ stavy záujemcu

test.describe("stavy záujemcu", () => {
  test("štyri stavy", () => {
    expect([...LEAD_STATUSES]).toEqual(["new", "contacted", "invited", "closed"]);
    expect(isLeadStatus("new")).toBe(true);
    expect(isLeadStatus("deleted")).toBe(false);
    expect(isLeadStatus(null)).toBe(false);
  });

  test("ručne sa nedá nastaviť „pozvaný“ ani ten istý stav; ostatné prechody áno", () => {
    expect(canSetStatus("new", "contacted")).toBe(true);
    expect(canSetStatus("new", "closed")).toBe(true);
    expect(canSetStatus("contacted", "new")).toBe(true);
    expect(canSetStatus("invited", "closed")).toBe(true);
    expect(canSetStatus("invited", "contacted")).toBe(true);
    expect(canSetStatus("closed", "new")).toBe(true);
    expect(canSetStatus("new", "invited")).toBe(false);
    expect(canSetStatus("contacted", "invited")).toBe(false);
    expect(canSetStatus("new", "new")).toBe(false);
  });

  test("po pozvánke: nový/kontaktovaný → pozvaný, pozvaný ostáva, uzavretý sa neotvára", () => {
    expect(statusAfterInvite("new")).toBe("invited");
    expect(statusAfterInvite("contacted")).toBe("invited");
    expect(statusAfterInvite("invited")).toBe("invited");
    expect(statusAfterInvite("closed")).toBe("closed");
  });
});

// ------------------------------------------------------------------ viditeľnosť stránky

function sub(over: Partial<SubscriptionRow>): SubscriptionRow {
  return {
    trainer_id: TRAINER,
    stripe_customer_id: null,
    stripe_subscription_id: null,
    tier: "business",
    status: "active",
    trial_ends_at: null,
    current_period_end: null,
    cancel_at_period_end: false,
    past_due_since: null,
    comped: false,
    client_limit: null,
    scheduled_tier: null,
    scheduled_client_limit: null,
    scheduled_change_at: null,
    ...over,
  };
}

test.describe("viditeľnosť stránky (publikovaná × tarifa)", () => {
  test("verejná je len publikovaná stránka trénera s AKTÍVNOU tarifou (Starter, Pro aj Business)", () => {
    for (const tier of ["starter", "pro", "business"]) {
      expect(isPageVisible({ published: true, tier }), tier).toBe(true);
      expect(isPageVisible({ published: false, tier }), tier).toBe(false);
    }
    expect(isPageVisible({ published: true, tier: null })).toBe(false);
    expect(isPageVisible({ published: true, tier: undefined })).toBe(false);
    expect(isPageVisible({ published: true, tier: "enterprise" })).toBe(false);
    expect(isPageVisible({ published: false, tier: null })).toBe(false);
    expect(isActiveTier("pro")).toBe(true);
    expect(isActiveTier("")).toBe(false);
  });

  test("tarifa z predplatného: aktívna (aj skúška, komped) áno; skončené / bez prístupu / nezaplatené nie", () => {
    const tier = (s: SubscriptionRow | null) => effectiveTier(s, NOW);
    expect(isPageVisible({ published: true, tier: tier(sub({})) })).toBe(true);
    expect(isPageVisible({ published: true, tier: tier(sub({ comped: true })) })).toBe(true);
    expect(isPageVisible({ published: true, tier: tier(sub({ tier: "pro" })) })).toBe(true);
    expect(isPageVisible({ published: true, tier: tier(sub({ tier: "starter", status: "app_trial", trial_ends_at: new Date(NOW.getTime() + 86_400_000).toISOString() })) })).toBe(true);
    expect(isPageVisible({ published: true, tier: tier(sub({ tier: "starter", status: "app_trial", trial_ends_at: new Date(NOW.getTime() - 1000).toISOString() })) })).toBe(false);
    expect(isPageVisible({ published: true, tier: tier(sub({ status: "canceled" })) })).toBe(false);
    expect(isPageVisible({ published: true, tier: tier(sub({ tier: "pro", status: "unpaid" })) })).toBe(false);
    expect(isPageVisible({ published: true, tier: tier(null) })).toBe(false);
  });

  test("vzhľad podľa tarify: len Business má všetko, Starter a Pro vždy Klasik s predvolenou paletou", () => {
    const saved = { template: "wellness", palette: "neon", pageAccent: "#ff0066" } as const;
    expect(hasFullPageLook("business")).toBe(true);
    for (const tier of ["starter", "pro", null, undefined, "x"]) expect(hasFullPageLook(tier), String(tier)).toBe(false);
    expect(effectiveLook({ tier: "business", ...saved })).toEqual(saved);
    for (const tier of ["starter", "pro"]) {
      expect(effectiveLook({ tier, ...saved }), tier).toEqual({ template: DEFAULT_TEMPLATE, palette: DEFAULT_PALETTE, pageAccent: null });
    }
    expect(DEFAULT_TEMPLATE).toBe("klasik");
    expect(DEFAULT_PALETTE).toBe("ocean");
  });

  const FULL: PublicPageData = {
    handle: "maja",
    displayName: "Fit s Majou",
    headline: "h",
    bio: "b",
    location: "",
    online: true,
    specializations: [],
    socials: {},
    services: [],
    testimonials: [],
    galleryUrls: [],
    logoUrl: "https://x.test/logo.webp",
    logoDarkUrl: "https://x.test/logodark.webp",
    photoUrl: "https://x.test/photo.webp",
    theme: deriveBrandTheme("#ff0066"),
    template: "sport",
    palette: "neon",
    pageAccent: "#ff0066",
    updatedAt: null,
  };

  test("applyTierLook: Business bez zmeny; Starter/Pro bez loga, farby značky, s menom z profilu a fotkou", () => {
    expect(applyTierLook(FULL, "business", "Maja Nováková")).toBe(FULL);
    for (const tier of ["starter", "pro", null]) {
      const p = applyTierLook(FULL, tier, "Maja Nováková");
      expect(p.template, String(tier)).toBe("klasik");
      expect(p.palette).toBe("ocean");
      expect(p.pageAccent).toBeNull();
      expect(p.logoUrl).toBeNull();
      expect(p.logoDarkUrl).toBeNull();
      expect(p.theme).toBeNull();
      expect(p.displayName).toBe("Maja Nováková");
      expect(p.photoUrl).toBe(FULL.photoUrl);
      expect(p.handle).toBe("maja");
    }
    // pôvodné dáta sa nemenia (uložené hodnoty ostávajú, vykreslenie je len kópia)
    expect(FULL.template).toBe("sport");
    // bez náhradného mena sa meno nemení
    expect(applyTierLook(FULL, "pro").displayName).toBe("Fit s Majou");
  });


  test("stav v nastaveniach", () => {
    expect(pageState({ unlocked: false, hasHandle: true, published: true })).toBe("locked");
    expect(pageState({ unlocked: true, hasHandle: false, published: true })).toBe("draft");
    expect(pageState({ unlocked: true, hasHandle: true, published: false })).toBe("draft");
    expect(pageState({ unlocked: true, hasHandle: true, published: true })).toBe("live");
  });

  test("SQL 0093: verejné RPC pre aktívnu tarifu; Business len pre vzhľad a značku; len service_role", () => {
    const sql = readFileSync("supabase/migrations/0093_public_page_all_tiers.sql", "utf8");
    for (const fn of ["get_public_trainer_page(text)", "get_public_trainer_target(text)", "list_public_trainer_pages()"]) {
      expect(sql, fn).toContain(`revoke execute on function public.${fn} from public, anon, authenticated;`);
      expect(sql, fn).toContain(`grant execute on function public.${fn} to service_role;`);
    }
    expect(sql).toContain("security definer");
    expect(sql.match(/set search_path = public/g)?.length).toBe(3);
    expect(sql).toContain("p.published");
    // aktívna tarifa namiesto Business v cieli záujemcu, zozname a stránke
    expect(sql).toContain("public.billing_effective_tier(p.trainer_id) is not null");
    expect(sql).toContain("bt.tier is not null");
    expect(sql).not.toContain("billing_effective_tier(p.trainer_id) = 'business'");
    // Starter/Pro: Klasik, predvolená paleta, bez farby tlačidiel, loga a farby značky, meno z profilu; fotka všetkým
    expect(sql).toContain("'template', case when bt.tier = 'business' then p.template else 'klasik' end");
    expect(sql).toContain("'palette', case when bt.tier = 'business' then p.palette else 'ocean' end");
    expect(sql).toContain("'page_accent', case when bt.tier = 'business' then p.page_accent else null end");
    expect(sql).toContain("'logo_path', case when bt.tier = 'business' then b.logo_path else null end");
    expect(sql).toContain("'logo_dark_path', case when bt.tier = 'business' then b.logo_dark_path else null end");
    expect(sql).toContain("'accent_color', case when bt.tier = 'business' then b.accent_color else null end");
    expect(sql).toContain("'photo_path', b.photo_path");
    expect(sql).toContain("else coalesce(pr.full_name, '')");
    expect(sql).not.toMatch(/to anon/);
    // žiadne pole z 0091 nesmie vypadnúť
    const prev = readFileSync("supabase/migrations/0091_public_page_colors.sql", "utf8");
    const keys = (s: string) => [...s.matchAll(/^\s+'([a-z_]+)', /gm)].map((m) => m[1]);
    expect(keys(prev.slice(prev.indexOf("create or replace function public.get_public_trainer_page"))).length).toBeGreaterThan(15);
    for (const k of keys(prev.slice(prev.indexOf("create or replace function public.get_public_trainer_page")))) expect(sql, k).toContain(`'${k}'`);
  });

  test("server action: stránku ukladá každá aktívna tarifa, vzhľad len Business (tarifa zo servera)", () => {
    const src = readFileSync("app/dashboard/nastavenia/publicPageActions.ts", "utf8");
    // spoločná stráž bez feature "branding" (Starter/Pro smú upravovať obsah, galériu a fotku)
    expect(src).not.toContain('trainerBlock({ feature: "branding" })');
    expect(src).toContain("const blocked = await trainerBlock();");
    // vzhľad: tarifu určuje server z predplatného a ne-Business sa odmietne ešte pred zápisom
    expect(src).toMatch(/getMyTrainerBilling\(trainerId\)[\s\S]*hasFullPageLook\(state\.accessTier\)[\s\S]*templateLocked[\s\S]*from\("trainer_public_profiles"\)\.update/);
    // uloženie obsahu nikdy nemení šablónu, paletu ani farbu tlačidiel
    const save = src.slice(src.indexOf("export async function savePublicPageAction"), src.indexOf("async function syncList"));
    expect(save).not.toMatch(/template|palette|page_accent/);
    // logo a farba značky ostávajú Business
    expect(readFileSync("app/dashboard/nastavenia/brandingActions.ts", "utf8")).toContain('trainerBlock({ feature: "branding" })');
  });

  test("SQL: pôvodné verejné RPC (0083) len pre service_role a len publikované", () => {
    const sql = readFileSync("supabase/migrations/0083_trainer_public_page.sql", "utf8");
    for (const fn of ["get_public_trainer_page(text)", "get_public_trainer_target(text)", "list_public_trainer_pages()", "purge_old_leads(int)", "reserve_lead_submit(uuid, text, text, int, int, int, int, int)"]) {
      expect(sql, fn).toContain(`revoke execute on function public.${fn} from public, anon, authenticated;`);
      expect(sql, fn).toContain(`grant execute on function public.${fn} to service_role;`);
    }
    expect(sql).toContain("p.published");
    // záujemcovia: žiadna INSERT politika, tréner mení len stav a poznámky
    expect(sql).not.toMatch(/create policy "leads_insert/);
    expect(sql).toContain("grant update (status, notes, status_changed_at, invited_at) on public.trainer_leads");
    expect(sql).not.toMatch(/to anon/);
  });
});

// ------------------------------------------------------------------ SEO

test.describe("SEO", () => {
  const page = { handle: "fitsmajom", displayName: "Fit s Majou", headline: "Osobná trénerka", bio: "Pomáham ženám po pôrode vrátiť sa do formy." };
  const opts = { site: "https://myfitpilot.sk/", locale: "sk_SK", descriptionFallback: "Záloha", siteName: "FitPilot" };

  test("metadáta: názov, popis, canonical, indexovateľné, OpenGraph a Twitter", () => {
    const m = buildPageMetadata(page, opts);
    expect(m.title).toBe("Fit s Majou — Osobná trénerka");
    expect(m.description).toBe(page.bio);
    expect(m.alternates.canonical).toBe("https://myfitpilot.sk/t/fitsmajom");
    expect(m.robots).toEqual({ index: true, follow: true });
    expect(m.openGraph.url).toBe("https://myfitpilot.sk/t/fitsmajom");
    expect(m.openGraph.images[0]).toMatchObject({ url: "https://myfitpilot.sk/t/fitsmajom/og", width: 1200, height: 630 });
    expect(m.openGraph.type).toBe("profile");
    expect(m.twitter.card).toBe("summary_large_image");
  });

  test("bez nadpisu je názov len meno; popis sa zreže na vete/slove a nepresiahne limit", () => {
    expect(buildPageMetadata({ ...page, headline: "" }, opts).title).toBe("Fit s Majou");
    const long = `${"Slovo ".repeat(60)}koniec`;
    const d = pageDescription({ bio: long, headline: "" }, "x");
    expect(d.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
    expect(d.endsWith("…")).toBe(true);
    expect(pageDescription({ bio: "", headline: "Nadpis" }, "x")).toBe("Nadpis");
    expect(pageDescription({ bio: "", headline: "" }, "Záloha")).toBe("Záloha");
    expect(pageCanonical("https://x.sk///", "ab-c")).toBe("https://x.sk/t/ab-c");
  });

  test("sitemap a robots: sitemap dopĺňa publikované stránky, robots nezakazuje /t/", () => {
    const sm = readFileSync("app/sitemap.ts", "utf8");
    expect(sm).toContain("listPublicPages");
    expect(sm).toContain("trainerPublicUrl(p.handle)");
    const rb = readFileSync("app/robots.ts", "utf8");
    expect(rb).not.toMatch(/disallow:[^\]]*"\/t/);
  });
});

// ------------------------------------------------------------------ e-mail trénerovi, zvonček, texty

test.describe("notifikácie a texty", () => {
  const leadData = { name: "Jana <b>Nováková</b>", email: "jana@example.com", phone: null, goal: "muscle_gain", experience: "advanced", availability: "ráno", message: "<script>alert(1)</script>\nAhoj" };

  test("e-mail o novom záujemcovi: SK aj CS, texty sa escapujú, odkaz do dashboardu", () => {
    for (const locale of ["sk", "cs"] as const) {
      const m = renderLeadMail({ locale, trainerName: "Maja", lead: leadData, link: "https://myfitpilot.sk/dashboard/zaujemcovia" }, "https://myfitpilot.sk");
      expect(m.html).not.toContain("<script>");
      expect(m.html).toContain("&lt;script&gt;");
      expect(m.html).toContain("https://myfitpilot.sk/dashboard/zaujemcovia");
      expect(m.text).toContain("jana@example.com");
      expect(m.subject).not.toMatch(/[<>\r\n]/);
    }
    const sk = renderLeadMail({ locale: "sk", trainerName: "Maja", lead: leadData, link: "https://x.sk/d" }, "https://x.sk");
    expect(sk.text).toContain("naberanie svalov");
    expect(sk.text).toContain("pokročilý");
    // bez vybranej služby riadok „Služba“ nie je
    expect(sk.text).not.toContain("Služba:");
  });

  test("e-mail o novom záujemcovi: vybraná služba (SK aj CS), escapovaná, prázdna sa nevypíše", () => {
    const withService = { ...leadData, service: "Online <b>vedenie</b>" };
    const sk = renderLeadMail({ locale: "sk", trainerName: "Maja", lead: withService, link: "https://x.sk/d" }, "https://x.sk");
    expect(sk.text).toContain("Služba: Online <b>vedenie</b>");
    expect(sk.html).toContain("Služba: Online &lt;b&gt;vedenie&lt;/b&gt;");
    expect(sk.html).not.toContain("<b>vedenie</b>");
    // poradie: e-mail → služba → cieľ
    expect(sk.text.indexOf("E-mail:")).toBeLessThan(sk.text.indexOf("Služba:"));
    expect(sk.text.indexOf("Služba:")).toBeLessThan(sk.text.indexOf("Cieľ:"));
    const cs = renderLeadMail({ locale: "cs", trainerName: "Maja", lead: { ...leadData, service: "Osobní trénink" }, link: "https://x.sk/d" }, "https://x.sk");
    expect(cs.text).toContain("Služba: Osobní trénink");
    expect(renderLeadMail({ locale: "sk", trainerName: "Maja", lead: { ...leadData, service: "  " }, link: "https://x.sk/d" }, "https://x.sk").text).not.toContain("Služba:");
  });

  test("zvonček: noví záujemcovia sa počítajú, majú položku s odkazom a prežijú skrývanie", () => {
    const data = applyDismissals({ unread: 0, late: [], digest: null, newLeads: 3 }, new Set());
    expect(data.newLeads).toBe(3);
    expect(attentionTotal(data)).toBe(3);
    const items = buildAttentionItems(data, "sk");
    const item = items.find((i) => i.id === "leads");
    expect(item?.href).toBe("/dashboard/nastavenia?sekcia=zaujemcovia");
    expect(item?.title).toContain("3");
    expect(buildAttentionItems({ unread: 0, late: [], digest: null, newLeads: 0 }, "sk")).toEqual([]);
    expect(attentionTotal({ unread: 0, late: [], digest: null })).toBe(0);
  });

  test("SK a CS majú rovnaké kľúče v publicPage.json", () => {
    const keys = (o: unknown, p = ""): string[] =>
      o && typeof o === "object" ? Object.entries(o).flatMap(([k, v]) => keys(v, p ? `${p}.${k}` : k)) : [p];
    expect(keys(csPublic).sort()).toEqual(keys(skPublic).sort());
  });

  test("Turnstile: server overuje token cez siteverify a bez kľúča v produkcii odmieta", () => {
    const src = readFileSync("lib/turnstileVerify.ts", "utf8");
    expect(src).toContain("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(src).toContain("TURNSTILE_SECRET_KEY");
    const action = readFileSync("app/t/[handle]/actions.ts", "utf8");
    // poradie ochrán: honeypot → limit v pamäti → validácia → Turnstile → viditeľnosť → limity v DB → zápis
    const idx = ["isHoneypotTripped(formData)", "allowWithinWindow(`lead-form", "validateLead({", "await verifyTurnstile(", "rpc(\"get_public_trainer_target\"", "rpc(\"reserve_lead_submit\"", 'from("trainer_leads").insert'].map((k) => action.indexOf(k));
    expect(idx.every((i) => i > 0)).toBe(true);
    expect([...idx].sort((a, b) => a - b)).toEqual(idx);
  });
});
