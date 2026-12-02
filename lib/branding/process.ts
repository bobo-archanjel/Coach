// FitPilot — overenie a znovu zakódovanie nahraného obrázka značky (čistý modul bez server-only,
// aby sa dal testovať; volá ho lib/branding/upload.ts a akcie).
import sharp from "sharp";
import { IMAGE_MAX_SIDE, sniffImageType, type BrandImageKind } from "./image";
import { maxUploadBytesFor } from "./validation";

export type ProcessImageError = "tooLarge" | "badType" | "decodeFailed";

/**
 * Max. počet pixelov na vstupe (ochrana pred „pixel bombou“ — malý súbor, obrovský obrázok).
 * Logá do 3 MB môžu byť aj 4096×4096 (16,7 Mpx), preto majú vyšší strop (5000×5000); fotky ostávajú na 16 Mpx.
 */
const MAX_INPUT_PIXELS = 16_000_000;
const MAX_LOGO_INPUT_PIXELS = 25_000_000;

/**
 * Overí a znovu zakóduje nahraný obrázok: veľkosť (limit podľa druhu: logo 3 MB, fotka/galéria 1 MB) → magic bytes → dekódovanie sharpom
 * s limitom pixelov → otočenie podľa EXIF → zmenšenie → WebP BEZ metadát (sharp ich v
 * predvolenom stave nekopíruje). Re-enkódovanie neutralizuje polyglotov (platný obrázok
 * s pripojeným skriptom/archívom) — z pôvodných bajtov sa nezachová nič.
 */
export async function processBrandImage(
  bytes: Uint8Array,
  kind: BrandImageKind,
): Promise<{ ok: true; webp: Buffer } | { ok: false; error: ProcessImageError }> {
  if (bytes.byteLength === 0 || bytes.byteLength > maxUploadBytesFor(kind)) return { ok: false, error: "tooLarge" };
  if (!sniffImageType(bytes)) return { ok: false, error: "badType" };
  try {
    const side = IMAGE_MAX_SIDE[kind];
    const pixels = kind === "logo" || kind === "logodark" ? MAX_LOGO_INPUT_PIXELS : MAX_INPUT_PIXELS;
    const webp = await sharp(bytes, { limitInputPixels: pixels, failOn: "error", animated: false })
      .rotate()
      .resize({ width: side, height: side, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 86 })
      .toBuffer();
    return { ok: true, webp };
  } catch {
    return { ok: false, error: "decodeFailed" };
  }
}
