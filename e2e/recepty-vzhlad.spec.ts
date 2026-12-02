// i18n-ignore-file: e2e — QA účet, slovenské texty rozhrania
import { test, expect, type Locator } from "@playwright/test";
import { sessionLogin } from "./helpers/sessionLogin";
import { adminClient, trainerIdByEmail } from "./helpers/publicPageSeed";

/** Vzhľad receptov trénera: desktop max. 3 vedľa seba s rovnakou výškou; nepriehľadné mazacie tlačidlá v pätičke editora. */
try {
  process.loadEnvFile(".env.local");
} catch {
  /* bez .env.local sa testy preskočia */
}
const trainerEmail = process.env.E2E_TRAINER_EMAIL;
const SHOTS = process.env.RECEPTY_SHOTS ?? "";
test.skip(!trainerEmail || !process.env.SUPABASE_SERVICE_ROLE_KEY, "Chýba E2E_TRAINER_EMAIL alebo Supabase service role.");

/** Nepriehľadné pozadie: farba s alfou 1 alebo gradient. */
const opaque = (el: Locator) =>
  el.evaluate((n) => {
    const c = getComputedStyle(n);
    if (c.backgroundImage !== "none") return true;
    const a = /^rgba\(.*,\s*([\d.]+)\)$/.exec(c.backgroundColor)?.[1] ?? /\/\s*([\d.]+)\)$/.exec(c.backgroundColor)?.[1];
    return c.backgroundColor !== "transparent" && (a === undefined || Number(a) === 1);
  });

test("knižnica receptov: na desktope 3 vedľa seba a všetky karty rovnako vysoké", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await sessionLogin(page, trainerEmail!, baseURL!);
  for (const w of [1024, 1440, 1920]) {
    await page.setViewportSize({ width: w, height: 1000 });
    await page.goto("/dashboard/jedalnicky/recepty/kniznica");
    await expect(page.getByTestId("library-card").first()).toBeVisible();
    const boxes = await page.getByTestId("library-card").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((b) => ({ top: b.top, h: b.height })));
    expect(boxes.filter((b) => Math.abs(b.top - boxes[0].top) < 2).length, `stĺpce pri ${w}`).toBe(3);
    expect(Math.max(...boxes.map((b) => b.h)) - Math.min(...boxes.map((b) => b.h)), `výšky pri ${w}`).toBeLessThan(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/kniznica-${w}.png` });
  }
});

test("editor receptu: „Zmazať recept“ aj potvrdenie majú nepriehľadné pozadie a nie sú pod spodnou lištou", async ({ page, baseURL }, info) => {
  test.setTimeout(90_000);
  const admin = adminClient();
  const trainerId = await trainerIdByEmail(admin, trainerEmail!);
  const ins = await admin.from("recipes").insert({ trainer_id: trainerId, name: `E2E Vzhľad ${Date.now()}`, instructions: "Krok 1\nKrok 2" }).select("id").single();
  expect(ins.error).toBeNull();
  const id = ins.data!.id as string;
  try {
    await sessionLogin(page, trainerEmail!, baseURL!);
    for (const theme of ["light", "dark"] as const) {
      await page.context().addCookies([{ name: "fp-v6-theme", value: theme, url: baseURL! }]);
      await page.goto(`/dashboard/jedalnicky/recepty/${id}`);
      const del = page.getByRole("button", { name: "Zmazať recept" });
      await expect(del).toBeVisible();
      expect(await opaque(del), `Zmazať recept (${theme})`).toBe(true);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/editor-${theme}-${info.project.name}.png` });
      await del.click();
      for (const name of ["Áno, zmazať", "Nie"]) expect(await opaque(page.getByRole("button", { name, exact: true })), `${name} (${theme})`).toBe(true);
      expect(await opaque(page.locator("[class*=dangerRow]"))).toBe(true);
      // na mobile ich neprekrýva spodná lišta (prvok v strede tlačidla je samo tlačidlo), hore aj dole na stránke
      for (const y of [0, 100_000]) {
        await page.evaluate((top) => window.scrollTo(0, top), y);
        for (const name of ["Áno, zmazať", "Nie"])
          await expect
            .poll(() =>
              page.getByRole("button", { name, exact: true }).evaluate((b) => {
                const r = b.getBoundingClientRect();
                return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
              }),
            )
            .toBe(true);
      }
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/potvrdenie-${theme}-${info.project.name}.png` });
      await page.getByRole("button", { name: "Nie", exact: true }).click();
    }
  } finally {
    await admin.from("recipes").delete().eq("id", id);
  }
});
