import type { Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";

/**
 * Prihlásenie v teste bez formulára. Od zapnutia CAPTCHA v Supabase (Attack Protection,
 * Turnstile token z /prihlasenie) lokálny formulár neprejde — widget Cloudflare je viazaný
 * na produkčnú doménu. Session preto vznikne cez service role: admin `generateLink`
 * (magic link, e-mail sa NEODOŠLE) → `verifyOtp` s token_hash (CAPTCHA ho nevyžaduje).
 * Cookies zapíše priamo @supabase/ssr — rovnaký tvar a delenie, aký číta appka.
 */
export async function sessionLogin(page: Page, email: string, baseURL: string): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error || !data.properties?.hashed_token) throw new Error(`generateLink ${email}: ${error?.message}`);

  const jar: { name: string; value: string }[] = [];
  const ssr = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => jar,
      setAll: (cookies) => {
        for (const c of cookies) {
          const i = jar.findIndex((j) => j.name === c.name);
          if (i >= 0) jar.splice(i, 1);
          if (c.value) jar.push({ name: c.name, value: c.value });
        }
      },
    },
  });
  const { error: verifyErr } = await ssr.auth.verifyOtp({ token_hash: data.properties.hashed_token, type: "magiclink" });
  if (verifyErr) throw new Error(`verifyOtp ${email}: ${verifyErr.message}`);

  await page.context().addCookies(jar.map((c) => ({ ...c, url: baseURL })));
}

/**
 * Ako sessionLogin, ale prihlási sa len raz za beh (proces workera) pre daný e-mail a adresu — ďalšie testy dostanú
 * tie isté cookies. Šetrí limit Supabase Auth na overenia (veľa prihlásení za sebou → „Request rate limit reached“).
 * Session (access token) platí hodinu; middleware ju pri navigácii len overuje (getClaims), neobnovuje.
 */
const sessionCache = new Map<string, { name: string; value: string; domain: string; path: string }[]>();
export async function cachedSessionLogin(page: Page, email: string, baseURL: string): Promise<void> {
  const key = `${email}|${baseURL}`;
  const cached = sessionCache.get(key);
  if (cached) {
    await page.context().addCookies(cached);
    return;
  }
  await sessionLogin(page, email, baseURL);
  const cookies = await page.context().cookies(baseURL);
  sessionCache.set(
    key,
    cookies.filter((c) => c.name.startsWith("sb-")).map(({ name, value, domain, path }) => ({ name, value, domain, path })),
  );
}

/** Id používateľa podľa e-mailu (service role) — namiesto signInWithPassword, ktoré CAPTCHA odmietne. */
export async function userIdByEmail(email: string): Promise<string> {
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  for (let page = 1; page < 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`listUsers: ${error.message}`);
    const user = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (user) return user.id;
    if (data.users.length < 1000) break;
  }
  throw new Error(`Používateľ ${email} neexistuje.`);
}

/**
 * Prihlásený Supabase klient pre testy RLS (namiesto signInWithPassword, ktoré CAPTCHA
 * odmietne) — magic link cez service role (e-mail sa neodošle), session v pamäti.
 */
export async function apiSession(email: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, opts);
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error || !data.properties?.hashed_token) throw new Error(`generateLink ${email}: ${error?.message}`);
  const api = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, opts);
  const { data: session, error: verifyErr } = await api.auth.verifyOtp({ token_hash: data.properties.hashed_token, type: "magiclink" });
  if (verifyErr || !session.user) throw new Error(`verifyOtp ${email}: ${verifyErr?.message}`);
  return { api, userId: session.user.id };
}
