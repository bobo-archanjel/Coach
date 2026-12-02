// FitPilot — mazanie súborov po zmazaných účtoch trénerov (GDPR). Kaskáda v databáze (purge_trainer, 0062) zmaže riadky,
// ale súbory v Storage nie: databáza drží len cestu. Oba buckety majú súbory v priečinku `<id trénera>/…`, takže priečinok,
// ktorého účet už neexistuje, je osirelý. Volá denný cron app/api/cron/orphan-files (service role).
//
// Mazanie je nevratné, preto:
//  * priečinok sa zmaže LEN keď databáza aj Auth výslovne potvrdia, že účet neexistuje (profiles bez riadku A Auth `user_not_found`);
//    akákoľvek chyba alebo nejasná odpoveď = priečinok sa nechá na ďalší beh,
//  * iné priečinky než UUID malými písmenami a súbory v koreni bucketu sa ignorujú,
//  * najviac MAX_FOLDERS_PER_RUN priečinkov na beh; `dry` nič nemaže, len počíta.
// Bez `server-only` a bez I/O okrem odovzdaného klienta (testy: e2e/orphanFiles.spec.ts).

import type { SupabaseClient } from "@supabase/supabase-js";

/** Buckety s priečinkom na trénera (0075 branding, 0094 recipes). Nový bucket s rovnakým tvarom pridaj sem. */
export const TRAINER_BUCKETS = ["branding", "recipes"] as const;
export const MAX_FOLDERS_PER_RUN = 100;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PAGE = 1000;
const MAX_PAGES = 50; // poistka proti nekonečnému stránkovaniu

type Entry = { name: string; id: string | null };

/** Všetky položky priečinka (`""` = koreň bucketu); položka bez `id` je priečinok. */
async function listAll(admin: SupabaseClient, bucket: string, prefix: string): Promise<Entry[]> {
  const out: Entry[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await admin.storage.from(bucket).list(prefix, { limit: PAGE, offset: page * PAGE, sortBy: { column: "name", order: "asc" } });
    if (error || !data) throw new Error(`list ${bucket}: ${error?.message ?? "no data"}`);
    out.push(...data.map((e) => ({ name: e.name, id: (e.id as string | null | undefined) ?? null })));
    if (data.length < PAGE) return out;
  }
  throw new Error(`list ${bucket}: too many pages`);
}

/** true LEN keď účet určite neexistuje: profil chýba a Auth odpovie „user not found“. Nejasná odpoveď = výnimka. */
export async function accountIsGone(admin: SupabaseClient, userId: string): Promise<boolean> {
  if (!UUID_RE.test(userId)) return false;
  const { data, error } = await admin.from("profiles").select("id").eq("id", userId).maybeSingle();
  if (error) throw new Error(`profiles: ${error.message}`);
  if (data) return false;
  const res = await admin.auth.admin.getUserById(userId);
  if (res.data?.user) return false;
  // len výslovný kód — samotné 404 by mohla vrátiť aj zlá adresa alebo výpadok
  if (res.error?.code === "user_not_found") return true;
  throw new Error(`auth: ${res.error?.message ?? "unclear answer"}`);
}

/** Zmaže súbory jedného priečinka, ak jeho účet už neexistuje. `null` = účet existuje (nič sa nemaže), inak počet súborov. */
export async function purgeFolderIfOrphan(admin: SupabaseClient, bucket: string, folder: string, dry: boolean): Promise<number | null> {
  if (!UUID_RE.test(folder) || !(await accountIsGone(admin, folder))) return null;
  const paths = (await listAll(admin, bucket, folder)).filter((e) => e.id !== null).map((e) => `${folder}/${e.name}`);
  if (dry) return paths.length;
  for (let i = 0; i < paths.length; i += PAGE) {
    const { error } = await admin.storage.from(bucket).remove(paths.slice(i, i + PAGE));
    if (error) throw new Error(`remove ${bucket}: ${error.message}`);
  }
  return paths.length;
}

export interface OrphanFilesResult {
  /** prejdené priečinky trénerov */
  folders: number;
  /** osirelé priečinky (účet neexistuje) */
  orphanFolders: number;
  /** zmazané súbory (v `dry` koľko by sa zmazalo) */
  files: number;
  failed: number;
}

/** Prejde buckety a zmaže súbory osirelých priečinkov. Chyba jedného priečinka nezastaví ostatné; chyba zoznamu bucketu áno. */
export async function purgeOrphanFiles(admin: SupabaseClient, dry: boolean): Promise<OrphanFilesResult> {
  const result: OrphanFilesResult = { folders: 0, orphanFolders: 0, files: 0, failed: 0 };
  for (const bucket of TRAINER_BUCKETS) {
    const folders = (await listAll(admin, bucket, "")).filter((e) => e.id === null && UUID_RE.test(e.name)).map((e) => e.name);
    for (const folder of folders) {
      if (result.orphanFolders >= MAX_FOLDERS_PER_RUN) return result;
      result.folders++;
      try {
        const files = await purgeFolderIfOrphan(admin, bucket, folder, dry);
        if (files === null) continue;
        result.orphanFolders++;
        result.files += files;
      } catch (err) {
        result.failed++;
        console.error("orphanFiles:", bucket, err instanceof Error ? err.message : "error");
      }
    }
  }
  return result;
}
