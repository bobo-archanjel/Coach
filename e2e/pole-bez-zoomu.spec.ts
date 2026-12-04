// i18n-ignore-file: e2e — QA účty
import { test, expect, type Page } from "@playwright/test";
import { sessionLogin } from "./helpers/sessionLogin";

/**
 * iOS Safari pri ťuknutí do poľa s písmom pod 16 px priblíži stránku. Na dotykovom zariadení musia mať všetky
 * viditeľné polia na písanie aspoň 16 px (app/globals.css) a stránka nesmie pretiecť do strany.
 */
try {
  process.loadEnvFile(".env.local");
} catch {
  /* bez .env.local sa testy preskočia */
}
const trainerEmail = process.env.E2E_TRAINER_EMAIL;
const clientEmail = process.env.E2E_CLIENT_EMAIL;

async function smallFields(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("input, textarea, select, [contenteditable='true']")]
      .filter((el) => {
        const t = (el as HTMLInputElement).type;
        if (["checkbox", "radio", "range", "button", "submit", "reset", "file", "color", "image", "hidden"].includes(t)) return false;
        return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
      })
      .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16)
      .map((el) => `${el.tagName.toLowerCase()}#${el.id || (el as HTMLInputElement).name || el.className.toString().slice(0, 30)} ${getComputedStyle(el).fontSize}`),
  );
}

test.describe("polia na mobile bez priblíženia (≥ 16 px)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "Týka sa dotykových zariadení."));

  test("tréner: nastavenia, kalendár, klienti", async ({ page, baseURL }) => {
    test.skip(!trainerEmail, "Chýba E2E_TRAINER_EMAIL.");
    test.setTimeout(120_000);
    await sessionLogin(page, trainerEmail!, baseURL!);
    for (const path of [
      "/dashboard/nastavenia",
      "/dashboard/nastavenia?sekcia=komunikacia",
      "/dashboard/nastavenia?sekcia=znacka",
      "/dashboard/nastavenia?sekcia=stranka",
      "/dashboard/nastavenia?sekcia=aplikacia",
      "/dashboard",
      "/dashboard/jedalnicky/recepty/new",
    ]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      expect(await smallFields(page), path).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `pretečenie ${path}`).toBe(true);
    }
  });

  test("klient: Dnes, Strava, chat", async ({ page, baseURL }) => {
    test.skip(!clientEmail, "Chýba E2E_CLIENT_EMAIL.");
    test.setTimeout(120_000);
    await sessionLogin(page, clientEmail!, baseURL!);
    for (const path of ["/portal", "/portal/strava", "/portal/chat", "/portal/profil"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      expect(await smallFields(page), path).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `pretečenie ${path}`).toBe(true);
    }
  });
});
