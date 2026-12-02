// i18n-ignore-file: e2e — QA účet, slovenské texty rozhrania
import { test, expect, type Page } from "@playwright/test";
import sharp from "sharp";
import { sessionLogin } from "./helpers/sessionLogin";

/**
 * Editor receptu: vybraná (neuložená) fotka sa hneď zobrazí. CSP `img-src` nepovoľuje blob:, náhľad je preto
 * data URL. Test nič neukladá (QA tréner, nový recept).
 */
try {
  process.loadEnvFile(".env.local");
} catch {
  /* bez .env.local sa test preskočí */
}
const trainerEmail = process.env.E2E_TRAINER_EMAIL;

/** Farba stredu zobrazeného náhľadu; null = obrázok chýba alebo sa nenačítal (blokované CSP). */
const shownColor = (page: Page) =>
  page.locator("form img[class*=photoPreview]").evaluateAll((els) => {
    const img = els[0] as HTMLImageElement | undefined;
    if (!img || !img.complete || img.naturalWidth === 0) return null;
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, 0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return r > g && r > b ? "red" : b > r && b > g ? "blue" : "other";
  });

const picture = (background: { r: number; g: number; b: number }) => sharp({ create: { width: 900, height: 600, channels: 3, background } }).jpeg().toBuffer();

test("recept: náhľad vybranej fotky sa načíta, zmení s iným výberom a po odstránení zmizne", async ({ page, baseURL }) => {
  test.skip(!trainerEmail || !process.env.SUPABASE_SERVICE_ROLE_KEY, "Chýba E2E_TRAINER_EMAIL alebo Supabase service role.");
  test.setTimeout(90_000);
  const csp: string[] = [];
  page.on("console", (m) => {
    if (/Content Security Policy/i.test(m.text()) && /img-src/i.test(m.text())) csp.push(m.text());
  });
  await sessionLogin(page, trainerEmail!, baseURL!);
  await page.goto("/dashboard/jedalnicky/recepty/new");
  const input = page.locator('form input[type="file"]');

  await input.setInputFiles({ name: "red.jpg", mimeType: "image/jpeg", buffer: await picture({ r: 220, g: 40, b: 40 }) });
  await expect.poll(() => shownColor(page), { timeout: 15_000 }).toBe("red");
  await input.setInputFiles({ name: "blue.jpg", mimeType: "image/jpeg", buffer: await picture({ r: 30, g: 60, b: 220 }) });
  await expect.poll(() => shownColor(page), { timeout: 15_000 }).toBe("blue");
  await page.getByRole("button", { name: "Odstrániť fotku" }).click();
  await expect(page.locator("form img[class*=photoPreview]")).toHaveCount(0);
  expect(csp).toEqual([]);
});
