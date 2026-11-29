// FitPilot — fotky receptov (migrácia 0096): čisté funkcie bez Next/Supabase (použiteľné aj v klientskych komponentoch).
// Fotka receptu je buď súbor v súkromnom buckete `recipes` ("<trainer>/<uuid>.webp", podpisuje server), alebo
// statický súbor v repozitári: `static:recipes/library/<slug>.webp` = verejný súbor `/recipes/library/<slug>.webp`
// (fotky knižnice FitPilot z Unsplash, kópia receptu ich preberá). Testy: e2e/recipe-library.spec.ts.

/** Jediný povolený tvar statickej cesty — chráni pred podvrhnutými hodnotami v DB (path traversal, cudzie adresy). */
export const STATIC_IMAGE_RE = /^static:(recipes\/library\/[a-z0-9-]{1,80}\.webp)$/;

/** Začína cesta predponou `static:` (aj neplatná — takú nikdy nepodpisovať ani nemazať v Storage)? */
export function isStaticImagePath(path: string | null | undefined): boolean {
  return typeof path === "string" && path.startsWith("static:");
}

/** Verejná URL statickej fotky ("/recipes/library/<slug>.webp"); neplatná alebo nestatická cesta → null. */
export function staticImageUrl(path: string | null | undefined): string | null {
  if (typeof path !== "string") return null;
  const m = STATIC_IMAGE_RE.exec(path);
  return m ? `/${m[1]}` : null;
}

/** Zdroj fotky (Unsplash) — zobrazuje sa ako „Foto: <autor> / Unsplash“. */
export interface ImageCredit {
  authorName: string;
  authorUrl: string;
  photoUrl: string;
}

const UNSPLASH_URL_RE = /^https:\/\/unsplash\.com\/[A-Za-z0-9@._~\-/]*(\?[A-Za-z0-9=&_.\-]*)?$/;

/** Zvaliduje JSONB `image_credit` z DB ({author_name, author_url, photo_url}); nič iné ako unsplash.com odkazy neprejde. */
export function parseImageCredit(v: unknown): ImageCredit | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const name = typeof o.author_name === "string" ? o.author_name.trim() : "";
  const author = o.author_url;
  const photo = o.photo_url;
  if (!name || name.length > 120) return null;
  if (typeof author !== "string" || !UNSPLASH_URL_RE.test(author)) return null;
  if (typeof photo !== "string" || !UNSPLASH_URL_RE.test(photo)) return null;
  return { authorName: name, authorUrl: author, photoUrl: photo };
}
