"use client";

// Zvonček upozornení klienta (feature/AIupgrade) — mirror app/dashboard/
// NotificationBell.tsx (tréner); do layoutu cez NotificationBellSlot (nižšie). Jeden pohľad na to, čo klient potrebuje vidieť:
// neprečítané správy od trénera (vrátane AI proaktívneho check-inu, sender
// 'system'), nové/zverejnené plány a jedálničky, blížiace sa termíny. Skladanie
// a definície sú v lib/portal/attention.ts a lib/portal/attentionData.ts
// (GET /api/portal/attention); táto komponenta rieši len načítavanie a zobrazenie.
//
// Rovnaké správanie ako trénerov zvonček: initialUnread z layoutu (bez čakania
// na plné dáta), refresh pri fokuse/otvorení/zmene trasy/intervale, a okamžite
// pri novej správe cez Supabase Realtime (RLS-scoped).

import { CHAT_SEEN_EVENT } from "@/app/components/chatSeenEvent";
import { publishLiveUnread } from "@/app/components/liveUnread";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AppLink as Link } from "../components/AppLink";
import { usePathname } from "next/navigation";
import {
  AI_COACH_HREF,
  applyPortalDismissals,
  portalAttentionTotal,
  buildPortalAttentionItems,
  type PortalAttentionData,
} from "@/lib/portal/attention";
import { dismissPortalNotificationsAction, markAllPortalMessagesReadAction } from "./attention/actions";
import styles from "./portal.module.css";

function BellIcon() {
  return (
    <svg className={styles.bellIcon} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2h-15L6 16.5ZM10 20.5a2 2 0 0 0 4 0"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const POLL_MS = 5 * 60_000;
const REALTIME_DEBOUNCE_MS = 1_500;

/** Poradie Realtime kanálov — unikátny topic na mount (viď ChatThread, rovnaký dôvod). */
let channelSeq = 0;

/* Zvonček má dve miesta — mobilnú hlavičku (layout.tsx) a bočný panel na počítači
   (PortalNav, od 880px). Predtým sa vykresľoval na oboch naraz: na mobile druhý
   zvonček presakoval do obsahu stránky a dve kópie načítavali a odoberali
   upozornenia dvakrát. Slot vykreslí zvonček len tam, kde sa práve zobrazuje. */
const DESKTOP_QUERY = "(min-width: 880px)";
function subscribeDesktop(onChange: () => void) {
  const mq = window.matchMedia(DESKTOP_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

export function NotificationBellSlot({ placement }: { placement: "header" | "side" }) {
  // server nevie šírku → do hydratácie len prázdne miesto rovnakej veľkosti (bez posunu)
  const desktop = useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => null,
  );
  const show = desktop !== null && desktop === (placement === "side");
  return show ? <NotificationBell /> : <span className={styles.bellSlot} aria-hidden="true" />;
}

export function NotificationBell({ initialUnread = 0 }: { initialUnread?: number }) {
  const t = useTranslations("bell");
  const locale = useLocale();
  const pathname = usePathname();
  const [data, setData] = useState<PortalAttentionData | null>(null);
  const [failed, setFailed] = useState(false);
  const [actionFailed, setActionFailed] = useState(false);
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === pathname;

  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const lastFetch = useRef(0);
  const inFlight = useRef(false);
  const pendingDismiss = useRef<{ keys: string[]; days: number | null } | null>(null);
  const localDismissed = useRef(new Set<string>());
  const markReadPending = useRef(false);

  // Načítanie „hneď“ (minAgeMs 0) počas iného, ešte bežiaceho načítania sa nezahodí — dobehne
  // po ňom (napr. udalosť z chatu „prečítané“ príde, kým beží načítanie po zmene stránky,
  // ktoré by vrátilo ešte starý počet).
  const refreshAgain = useRef(false);
  const refreshRef = useRef<(minAgeMs: number) => Promise<void>>(async () => {});
  const refresh = useCallback(async (minAgeMs: number) => {
    if (inFlight.current) {
      if (minAgeMs === 0) refreshAgain.current = true;
      return;
    }
    if (Date.now() - lastFetch.current < minAgeMs) return;
    inFlight.current = true;
    try {
      const res = await fetch("/api/portal/attention", { cache: "no-store" });
      const result = res.ok ? ((await res.json()) as { data: PortalAttentionData | null }).data : null;
      if (result) {
        const view = applyPortalDismissals(result, localDismissed.current);
        setData(markReadPending.current ? { ...view, unread: 0 } : view);
        setFailed(false);
      } else {
        setFailed(true);
      }
    } catch {
      setFailed(true);
    } finally {
      lastFetch.current = Date.now();
      inFlight.current = false;
      if (refreshAgain.current) {
        refreshAgain.current = false;
        void refreshRef.current(0);
      }
    }
  }, []);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  // úvodné načítanie + fokus okna + pomalý interval + Realtime nová správa
  useEffect(() => {
    void refresh(0);
    const onFocus = () => {
      if (document.visibilityState === "visible") void refresh(30_000);
    };
    document.addEventListener("visibilitychange", onFocus);
    window.addEventListener("focus", onFocus);
    const interval = window.setInterval(() => void refresh(60_000), POLL_MS);
    // chat práve označil správy ako prečítané (ChatThread) → upozornenie hneď preč
    const onChatSeen = () => void refresh(0);
    window.addEventListener(CHAT_SEEN_EVENT, onChatSeen);

    // späť online (výpadok siete) — zmeškané upozornenia hneď
    window.addEventListener("online", onChatSeen);

    // Len správy OD trénera/systému — vlastné odoslané správy klienta upozornenia nemenia.
    let alive = true;
    let debounce: number | undefined;
    let removeChannel: (() => void) | null = null;
    const soon = () => {
      window.clearTimeout(debounce);
      debounce = window.setTimeout(() => void refresh(0), REALTIME_DEBOUNCE_MS);
    };
    void import("@/lib/supabase/client").then(async ({ createRealtimeClient }) => {
      if (!alive) return;
      const supabase = await createRealtimeClient();
      if (!alive) return;
      const channel = supabase
        .channel(`portal-bell-messages-${++channelSeq}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: "sender=eq.trainer" }, soon)
        // systémové správy: presunutý / zrušený termín, pozastavená spolupráca
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: "sender=eq.system" }, soon)
        .subscribe();
      // Nový plán, jedálniček, termín, komentár, high five, makrá — jeden signálny riadok klienta (0102, RLS: len
      // vlastný). Samostatný kanál: pred migráciou môže Realtime odber odmietnuť, nesmie tým zhodiť aj správy.
      const signal = supabase
        .channel(`portal-bell-signal-${channelSeq}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "client_attention_signal" }, soon)
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "client_attention_signal" }, soon)
        .subscribe();
      removeChannel = () => {
        void supabase.removeChannel(channel);
        void supabase.removeChannel(signal);
      };
    });

    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(CHAT_SEEN_EVENT, onChatSeen);
      window.removeEventListener("online", onChatSeen);
      window.clearInterval(interval);
      window.clearTimeout(debounce);
      removeChannel?.();
    };
  }, [refresh]);

  // zmena trasy = klient mohol niečo vybaviť (otvoril plán, ...) — s throttlom.
  useEffect(() => {
    const pending = pendingDismiss.current;
    if (pending) {
      pendingDismiss.current = null;
      const undo = () => {
        for (const k of pending.keys) localDismissed.current.delete(k);
        setActionFailed(true);
      };
      void dismissPortalNotificationsAction(pending.keys, pending.days, false)
        .then((r) => {
          if (!r.ok) undo();
        })
        .catch(undo);
    }
    void refresh(30_000);
  }, [pathname, refresh]);

  // Escape a klik mimo zatvoria panel
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenAt(null);
        buttonRef.current?.focus();
      }
    };
    const onPointer = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpenAt(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  const total = data ? portalAttentionTotal(data) : initialUnread;
  const items = data ? buildPortalAttentionItems(data, locale) : [];

  // bodka pri „Chat“ v menu sa mení spolu so zvončekom
  useEffect(() => {
    if (data) publishLiveUnread(data.unread);
  }, [data]);

  const dismiss = useCallback(
    (keys: string[], days: number | null) => {
      const gone = new Set(keys);
      for (const k of keys) localDismissed.current.add(k);
      const fail = () => {
        for (const k of keys) localDismissed.current.delete(k);
        setActionFailed(true);
        void refresh(0);
      };
      setActionFailed(false);
      setData((d) => (d ? applyPortalDismissals(d, gone) : d));
      void dismissPortalNotificationsAction(keys, days)
        .then((r) => {
          if (!r.ok) fail();
        })
        .catch(fail);
    },
    [refresh],
  );

  const dismissOnOpen = useCallback(
    (href: string, keys: string[], days: number | null) => {
      // Odkaz na tú istú stránku (napr. /portal/trening?plan=… z /portal/trening) trasu
      // nezmení — odložené skrytie by sa nikdy neuložilo a po obnovení by sa vrátilo.
      if (href.split("?")[0] === pathname) {
        dismiss(keys, days);
        return;
      }
      setActionFailed(false);
      for (const k of keys) localDismissed.current.add(k);
      setData((d) => (d ? applyPortalDismissals(d, new Set(keys)) : d));
      pendingDismiss.current = { keys, days };
    },
    [pathname, dismiss],
  );

  // klient je v AI Koučovi (aj cez menu, nie cez zvonček) → jeho správu práve vidí
  const checkinKey = data?.aiCheckin?.key;
  const checkinSeen = useRef<string | null>(null); // jeden pokus na správu — chyba uloženia nesmie cyklovať
  useEffect(() => {
    if (!checkinKey || pathname !== AI_COACH_HREF || checkinSeen.current === checkinKey) return;
    checkinSeen.current = checkinKey;
    dismiss([checkinKey], null);
  }, [checkinKey, pathname, dismiss]);

  const markRead = useCallback(() => {
    const fail = () => {
      setActionFailed(true);
      void refresh(0);
    };
    setActionFailed(false);
    markReadPending.current = true;
    setData((d) => (d ? { ...d, unread: 0 } : d));
    void markAllPortalMessagesReadAction()
      .then((r) => {
        markReadPending.current = false;
        if (!r.ok) fail();
      })
      .catch(() => {
        markReadPending.current = false;
        fail();
      });
  }, [refresh]);

  return (
    <div className={styles.bell} ref={rootRef}>
      <button
        type="button"
        ref={buttonRef}
        className={`${styles.bellBtn} ${open ? styles.bellBtnOpen : ""}`}
        data-tour="bell"
        aria-expanded={open}
        aria-controls="portal-attention-panel"
        aria-label={total > 0 ? t("ariaCount", { count: total }) : t("aria")}
        onClick={() => {
          if (!open) void refresh(15_000);
          setOpenAt(open ? null : pathname);
        }}
      >
        <BellIcon />
        {total > 0 && <span className={styles.bellBadge}>{total > 9 ? "9+" : total}</span>}
      </button>

      {open && (
        <div id="portal-attention-panel" className={styles.bellPanel} role="region" aria-label={t("aria")}>
          <p className={styles.bellPanelTitle}>{t("clientTitle")}</p>

          {data === null ? (
            <p className={styles.bellEmpty}>{failed ? t("loadFailed") : t("loading")}</p>
          ) : items.length === 0 ? (
            <p className={styles.bellEmpty}>{t("clientEmpty")}</p>
          ) : (
            items.map((item) => (
              <div key={item.id} className={styles.bellItem}>
                <div className={styles.bellItemHead}>
                  {item.href ? (
                    <Link
                      href={item.href}
                      className={`${styles.bellItemMain} ${item.tone === "alert" ? styles.bellToneAlert : styles.bellToneWatch}`}
                      onClick={() => {
                        if (item.dismissOnOpen && item.dismiss) dismissOnOpen(item.href!, item.dismiss.keys, item.dismiss.days);
                        setOpenAt(null);
                      }}
                    >
                      {item.title}
                    </Link>
                  ) : (
                    <span className={`${styles.bellItemMain} ${item.tone === "alert" ? styles.bellToneAlert : styles.bellToneWatch}`}>
                      {item.title}
                    </span>
                  )}
                  {item.markRead && (
                    <button type="button" className={styles.bellAction} onClick={markRead}>
                      {t("markRead")}
                    </button>
                  )}
                  {item.dismiss && (
                    <button
                      type="button"
                      className={styles.bellAction}
                      onClick={() => dismiss(item.dismiss!.keys, item.dismiss!.days)}
                    >
                      {item.dismiss.keys.length > 1 ? t("hideAll") : t("hide")}
                    </button>
                  )}
                </div>
                {item.links.length > 0 && (
                  <ul className={styles.bellLinks}>
                    {item.links.map((l) => (
                      <li key={l.dismissKey ?? l.href + l.label}>
                        <Link
                          href={l.href}
                          onClick={() => {
                            if (l.dismissKey) dismissOnOpen(l.href, [l.dismissKey], item.dismiss?.days ?? null);
                            setOpenAt(null);
                          }}
                        >
                          {l.label}
                        </Link>
                        {l.meta && <span>{l.meta}</span>}
                        {l.dismissKey && (
                          <button
                            type="button"
                            className={styles.bellX}
                            aria-label={t("hideItem", { label: l.label })}
                            onClick={() => dismiss([l.dismissKey!], item.dismiss?.days ?? null)}
                          >
                            ×
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))
          )}
          {actionFailed && (
            <p className={styles.bellError} role="alert">
              {t("saveFailed")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
