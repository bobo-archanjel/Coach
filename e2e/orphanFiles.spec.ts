// i18n-ignore-file: e2e — vymyslené dáta
import { test, expect } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { accountIsGone, MAX_FOLDERS_PER_RUN, purgeFolderIfOrphan, purgeOrphanFiles, TRAINER_BUCKETS } from "../lib/storage/orphanFiles";
import { TERMS_VERSION } from "../lib/legal/terms";

/**
 * Súbory po zmazaných účtoch trénerov (GDPR). Mazanie je nevratné — pri akejkoľvek pochybnosti sa nesmie zmazať nič.
 * Čisté testy s falošným klientom + živý test na dočasnom účte (nikdy nespúšťa ostré čistenie celého úložiska).
 */
try {
  process.loadEnvFile(".env.local");
} catch {
  /* bez .env.local sa živý test preskočí */
}

type Auth = "exists" | "gone" | "http404" | "down";
function fake(opts: { files: Record<string, string[]>; profiles?: string[]; auth?: Record<string, Auth>; profilesError?: boolean; listError?: boolean; removeError?: boolean }) {
  const files = structuredClone(opts.files);
  const removed: string[] = [];
  const admin = {
    storage: {
      from: (bucket: string) => ({
        list: async (prefix: string, o: { limit: number; offset: number }) => {
          if (opts.listError) return { data: null, error: { message: "down" } };
          const all = files[bucket] ?? [];
          const names = prefix
            ? all.filter((f) => f.startsWith(`${prefix}/`)).map((f) => ({ name: f.slice(prefix.length + 1), id: "f" }))
            : [...new Set(all.map((f) => f.split("/")[0]))].map((n) => ({ name: n, id: all.includes(n) ? "f" : null }));
          return { data: names.slice(o.offset, o.offset + o.limit), error: null };
        },
        remove: async (paths: string[]) => {
          if (opts.removeError) return { data: null, error: { message: "down" } };
          removed.push(...paths.map((p) => `${bucket}:${p}`));
          files[bucket] = (files[bucket] ?? []).filter((f) => !paths.includes(f));
          return { data: [], error: null };
        },
      }),
    },
    from: () => ({
      select: () => ({
        eq: (_: string, id: string) => ({
          maybeSingle: async () => (opts.profilesError ? { data: null, error: { message: "down" } } : { data: opts.profiles?.includes(id) ? { id } : null, error: null }),
        }),
      }),
    }),
    auth: {
      admin: {
        getUserById: async (id: string) => {
          const a = opts.auth?.[id] ?? "gone";
          if (a === "exists") return { data: { user: { id } }, error: null };
          const error = a === "gone" ? { status: 404, code: "user_not_found", message: "User not found" } : a === "http404" ? { status: 404, message: "Not Found" } : { status: 500, message: "down" };
          return { data: { user: null }, error };
        },
      },
    },
  };
  return { admin: admin as unknown as SupabaseClient, removed };
}

const A = randomUUID();
const B = randomUUID();

test.describe("čistá logika", () => {
  test("zmaže súbory zmazaného účtu v oboch bucketoch, existujúci účet a cudzie tvary nechá", async () => {
    const { admin, removed } = fake({
      files: { branding: [`${A}/logo-1.webp`, `${A}/photo-2.webp`, `${B}/logo-3.webp`, "static/x.webp", "koren.webp"], recipes: [`${A}/r.webp`, `${B}/r.webp`] },
      profiles: [B],
    });
    expect(await purgeOrphanFiles(admin, false)).toEqual({ folders: 4, orphanFolders: 2, files: 3, failed: 0 });
    expect(removed.sort()).toEqual([`branding:${A}/logo-1.webp`, `branding:${A}/photo-2.webp`, `recipes:${A}/r.webp`].sort());
    // druhý beh už nemá čo mazať
    expect(await purgeOrphanFiles(admin, false)).toEqual({ folders: 2, orphanFolders: 0, files: 0, failed: 0 });
  });

  test("dry nič nemaže, len počíta", async () => {
    const { admin, removed } = fake({ files: { branding: [`${A}/logo-1.webp`], recipes: [`${A}/r.webp`] } });
    expect(await purgeOrphanFiles(admin, true)).toEqual({ folders: 2, orphanFolders: 2, files: 2, failed: 0 });
    expect(removed).toEqual([]);
  });

  test("účet s profilom, s Auth účtom alebo s nejasnou odpoveďou sa nikdy nezmaže", async () => {
    const files = { branding: [`${A}/logo-1.webp`] };
    for (const opts of [{ profiles: [A] }, { auth: { [A]: "exists" as const } }]) {
      const { admin, removed } = fake({ files, ...opts });
      expect(await purgeOrphanFiles(admin, false)).toMatchObject({ orphanFolders: 0, failed: 0 });
      expect(removed).toEqual([]);
    }
    for (const opts of [{ profilesError: true }, { auth: { [A]: "http404" as const } }, { auth: { [A]: "down" as const } }]) {
      const { admin, removed } = fake({ files, ...opts });
      expect(await purgeOrphanFiles(admin, false)).toMatchObject({ orphanFolders: 0, failed: 1 });
      expect(removed).toEqual([]);
    }
  });

  test("chyba zoznamu zastaví beh, chyba mazania sa počíta ako zlyhanie", async () => {
    await expect(purgeOrphanFiles(fake({ files: {}, listError: true }).admin, false)).rejects.toThrow(/list/);
    expect(await purgeOrphanFiles(fake({ files: { branding: [`${A}/x.webp`] }, removeError: true }).admin, false)).toMatchObject({ orphanFolders: 0, files: 0, failed: 1 });
  });

  test("priečinok, ktorý nie je UUID malými písmenami, sa neoveruje ani nemaže", async () => {
    const { admin, removed } = fake({ files: { branding: ["library/x.webp"] } });
    for (const name of ["library", A.toUpperCase(), `${A}/..`, ""]) {
      expect(await accountIsGone(admin, name)).toBe(false);
      expect(await purgeFolderIfOrphan(admin, "branding", name, false)).toBeNull();
    }
    expect(removed).toEqual([]);
  });

  test("stránkovanie: viac než 1000 súborov sa zmaže celých; strop priečinkov na beh platí", async () => {
    const many = fake({ files: { branding: Array.from({ length: 2300 }, (_, i) => `${A}/f${i}.webp`) } });
    expect(await purgeOrphanFiles(many.admin, false)).toMatchObject({ orphanFolders: 1, files: 2300 });
    expect(many.removed.length).toBe(2300);
    const lots = fake({ files: { branding: Array.from({ length: MAX_FOLDERS_PER_RUN + 5 }, () => `${randomUUID()}/x.webp`) } });
    expect((await purgeOrphanFiles(lots.admin, false)).orphanFolders).toBe(MAX_FOLDERS_PER_RUN);
  });
});

test("cron vyžaduje CRON_SECRET", async ({ request }) => {
  for (const path of ["/api/cron/orphan-files", "/api/cron/orphan-files?dry=1"]) expect((await request.get(path)).status()).toBe(401);
});

test("naživo: súbory dočasného trénera ostanú, kým účet existuje, a po zmazaní účtu zmiznú", async ({}, info) => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  test.skip(!url || !key, "Chýba Supabase service role.");
  test.skip(info.project.name !== "desktop", "Zápis do DB a úložiska len raz (desktop).");
  test.setTimeout(90_000);
  const admin = createClient(url!, key!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await admin.auth.admin.createUser({
    email: `e2e-subory-${Date.now()}@fitpilot-testaccount.com`,
    password: "E2eSubory#2026!",
    email_confirm: true,
    user_metadata: { full_name: "E2E Súbory", role: "trainer", terms_version: TERMS_VERSION },
  });
  expect(error).toBeNull();
  const id = data.user!.id;
  const names = [`logo-${randomUUID()}.webp`, `photo-${randomUUID()}.webp`];
  const list = async (b: string) => ((await admin.storage.from(b).list(id)).data ?? []).map((f) => f.name).sort();
  let deleted = false;
  try {
    const webp = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#d9694a" } }).webp().toBuffer();
    for (const b of TRAINER_BUCKETS)
      for (const n of names) expect((await admin.storage.from(b).upload(`${id}/${n}`, webp, { contentType: "image/webp" })).error).toBeNull();

    // účet existuje → nič sa nemaže
    for (const b of TRAINER_BUCKETS) {
      expect(await purgeFolderIfOrphan(admin, b, id, false)).toBeNull();
      expect(await list(b)).toEqual([...names].sort());
    }

    // zmazanie účtu ako po 30-dňovej lehote (0062) — súbory samé neodídu
    expect((await admin.rpc("purge_trainer", { p_trainer: id })).error).toBeNull();
    deleted = true;
    expect(await accountIsGone(admin, id)).toBe(true);
    for (const b of TRAINER_BUCKETS) {
      expect((await list(b)).length).toBe(2);
      expect(await purgeFolderIfOrphan(admin, b, id, true)).toBe(2);
      expect((await list(b)).length, "dry nemaže").toBe(2);
      expect(await purgeFolderIfOrphan(admin, b, id, false)).toBe(2);
      expect(await list(b)).toEqual([]);
    }
  } finally {
    for (const b of TRAINER_BUCKETS) await admin.storage.from(b).remove(names.map((n) => `${id}/${n}`));
    if (!deleted) await admin.auth.admin.deleteUser(id);
  }
});
