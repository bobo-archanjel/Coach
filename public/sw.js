/* FitPilot — jediná úloha: keď nejde internet, namiesto chybovej stránky prehliadača ukázať /offline.html.
   Nič iné neukladá a nemení: stránky, dáta aj obrázky idú vždy zo siete. Registruje app/components/OfflineWorker.tsx. */
const CACHE = "fp-offline-v1";
const PAGE = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.add(new Request(PAGE, { cache: "reload" }))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith("fp-offline-") && key !== CACHE) await caches.delete(key);
      // stránka sa sťahuje súbežne so štartom workera — navigácia sa nespomalí
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate" || event.request.method !== "GET") return;
  event.respondWith(
    (async () => {
      try {
        return (await event.preloadResponse) || (await fetch(event.request));
      } catch {
        return (await caches.match(PAGE)) || Response.error();
      }
    })(),
  );
});
