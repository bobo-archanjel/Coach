import { test, expect } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { apiSession, sessionLogin, userIdByEmail } from "./helpers/sessionLogin";
import { dateKeyInTz, dayTitle, monthParam, parseMonthParam, shiftMonth } from "../lib/calendar/month";

/**
 * Udalosť trénera bez klienta (migrácia 0097): bez vybraného klienta vznikne vlastná udalosť
 * (client_id null) — vidí ju len tréner. Pokrýva formulár (hint, tlačidlo „Pridať pre seba“),
 * zobrazenie „Len pre mňa“, úpravu klient ↔ nikto, zmazanie, RLS (klient ju nevidí, cudzí
 * klient sa odmietne) a že tlačidlo „Späť na termíny dňa“ je preč. Test sa preskočí, ak
 * migrácia 0097 ešte nebeží (client_id je NOT NULL). Všetky riadky sa na konci zmažú.
 * Snímky (voliteľne): KAL_SHOTS=/cesta/k/adresaru, šírka okna KAL_VW=390 (výška KAL_VH).
 */
try {
  process.loadEnvFile(".env.local");
} catch {
  /* bez .env.local sa test preskočí */
}
const env = {
  url: process.env.NEXT_PUBLIC_SUPABASE_URL,
  serviceRole: process.env.SUPABASE_SERVICE_ROLE_KEY,
  trainerEmail: process.env.E2E_TRAINER_EMAIL,
  clientEmail: process.env.E2E_CLIENT_EMAIL,
};
const hasEnv = Object.values(env).every(Boolean);

test.describe("kalendár — udalosť bez klienta (0097)", () => {
  test.skip(!hasEnv, "Chýbajú E2E_* údaje alebo Supabase env (aj service role).");

  test("vytvoriť, zobraziť, upraviť klient ↔ nikto, zmazať; klient ju nevidí", async ({ page, baseURL }, testInfo) => {
    test.setTimeout(180_000);
    const admin: SupabaseClient = createClient(env.url!, env.serviceRole!, { auth: { persistSession: false, autoRefreshToken: false } });
    const prefix = `E2E vlastna ${testInfo.project.name} ${Date.now()}`;
    const shots = process.env.KAL_SHOTS;
    const vw = Number(process.env.KAL_VW);
    if (vw) await page.setViewportSize({ width: vw, height: Number(process.env.KAL_VH) || 900 });
    const shot = async (name: string) => {
      if (shots) await page.screenshot({ path: `${shots}/${vw || testInfo.project.name}-${name}.png` });
    };

    // Migrácia 0097 beží? (client_id smie byť NULL — vložíme a hneď zmažeme testovací riadok.)
    const trainerId = await userIdByEmail(env.trainerEmail!);
    const probe = await admin
      .from("appointments")
      .insert({ trainer_id: trainerId, client_id: null, title: `${prefix} sonda`, starts_at: new Date(Date.now() + 40 * 86_400_000).toISOString() })
      .select("id")
      .single();
    if (probe.data) await admin.from("appointments").delete().eq("id", probe.data.id);
    test.skip(Boolean(probe.error), `Migrácia 0097 (appointments bez klienta) ešte nebeží: ${probe.error?.message}`);

    try {
      const { data: myClients } = await admin.from("clients").select("id, full_name").eq("trainer_id", trainerId).order("full_name");
      const mine = myClients ?? [];
      test.skip(mine.length === 0, "QA tréner nemá žiadneho klienta — úprava klient ↔ nikto sa nedá overiť.");

      const todayKey = dateKeyInTz(new Date());
      const next = shiftMonth(parseMonthParam(undefined, todayKey), 1);
      const dayKey = `${monthParam(next)}-16`;
      const title = `${prefix} porada`;

      await sessionLogin(page, env.trainerEmail!, baseURL!);
      await page.goto(`/dashboard/kalendar?mesiac=${monthParam(next)}`);
      await page.locator(`[data-date="${dayKey}"]`).click();
      const dialog = page.getByRole("dialog", { name: dayTitle(dayKey, "sk") });
      await expect(dialog).toBeVisible();
      await shot("den-prazdny");

      // formulár: s jediným klientom je predvybraný — zruš výber, ostane vlastná udalosť
      await dialog.getByRole("button", { name: `Nový termín na ${dayTitle(dayKey, "sk")}` }).click();
      for (const c of mine) {
        const chip = dialog.getByRole("button", { name: `Odobrať klienta ${c.full_name}` });
        if (await chip.count()) await chip.click();
      }
      await expect(dialog.getByTestId("own-event-hint")).toHaveText("Bez klienta — udalosť uvidíš len ty.");
      await expect(dialog.getByRole("button", { name: "Pridať pre seba" })).toBeVisible();
      // tlačidlo „Späť na termíny dňa“ už neexistuje
      await expect(dialog.getByRole("button", { name: "Späť na termíny dňa" })).toHaveCount(0);
      await shot("formular-bez-klienta");

      // s vybraným klientom sa hint stratí a tlačidlo sa vráti na „Pridať termín“
      await dialog.getByRole("button", { name: "Vyber klientov" }).click();
      await dialog.getByRole("checkbox", { name: mine[0].full_name }).click();
      await dialog.getByRole("button", { name: "Hotovo" }).click();
      await expect(dialog.getByTestId("own-event-hint")).toHaveCount(0);
      await expect(dialog.getByRole("button", { name: "Pridať termín", exact: true })).toBeVisible();
      await shot("formular-s-klientom");
      await dialog.getByRole("button", { name: `Odobrať klienta ${mine[0].full_name}` }).click();

      await dialog.locator('input[name="title"]').fill(title);
      await dialog.locator('input[name="time"]').fill("09:30");
      await dialog.getByRole("button", { name: "Pridať pre seba" }).click();

      // po uložení späť na zoznam dňa (nie formulár) s označením „Len pre mňa“
      const list = dialog.getByTestId("day-appointments");
      await expect(list).toContainText(title, { timeout: 20_000 });
      await expect(list).toContainText("Len pre mňa");
      await expect(dialog.locator('input[name="date"]')).toHaveCount(0);
      await shot("den-vlastna-udalost");

      const { data: rows } = await admin.from("appointments").select("id, client_id, trainer_id").eq("title", title);
      expect(rows).toHaveLength(1);
      expect(rows![0].client_id).toBeNull();
      expect(rows![0].trainer_id).toBe(trainerId);
      const apptId = rows![0].id as string;

      // zavrieť a znova otvoriť deň → zoznam, nie formulár
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await page.locator(`[data-date="${dayKey}"]`).click();
      await expect(page.getByRole("dialog").getByTestId("day-appointments")).toContainText(title);
      await expect(page.getByRole("dialog").locator('input[name="date"]')).toHaveCount(0);

      // RLS: QA klient udalosť nevidí; cudzie client_id tréner nevloží
      const client = await apiSession(env.clientEmail!);
      const seen = await client.api.from("appointments").select("id").eq("id", apptId);
      expect(seen.error).toBeNull();
      expect(seen.data ?? []).toEqual([]);
      const trainer = await apiSession(env.trainerEmail!);
      const own = await trainer.api.from("appointments").select("id").eq("id", apptId);
      expect(own.data).toHaveLength(1);
      const mineIds = mine.map((c) => c.id);
      const { data: foreign } = await admin.from("clients").select("id").not("id", "in", `(${mineIds.join(",")})`).limit(1);
      if (foreign?.length) {
        const bad = await trainer.api
          .from("appointments")
          .insert({ trainer_id: trainerId, client_id: foreign[0].id, title: `${prefix} cudzi`, starts_at: new Date(Date.now() + 41 * 86_400_000).toISOString() });
        expect(bad.error, "cudzí klient musí byť odmietnutý").not.toBeNull();
        const badUpd = await trainer.api.from("appointments").update({ client_id: foreign[0].id }).eq("id", apptId).select("id");
        expect(badUpd.error !== null || (badUpd.data ?? []).length === 0, "prepnutie na cudzieho klienta musí zlyhať").toBe(true);
      }

      // úprava: nikto → klient → nikto
      const dlg = page.getByRole("dialog");
      await dlg.getByRole("button", { name: "Upraviť" }).click();
      const select = dlg.locator('select[name="client_id"]');
      await expect(select).toHaveValue("");
      await expect(select.locator("option").first()).toHaveText("Bez klienta (len pre mňa)");
      await shot("uprava-bez-klienta");
      await select.selectOption(mine[0].id);
      await dlg.getByRole("button", { name: "Uložiť zmeny" }).click();
      await expect(dlg.locator('select[name="client_id"]')).toHaveCount(0, { timeout: 20_000 }); // editor sa zavrel
      await expect(dlg.getByTestId("day-appointments")).toContainText(mine[0].full_name);
      await expect(dlg.getByTestId("day-appointments")).not.toContainText("Len pre mňa");
      expect((await admin.from("appointments").select("client_id").eq("id", apptId).single()).data!.client_id).toBe(mine[0].id);

      await dlg.getByRole("button", { name: "Upraviť" }).click();
      await dlg.locator('select[name="client_id"]').selectOption("");
      await dlg.getByRole("button", { name: "Uložiť zmeny" }).click();
      await expect(dlg.locator('select[name="client_id"]')).toHaveCount(0, { timeout: 20_000 });
      await expect(dlg.getByTestId("day-appointments")).toContainText("Len pre mňa");
      expect((await admin.from("appointments").select("client_id").eq("id", apptId).single()).data!.client_id).toBeNull();

      // zmazanie
      await dlg.getByRole("button", { name: "Zmazať", exact: true }).click();
      await dlg.getByRole("button", { name: "Zmazať termín", exact: true }).click();
      await expect(dlg.getByText("Na tento deň nemáš nič naplánované.")).toBeVisible({ timeout: 20_000 });
      expect((await admin.from("appointments").select("id").eq("id", apptId)).data).toEqual([]);
    } finally {
      await admin.from("appointments").delete().like("title", `${prefix}%`);
    }
  });
});
