"use client";

// Zvonček upozornení trénera (feature/funkcionalita) — jeden pohľad na to, čo
// dnes potrebuje pozornosť (neprečítané správy, meškajúci klienti, týždenný
// digest). Skladanie a definície sú v lib/dashboard/attention.ts a
// lib/dashboard/attentionData.ts (GET /api/dashboard/attention); táto komponenta
// rieši len načítavanie a zobrazenie.
//
// Načítavanie je zámerne MIMO kritickej cesty renderu: layout beží pri každej
// navigácii a meškajúci klienti sú 3 dopyty, preto odznak štartuje z
// `initialUnread` (počet, ktorý layout už má) a plné dáta sa dotiahnu po hydratácii.
// Ďalej: pri fokuse okna, otvorení panela, zmene trasy a raz za pár minút — vždy
// s throttlom, aby navigovanie po dashboarde nespúšťalo dopyt pri každom kliku —
// a okamžite pri novej správe (Supabase Realtime, RLS-scoped, migrácia 0033).

import { CHAT_SEEN_EVENT } from "@/app/components/chatSeenEvent";
import { publishLiveUnread } from "@/app/components/liveUnread";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppLink as Link } from "../components/AppLink";
import { usePathname } from "next/navigation";
import { applyDismissals, attentionTotal, buildAttentionItems, HIGH_FIVE_SENT_EVENT, threadBadges, type AttentionData } from "@/lib/dashboard/attention";
import { dismissNotificationsAction, markAllMessagesReadAction } from "./attention/actions";
import styles from "./dashboard.module.css";

function BellIcon() {
  return (
    <svg className={styles.navIcon} viewBox="0 0 24 24" fill="none" aria-hidden="true">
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

export function NotificationBell({ initialUnread = 0 }: { initialUnread?: number }) {
  const t = useTranslations("bell");
  const locale = useLocale();
  const pathname = usePathname();
  const [data, setData] = useState<AttentionData | null>(null);
  const [failed, setFailed] = useState(false);
  // Chyba zápisu skrytia/"prečítané" — ukáže sa v paneli (nie ticho), zmizne pri ďalšej akcii.
  const [actionFailed, setActionFailed] = useState(false);
  // Panel je "otvorený na tejto trase" — po navigácii sa sám zavrie bez efektu.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === pathname;

  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const lastFetch = useRef(0);
  const inFlight = useRef(false);
  // Skrytie klienta, na ktorého tréner práve klikol — odošle sa až po dokončení
  // navigácie (efekt na `pathname`). Server actions a navigácie Next spracúva v jednom
  // poradí, takže akcia odoslaná pri kliknutí by prechod na klienta brzdila.
  const pendingDismiss = useRef<{ keys: string[]; days: number | null } | null>(null);
  // Optimisticky skryté kľúče / "prečítané", kým to server nepotvrdí. Načítanie je
  // GET fetch (beží súbežne so zápismi, nie za nimi vo fronte server actions), takže
  // odpoveď spred uloženia by skryté upozornenie inak vrátila späť.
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
      const res = await fetch("/api/dashboard/attention", { cache: "no-store" });
      const result = res.ok ? ((await res.json()) as { data: AttentionData | null }).data : null;
      if (result) {
        const view = applyDismissals(result, localDismissed.current);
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

  // úvodné načítanie + fokus okna + pomalý interval + Realtime (nová správa od klienta, nový záujemca)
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
    // tréner poslal high five → úspech zmizne zo zvončeka hneď
    window.addEventListener(HIGH_FIVE_SENT_EVENT, onChatSeen);

    // Správy len OD klientov — vlastné odoslané správy trénera upozornenia nemenia
    // (predtým každá odoslaná správa prepočítala celý zvonček vrátane meškania).
    // Supabase klient sa načíta až tu, nie v bundli každej dashboard stránky.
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
        .channel(`bell-messages-${++channelSeq}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: "sender=eq.client" }, soon)
        // upozornenie AI na bolesť / krízu klienta (RLS: len správy pre tohto trénera)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: "sender=eq.system" }, soon)
        .subscribe();
      // nový záujemca z verejnej stránky (aj zmena stavu na inom zariadení), RLS: len vlastní. Samostatný kanál: kým
      // migrácia 0099 nepridá tabuľku do publikácie, Realtime môže odber odmietnuť — nesmie tým zhodiť aj správy.
      const leads = supabase
        .channel(`bell-leads-${channelSeq}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "trainer_leads" }, soon)
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "trainer_leads" }, soon)
        .subscribe();
      removeChannel = () => {
        void supabase.removeChannel(channel);
        void supabase.removeChannel(leads);
      };
    });

    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(CHAT_SEEN_EVENT, onChatSeen);
      window.removeEventListener(HIGH_FIVE_SENT_EVENT, onChatSeen);
      window.clearInterval(interval);
      window.clearTimeout(debounce);
      removeChannel?.();
    };
  }, [refresh]);

  // zmena trasy = tréner mohol niečo vybaviť (prečítať správy, ...) — s throttlom.
  // Odložené skrytie: kľúče sú v localDismissed, takže ich refresh nevráti späť ani
  // keby dobehol skôr než uloženie.
  useEffect(() => {
    const pending = pendingDismiss.current;
    if (pending) {
      pendingDismiss.current = null;
      const undo = () => {
        for (const k of pending.keys) localDismissed.current.delete(k);
        setActionFailed(true);
      };
      void dismissNotificationsAction(pending.keys, pending.days, false)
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

  const total = data ? attentionTotal(data) : initialUnread;
  const items = data ? buildAttentionItems(data, locale) : [];

  // odznak „Správy“ v menu a „N správ“ v zozname klientov sa menia spolu so zvončekom
  useEffect(() => {
    if (!data) return;
    const badges = threadBadges(data);
    publishLiveUnread(badges.total, badges.byClient);
  }, [data]);

  // Skrytie/označenie je OPTIMISTICKÉ — upozornenie zmizne hneď, server sa dozvie na
  // pozadí. Ak zlyhá, dotiahne sa skutočný stav (upozornenie sa vráti), nič sa
  // nepredstiera. `refresh(0)` ide len ak práve nebeží iný dopyt.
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
      setData((d) => (d ? applyDismissals(d, gone) : d));
      void dismissNotificationsAction(keys, days)
        .then((r) => {
          if (!r.ok) fail();
        })
        .catch(fail);
    },
    [refresh],
  );

  // Klik na klienta: z panelu zmizne hneď (optimisticky), na server sa skrytie pošle
  // až po navigácii (pendingDismiss). Ak je to aktuálna stránka, navigácia nenastane
  // a efekt na pathname by nebežal — vtedy rovno cez dismiss().
  const dismissOnOpen = useCallback(
    (href: string, keys: string[], days: number | null) => {
      // odkaz na tú istú stránku (iný query reťazec) trasu nezmení — skryť hneď
      if (href.split("?")[0] === pathname) {
        dismiss(keys, days);
        return;
      }
      setActionFailed(false);
      for (const k of keys) localDismissed.current.add(k);
      setData((d) => (d ? applyDismissals(d, new Set(keys)) : d));
      pendingDismiss.current = { keys, days };
    },
    [pathname, dismiss],
  );

  const markRead = useCallback(() => {
    const fail = () => {
      setActionFailed(true);
      void refresh(0);
    };
    setActionFailed(false);
    markReadPending.current = true;
    setData((d) => (d ? { ...d, unread: 0 } : d));
    void markAllMessagesReadAction()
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
        aria-controls="attention-panel"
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
        <div id="attention-panel" className={styles.bellPanel} role="region" aria-label={t("aria")}>
          <p className={styles.bellPanelTitle}>{t("trainerTitle")}</p>

          {data === null ? (
            <p className={styles.bellEmpty}>{failed ? t("loadFailed") : t("loading")}</p>
          ) : items.length === 0 ? (
            <p className={styles.bellEmpty}>{t("trainerEmpty")}</p>
          ) : (
            items.map((item) => (
              <div key={item.id} className={styles.bellItem}>
                <div className={styles.bellItemHead}>
                  {item.href ? (
                    <Link
                      href={item.href}
                      className={`${styles.bellItemMain} ${item.tone === "alert" ? styles.bellToneAlert : styles.bellToneWatch}`}
                      onClick={() => setOpenAt(null)}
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
                      title={item.dismiss.days ? t("hideForDaysHint", { days: item.dismiss.days }) : undefined}
                    >
                      {item.dismiss.keys.length > 1 ? t("hideAll") : t("hide")}
                    </button>
                  )}
                </div>
                {item.links.length > 0 && (
                  <ul className={styles.bellLinks}>
                    {item.links.map((l) => (
                      // dismissKey je unikátny (napr. dva termíny toho istého klienta majú rovnaký odkaz aj meno)
                      <li key={l.dismissKey ?? l.href + l.label}>
                        <Link
                          href={l.href}
                          // Otvorením klienta tréner upozornenie "vybavil" — skryje sa rovnako
                          // ako cez ×, t. j. na pár dní a vráti sa, ak klient stále mešká.
                          onClick={() => {
                            // úspech klienta ostane, kým tréner nedá high five (keepOnOpen)
                            if (l.dismissKey && !l.keepOnOpen) dismissOnOpen(l.href, [l.dismissKey], item.dismiss?.days ?? null);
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
                            aria-label={
                              item.dismiss?.days
                                ? t("hideItemForDays", { label: l.label, days: item.dismiss.days })
                                : t("hideItem", { label: l.label })
                            }
                            title={item.dismiss?.days ? t("hideForDays", { days: item.dismiss.days }) : t("hide")}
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
