import "server-only";
import { cache } from "react";
import { getUser as rawGetUser } from "@/lib/supabase/server";

/**
 * Ako `getUser` z lib/supabase/server (rovnaký tvar výsledku, jeden dopyt na request), ale nikdy nehodí:
 * pri expirovanej session / neplatnom refresh tokene (middleware /novy session neobnovuje) vráti
 * `user: null`, takže stránka urobí redirect na /novy/prihlasenie namiesto pádu alebo visenia.
 */
export const getUser = cache(async () => {
  try {
    return await rawGetUser();
  } catch {
    return { data: { user: null }, error: null };
  }
});
