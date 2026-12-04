// i18n-ignore-file: test hlavičiek šablón verejnej stránky — texty z UI a vymyslené dáta
import { test, expect, type Locator, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { TEMPLATE_IDS, recipeFor } from "../lib/publicPage/templates";
import { cachedSessionLogin } from "./helpers/sessionLogin";
import { adminClient, seedPublicPage, trainerIdByEmail, type Seeded } from "./helpers/publicPageSeed";

/**
 * Hlavička šablón: na desktope sú odkazy sekcií v lište a tlačidlo menu (burger) sa vôbec nevykreslí (display:none,
 * nie je fokusovateľné); na mobile burger zostáva a otvorí zoznam odkazov. Rozloženie riadi šírka kontajnera
 * (.frame), preto sa kontroluje aj náhľad v dashboarde. Snímky hlavičiek: SHOTS_DIR=<priečinok>.
 *   E2E_TRAINER_EMAIL
 */
try {
  process.loadEnvFile(".env.local");
} catch {
  /* bez .env.local sa DB testy preskočia */
}
const trainerEmail = process.env.E2E_TRAINER_EMAIL;
const PREVIEW = "/dashboard/nastavenia/stranka-nahlad";
const SHOTS = process.env.SHOTS_DIR;
const BURGER = '[aria-label="Menu"]';
/** Šírka kontajnera (.frame), od ktorej sú odkazy v lište a burger zmizne — rámček náhľadu pri okne 1024 px má ~700 px. */
const BREAKPOINT = 680;
const LINKS = ["O mne", "Služby", "Galéria"];

async function headerShot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.getByTestId("public-trainer-page").locator("header").first().screenshot({ path: `${SHOTS}/${name}.png` });
}

/** Odkazy sú v jednom riadku, vo vnútri hlavičky a bez pretečenia. */
async function inlineLinksFit(page: Page, header: Locator, label: string) {
  const nav = header.getByRole("navigation", { name: "Hlavná navigácia" });
  const hb = await header.boundingBox();
  for (const l of LINKS) {
    const a = nav.getByRole("link", { name: l, exact: true });
    await expect(a, `${label}: odkaz ${l}`).toBeVisible();
    const b = (await a.boundingBox())!;
    expect(b.height, `${label}: ${l} sa zalomil (výška ${b.height})`).toBeLessThan(60);
    expect(b.x, `${label}: ${l} mimo hlavičky vľavo`).toBeGreaterThanOrEqual(hb!.x);
    expect(b.x + b.width, `${label}: ${l} mimo hlavičky vpravo`).toBeLessThanOrEqual(hb!.x + hb!.width + 0.5);
  }
  const ys = await nav.getByRole("link").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(new Set(ys).size, `${label}: odkazy nie sú v jednom riadku (${ys})`).toBe(1);
  const w = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  expect(w.sw, `${label}: pretečenie ${w.sw} > ${w.iw}`).toBeLessThanOrEqual(w.iw);
}

test.describe.serial("hlavička šablón — bez burgeru na desktope (DB)", () => {
  test.skip(!trainerEmail || !process.env.SUPABASE_SERVICE_ROLE_KEY, "Chýba E2E_TRAINER_EMAIL alebo service role.");

  const admin = trainerEmail ? adminClient() : null;
  let seeded: Seeded | null = null;

  test.beforeAll(async () => {
    if (!admin || !trainerEmail) return;
    seeded = await seedPublicPage(admin, await trainerIdByEmail(admin, trainerEmail), { handle: "qa-nav", gallery: 2 });
  });
  test.afterAll(async () => {
    await seeded?.restore();
  });
  test.beforeEach(async ({ page, baseURL }) => {
    await cachedSessionLogin(page, trainerEmail!, baseURL!);
  });

  for (const id of TEMPLATE_IDS) {
    test(`${id}: desktop 1024, 1280 a 1440 — odkazy v lište, burger sa nevykresľuje`, async ({ page }) => {
      test.slow();
      for (const width of [1440, 1280, 1024]) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(`${PREVIEW}?sablona=${id}`);
        const root = page.getByTestId("public-trainer-page");
        await expect(root).toHaveAttribute("data-template", id);
        const header = root.locator("header").first();
        await expect(header.locator(BURGER), `${id} ${width}: burger je vidieť`).toBeHidden();
        // nie je ani fokusovateľný: Tab prejde všetky odkazy lišty a nikdy sa nezastaví na tlačidle menu
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        for (let i = 0; i < 8; i++) {
          await page.keyboard.press("Tab");
          expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), `${id} ${width}: fokus na menu`).not.toBe("Menu");
        }
        await inlineLinksFit(page, header, `${id} ${width}`);
        await headerShot(page, `${id}-${width}`);
      }
    });

    test(`${id}: hranica ${BREAKPOINT} px kontajnera — odkazy sa ešte zmestia, tesne pod ňou je burger`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 800 });
      await page.goto(`${PREVIEW}?sablona=${id}`);
      const root = page.getByTestId("public-trainer-page");
      const header = root.locator("header").first();
      // rámček má 1px orámovanie z každej strany → kontajner je o 2 px užší než šírka rámčeka
      const frame = page.getByTestId("public-page-preview-frame");
      await frame.evaluate((el, w) => (el.style.width = `${w + 2}px`), BREAKPOINT);
      await expect(header.locator(BURGER)).toBeHidden();
      await inlineLinksFit(page, header, `${id} ${BREAKPOINT}`);
      await headerShot(page, `${id}-${BREAKPOINT}`);
      if (recipeFor(id).chrome === "editorial") return;
      await frame.evaluate((el, w) => (el.style.width = `${w + 1}px`), BREAKPOINT);
      await expect(header.locator(BURGER)).toBeVisible();
    });

    test(`${id}: mobil 390 — ${recipeFor(id).chrome === "editorial" ? "bez menu, len Kontakt" : "burger otvorí odkazy"}`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 800 });
      await page.goto(`${PREVIEW}?sablona=${id}`);
      const root = page.getByTestId("public-trainer-page");
      const header = root.locator("header").first();
      await headerShot(page, `${id}-390`);
      if (recipeFor(id).chrome === "editorial") {
        await expect(header.locator(BURGER)).toHaveCount(0);
        await expect(header.getByRole("link", { name: "Kontakt", exact: true })).toBeVisible();
        return;
      }
      const burger = header.locator(BURGER);
      await expect(burger).toBeVisible();
      const panel = header.getByRole("navigation", { name: "Hlavná navigácia" });
      await expect(panel.getByRole("link", { name: "Služby", exact: true })).toBeHidden();
      await burger.click();
      await expect(panel.getByRole("link", { name: "Služby", exact: true })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(panel.getByRole("link", { name: "Služby", exact: true })).toBeHidden();
    });
  }

  test("verejná stránka na poddoméne: Bold pri 1280 — odkazy v lište, bez burgeru", async ({ page, baseURL }) => {
    await admin!.from("trainer_public_profiles").update({ published: true, template: "sport" }).eq("trainer_id", seeded!.trainerId);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`http://${seeded!.handle}.localhost:${new URL(baseURL!).port}/`);
    const root = page.getByTestId("public-trainer-page");
    await expect(root).toHaveAttribute("data-template", "sport");
    await expect(root.locator("header").locator(BURGER)).toBeHidden();
    await inlineLinksFit(page, root.locator("header").first(), "verejná stránka");
  });
});

