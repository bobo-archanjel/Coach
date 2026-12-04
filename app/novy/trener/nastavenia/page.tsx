import { requireTrainer } from "../_data-ostatne/auth";
import { loadSettings, type SettingsData } from "../_data-ostatne/nastavenia";
import { isOstatnePreview } from "../_i18n-ostatne-server";
import { PREVIEW_SETTINGS } from "../_preview/nastavenia";
import { Scope } from "../_ui-ostatne/Scope";
import { SettingsView } from "../_ui-ostatne/SettingsView";

/** Nastavenia trénera. `?sekcia=` otvorí záložku (ucet, komunikacia, znacka, stranka, predplatne, aplikacia). */
export default async function NastaveniaPage({ searchParams }: { searchParams: Promise<{ sekcia?: string; preview?: string }> }) {
  const sp = await searchParams;
  const preview = isOstatnePreview(sp);
  let data: SettingsData;
  if (preview) data = PREVIEW_SETTINGS;
  else {
    const { supabase, user } = await requireTrainer();
    data = await loadSettings(supabase, user);
  }
  return (
    <Scope preview={preview}>
      <SettingsView data={data} initial={sp.sekcia} />
    </Scope>
  );
}
