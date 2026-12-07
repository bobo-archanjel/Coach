import { localizeSystemMessage } from "@/lib/i18n/systemMessages";
import { getLocale, getTranslations } from "next-intl/server";
import type { Locale } from "@/lib/i18n/locales";
import { zonedDate, zonedDayKey, zonedTime } from "@/lib/i18n/zonedTime";
import { getSafetyAlerts } from "@/lib/dashboard/safetyAlerts";
import { AppLink as Link } from "../../components/AppLink";
import { createClient, getUser } from "@/lib/supabase/server";
import { ChatThread } from "@/app/components/ChatThread";
import { sendTrainerMessageAction, markTrainerChatSeenAction } from "../klienti/actions";
import { SpravyView } from "./SpravyView";
import { ThreadBack, ThreadSwipeBack } from "./ThreadSwipeBack";
import styles from "@/app/dashboard/dashboard.module.css";

/* /dashboard/spravy — centrálna schránka správ (Track "Klient" bod 2, follow-up
   z ROADMAP.md). Predtým sa dalo písať len z detailu konkrétneho klienta
   (/dashboard/klienti/[id], karta "Správy") — táto stránka je zoznam VŠETKÝCH
   vlákien naraz, zoradený podľa poslednej aktivity, s náhľadom poslednej správy
   a odznakom neprečítaných. Výber vlákna cez ?client=<id> (server-driven, žiadny
   nový client-side state) — vpravo sa otvorí presne ten istý zdieľaný
   ChatThread, aké klient detailu vidí, žiadna nová logika na písanie/čítanie. */

type MessageRow = {
  id: string;
  client_id: string;
  sender: "trainer" | "client" | "system";
  body: string;
  created_at: string;
};

function previewOf(m: MessageRow, you: string, locale: Locale): string {
  const prefix = m.sender === "trainer" ? you : "";
  const body = m.sender === "system" ? localizeSystemMessage(m.body, locale) : m.body;
  const text = body.replace(/\s+/g, " ").trim();
  const truncated = text.length > 64 ? `${text.slice(0, 64)}…` : text;
  return `${prefix}${truncated}`;
}

function timeLabel(iso: string, locale: Locale): string {
  const d = new Date(iso);
  const now = new Date();
  if (zonedDayKey(d) === zonedDayKey(now)) return zonedTime(d, locale);
  return zonedDate(d, locale, { day: "numeric", month: "numeric" });
}

export default async function SpravyPage({
  searchParams,
}: {
  searchParams: Promise<{ client?: string }>;
}) {
  const [t, locale] = await Promise.all([getTranslations("inbox"), getLocale()]);
  const { client: selectedClientId } = await searchParams;
  const {
    data: { user },
  } = await getUser();
  if (!user) {
    return (
      <div className={styles.emptyState}>
        <h2>{t("sessionExpired")}</h2>
        <p>{t("signInAgain")}</p>
      </div>
    );
  }
  const supabase = await createClient();

  // Všetko jedným kolom (predtým dve dávky za sebou). Vlákno vybraného klienta závisí
  // len od `?client=`; neprečítané RLS (messages_select) scopuje na klientov tohto
  // trénera, netreba čakať na ich ID. Náhľad = posledná správa každého klienta
  // embedom s limitom na rodiča — predtým 1000 celých správ a výber v JS, klient
  // mimo 1000 najnovších správ portfólia ukázal "Zatiaľ žiadna správa".
  const [{ data: clients }, { data: msgRows }, { data: unreadRows }, safetyAlerts] = await Promise.all([
    supabase
      .from("clients")
      .select("id, full_name, ended_at, deletion_requested_at, messages(id, client_id, sender, body, created_at)")
      .eq("trainer_id", user.id)
      .order("full_name", { ascending: true })
      .order("created_at", { referencedTable: "messages", ascending: false })
      .limit(1, { referencedTable: "messages" }),
    selectedClientId
      ? supabase
          .from("messages")
          .select("id, sender, body, created_at")
          .eq("client_id", selectedClientId)
          // POSLEDNÝCH 300 (zostupne + otočiť nižšie) — vzostupne s limitom by vrátilo
          // prvých 300 a pri dlhšej spolupráci by sa nové správy prestali zobrazovať.
          .order("created_at", { ascending: false })
          .limit(300)
      : Promise.resolve({ data: null }),
    supabase.from("messages").select("client_id").eq("sender", "client").is("read_at", null),
    getSafetyAlerts(supabase, user.id),
  ]);

  const nameById = new Map((clients ?? []).map((c) => [c.id, c.full_name]));

  const lastByClient = new Map<string, MessageRow>();
  const unreadByClient = new Map<string, number>();
  for (const c of clients ?? []) {
    const last = (c.messages as MessageRow[] | null)?.[0];
    if (last) lastByClient.set(c.id, last);
  }
  for (const r of unreadRows ?? []) unreadByClient.set(r.client_id, (unreadByClient.get(r.client_id) ?? 0) + 1);
  // upozornenie AI na bolesť / krízu klienta sa ráta ako neprečítaná správa
  for (const a of safetyAlerts) unreadByClient.set(a.clientId, (unreadByClient.get(a.clientId) ?? 0) + 1);

  const threads = (clients ?? [])
    .map((c) => ({
      id: c.id,
      name: c.full_name,
      last: lastByClient.get(c.id) ?? null,
      unread: unreadByClient.get(c.id) ?? 0,
    }))
    .sort((a, b) => {
      const at = a.last ? new Date(a.last.created_at).getTime() : 0;
      const bt = b.last ? new Date(b.last.created_at).getTime() : 0;
      return bt - at;
    });

  let selectedMessages: { id: string; sender: "trainer" | "client" | "system"; body: string; createdAt: string }[] = [];
  if (selectedClientId) {
    selectedMessages = [...(msgRows ?? [])].reverse().map((m) => ({
      id: m.id as string,
      sender: m.sender as "trainer" | "client" | "system",
      body: m.body as string,
      createdAt: m.created_at as string,
    }));
  }
  const selectedEnded = (clients ?? []).some((c) => c.id === selectedClientId && c.ended_at && !c.deletion_requested_at);
  const selectedName = selectedClientId ? nameById.get(selectedClientId) : undefined;

  return (
    <div className={styles.spravyPage}>
      {/* Otvorený chat na mobile = len chat: hlavička aj "Hromadná správa" sa skryjú
          (zoznam konverzácií už skrýva .inboxGrid[data-has-selection]). */}
      <div className={`${styles.pageHead} ${styles.hideOnThreadMobile}`}>
        <h1>{t("title")}</h1>
        <p>{t("subtitle")}</p>
      </div>

      {threads.length === 0 ? (
        <div className={styles.emptyState}>
          <h2>{t("emptyTitle")}</h2>
          <p>{t("emptyText")}</p>
        </div>
      ) : (
        <SpravyView
          // hromadná správa len aktívnym klientom (bez ukončenej spolupráce a žiadosti o zmazanie)
          clients={(clients ?? []).filter((c) => !c.ended_at && !c.deletion_requested_at).map((c) => ({ id: c.id, full_name: c.full_name }))}
          inboxContent={
            <div className={styles.inboxGrid} data-has-selection={selectedClientId ? "true" : "false"}>
              <div className={`${styles.card} ${styles.cardFlatMobile} ${styles.inboxList}`} data-tour="inbox-list">
                <div className={styles.roster}>
                  {threads.map((th) => {
                    const active = th.id === selectedClientId;
                    return (
                      <Link
                        key={th.id}
                        href={`/dashboard/spravy?client=${th.id}`}
                        className={`${styles.clientCard} ${styles.inboxRow} ${active ? styles.inboxRowActive : ""}`}
                      >
                        <div>
                          <div className={styles.clientName}>{th.name}</div>
                          <div className={styles.clientGoal}>{th.last ? previewOf(th.last, t("you"), locale) : t("noMessageYet")}</div>
                        </div>
                        <div className={styles.clientMeta}>
                          {th.unread > 0 && (
                            <span className={styles.unreadPill} title={t("unread", { count: th.unread })}>
                              {th.unread}
                            </span>
                          )}
                          {th.last && <span className={styles.clientSince}>{timeLabel(th.last.created_at, locale)}</span>}
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>

              {/* Späť na zoznam (mobil): šípka pri mene, potiahnutie zľava doprava alebo
                  ťuknutie na Správy v spodnej lište. */}
              <ThreadSwipeBack className={`${styles.card} ${styles.cardFlatMobile} ${styles.inboxThread}`}>
                {selectedClientId && selectedName ? (
                  <>
                    <div className={styles.inboxThreadHead}>
                      <span className={styles.inboxThreadBack}>
                        <ThreadBack />
                      </span>
                      <h3>{selectedName}</h3>
                    </div>
                    {selectedEnded && (
                      <p className={styles.threadEnded} role="status">
                        {t("cooperationEnded")}
                      </p>
                    )}
                    <ChatThread
                      // key: nové vlákno = nový mount → posun na pole na písanie (revealComposer)
                      // aj prázdny rozpísaný text, nie ten z predchádzajúceho klienta
                      key={selectedClientId}
                      revealComposer
                      fill
                      messages={selectedMessages}
                      mySide="trainer"
                      sendAction={sendTrainerMessageAction}
                      extraFields={{ client_id: selectedClientId }}
                      onSeen={markTrainerChatSeenAction.bind(null, selectedClientId)}
                      markerUrl={`/api/chat/marker?client=${encodeURIComponent(selectedClientId)}`}
                      realtimeTable="messages"
                      realtimeFilter={`client_id=eq.${selectedClientId}`}
                      emptyTitle={t("threadEmptyTitle")}
                      // Bez skloňovania mena — prípona tvorila "Evaa", "Martinaovi".
                      emptyText={t("threadEmptyText", { name: selectedName })}
                      placeholder={t("placeholder")}
                      embedded
                    />
                  </>
                ) : (
                  <div className={styles.emptyState} style={{ border: "none", padding: "clamp(24px, 6vw, 48px)" }}>
                    <h2>{t("pickTitle")}</h2>
                    <p>{t("pickText")}</p>
                  </div>
                )}
              </ThreadSwipeBack>
            </div>
          }
        />
      )}
    </div>
  );
}
