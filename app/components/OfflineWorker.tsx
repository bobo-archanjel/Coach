"use client";

import { useEffect } from "react";

/**
 * Zaregistruje public/sw.js, ktorý pri výpadku internetu ukáže /offline.html namiesto chybovej stránky
 * prehliadača (po pripojení sa stránka obnoví sama). Len pre danú časť appky (`scope`), nie pre web.
 * Vo vývoji vypnuté — worker by tam prežil medzi vetvami.
 */
export function OfflineWorker({ scope }: { scope: "/portal" | "/dashboard" }) {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope }).catch(() => {});
  }, [scope]);
  return null;
}
