// i18n-ignore-file: e2e — QA tréner
import { test, expect } from "@playwright/test";
import { sessionLogin } from "./helpers/sessionLogin";

/**
 * Tréningy na úzkom mobile: polia formulárov „Nový plán“ a „AI generátor plánu“ nesmú vytiecť z karty. <select> má
 * prirodzenú šírku podľa najdlhšej možnosti (napr. zameranie v AI generátore) — na mobile ju obmedzuje dashboard.module.css.
 */
try {
  process.loadEnvFile(".env.local");
} catch {
  /* bez .env.local sa test preskočí */
}
const trainerEmail = process.env.E2E_TRAINER_EMAIL;

test("formuláre na Tréningoch nevytečú z karty pri 320, 360 a 390 px", async ({ page, baseURL }, info) => {
  test.skip(info.project.name !== "mobile", "Úzke šírky telefónu.");
  test.skip(!trainerEmail, "Chýba E2E_TRAINER_EMAIL.");
  await sessionLogin(page, trainerEmail!, baseURL!);
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/dashboard/treningy");
    await page.waitForLoadState("networkidle");
    const outside = await page.evaluate(() =>
      [...document.querySelectorAll("form")].flatMap((form) => {
        const card = (form.closest("section") ?? form.parentElement!) as HTMLElement;
        const box = card.getBoundingClientRect();
        return [...form.querySelectorAll<HTMLElement>("select, input, textarea, button")]
          .filter((el) => el.getClientRects().length > 0 && (el as HTMLInputElement).type !== "hidden")
          .filter((el) => el.getBoundingClientRect().right > box.right + 0.5)
          .map((el) => `${el.tagName.toLowerCase()}[name=${(el as HTMLInputElement).name}] right=${Math.round(el.getBoundingClientRect().right)} > ${Math.round(box.right)}`);
      }),
    );
    expect(outside, `@${width}`).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `pretečenie @${width}`).toBe(true);
  }
});
