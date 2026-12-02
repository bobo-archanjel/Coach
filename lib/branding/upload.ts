import "server-only";
import { randomUUID } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ICON_VARIANTS, brandIconPath, brandObjectPath, isOwnBrandPath, isOwnIconPath, type BrandImageKind, type IconVariant } from "./image";
import { renderAppIcons } from "./appIcons";
import { STORED_IMAGE_MAX_BYTES } from "./validation";
import { BRANDING_BUCKET } from "./server";

// spracovanie vstupu je v čistom module (testy bez server-only) — tu sa len znovu exportuje
export { processBrandImage, type ProcessImageError } from "./process";

/**
 * Nahrá už spracovaný obrázok do bucketu cez service role (jediná cesta zápisu, viď 0075)
 * pod serverom vygenerovaným názvom a zmaže predchádzajúci súbor. Vráti novú cestu.
 */
export async function storeBrandImage(
  admin: SupabaseClient,
  trainerId: string,
  kind: BrandImageKind,
  webp: Buffer,
  previousPath: string | null,
): Promise<{ path: string } | { error: string }> {
  const path = brandObjectPath(trainerId, kind, randomUUID());
  const { error } = await admin.storage.from(BRANDING_BUCKET).upload(path, webp, {
    contentType: "image/webp",
    cacheControl: "31536000", // názov obsahuje UUID → obsah sa nikdy nemení
    upsert: false,
  });
  if (error) return { error: error.message };
  if (previousPath) await removeBrandImage(admin, trainerId, kind, previousPath);
  return { path };
}

/** Zmaže súbor značky — len ak cesta patrí tomuto trénerovi a má očakávaný tvar. Chyba sa neprepúšťa (best effort). */
export async function removeBrandImage(admin: SupabaseClient, trainerId: string, kind: BrandImageKind, path: string | null): Promise<void> {
  if (!isOwnBrandPath(trainerId, path, kind) || !path) return;
  const { error } = await admin.storage.from(BRANDING_BUCKET).remove([path]);
  if (error) console.error("branding.removeBrandImage:", error.message);
}

/** Cesty vygenerovaných ikon appky v buckete (všetky štyri naraz). */
export type IconPaths = Record<IconVariant, string>;

/**
 * Z loga (WebP) a farby značky vygeneruje ikony appky a nahrá ich (PNG, UUID názvy) cez service role.
 * Pri čiastočnom zlyhaní nahrané súbory vráti späť — buď všetky štyri, alebo žiadna.
 */
export async function storeAppIcons(
  admin: SupabaseClient,
  trainerId: string,
  logoWebp: Buffer,
  accent: string | null,
): Promise<{ paths: IconPaths } | { error: string }> {
  let rendered;
  try {
    rendered = await renderAppIcons(logoWebp, accent);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "icon render failed" };
  }
  const bytes: Record<IconVariant, Buffer> = {
    "192": rendered.png192,
    "512": rendered.png512,
    maskable: rendered.maskable512,
    apple: rendered.apple180,
  };
  const paths = {} as IconPaths;
  for (const variant of ICON_VARIANTS) {
    const path = brandIconPath(trainerId, variant, randomUUID());
    const { error } = await admin.storage.from(BRANDING_BUCKET).upload(path, bytes[variant], {
      contentType: "image/png",
      cacheControl: "31536000", // názov obsahuje UUID → obsah sa nikdy nemení
      upsert: false,
    });
    if (error) {
      await removeAppIcons(admin, trainerId, paths);
      return { error: error.message };
    }
    paths[variant] = path;
  }
  return { paths };
}

/** Zmaže ikony appky — len cesty, ktoré patria tomuto trénerovi a majú očakávaný tvar (best effort). */
export async function removeAppIcons(
  admin: SupabaseClient,
  trainerId: string,
  paths: Partial<Record<IconVariant, string | null | undefined>>,
): Promise<void> {
  const own = ICON_VARIANTS.map((v) => paths[v]).filter(
    (p, i): p is string => typeof p === "string" && isOwnIconPath(trainerId, p, ICON_VARIANTS[i]),
  );
  if (own.length === 0) return;
  const { error } = await admin.storage.from(BRANDING_BUCKET).remove(own);
  if (error) console.error("branding.removeAppIcons:", error.message);
}

/** Stiahne uložené logo z bucketu (na prepočet ikon po zmene farby bez nového nahrávania). */
export async function downloadBrandLogo(admin: SupabaseClient, trainerId: string, logoPath: string | null): Promise<Buffer | null> {
  if (!logoPath || !isOwnBrandPath(trainerId, logoPath, "logo")) return null;
  const { data, error } = await admin.storage.from(BRANDING_BUCKET).download(logoPath);
  if (error || !data) return null;
  const buf = Buffer.from(await data.arrayBuffer());
  return buf.byteLength > 0 && buf.byteLength <= STORED_IMAGE_MAX_BYTES ? buf : null;
}
