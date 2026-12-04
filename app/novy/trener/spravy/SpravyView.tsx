"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { bulkSendTrainerMessageAction, markTrainerChatSeenAction, sendTrainerMessageAction, type ActionState, type BulkMessageState } from "@/app/dashboard/klienti/actions";
import { Avatar, Button, Card, Checkbox, EmptyState, ErrorText, Icon } from "../../ui";
import { useTT, useTrainerLocale } from "../_i18n";
import s from "./spravy.module.css";

export type Thread = { id: string; name: string; preview: string | null; at: string | null; unread: number };
export type Msg = { id: string; sender: "trainer" | "client" | "system"; body: string; createdAt: string };

const initialSend: ActionState = { error: null };
const initialBulk: BulkMessageState = { error: null, sentCount: null };

function Composer({ clientId, live }: { clientId: string; live: boolean }) {
  const t = useTT();
  const router = useRouter();
  const [state, action, pending] = useActionState(sendTrainerMessageAction, initialSend);
  const ref = useRef<HTMLFormElement>(null);
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !pending && !state.error) {
      ref.current?.reset();
      if (live) router.refresh();
    }
    was.current = pending;
  }, [pending, state.error, router, live]);
  return (
    <form ref={ref} action={action} className={s.composer}>
      <input type="hidden" name="client_id" value={clientId} />
      <textarea
        name="body"
        rows={1}
        required
        maxLength={4000}
        placeholder={t("spravy.placeholder")}
        aria-label={t("spravy.placeholder")}
        disabled={pending}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
          }
        }}
      />
      <Button type="submit" size="sm" busy={pending}>
        {t("spravy.send")}
      </Button>
      {state.error && <ErrorText>{state.error}</ErrorText>}
    </form>
  );
}

function Bulk({ clients }: { clients: { id: string; name: string }[] }) {
  const t = useTT();
  const [state, action, pending] = useActionState(bulkSendTrainerMessageAction, initialBulk);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const ref = useRef<HTMLFormElement>(null);
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !pending && !state.error && state.sentCount != null) {
      ref.current?.reset();
      setSel(new Set());
    }
    was.current = pending;
  }, [pending, state.error, state.sentCount]);
  const all = clients.length > 0 && sel.size === clients.length;
  if (clients.length === 0) return <p className={s.sub}>{t("spravy.bulk.noClients")}</p>;
  return (
    <form ref={ref} action={action} className={s.bulk}>
      <fieldset>
        <legend className={s.sub}>{t("spravy.bulk.recipients")}</legend>
        <Checkbox checked={all} onChange={() => setSel(all ? new Set() : new Set(clients.map((c) => c.id)))}>
          <b>{t("spravy.bulk.selectAll", { count: clients.length })}</b>
        </Checkbox>
        <div className={s.bulkList}>
          {clients.map((c) => (
            <Checkbox
              key={c.id}
              name="client_id"
              value={c.id}
              checked={sel.has(c.id)}
              onChange={() =>
                setSel((p) => {
                  const n = new Set(p);
                  if (n.has(c.id)) n.delete(c.id);
                  else n.add(c.id);
                  return n;
                })
              }
            >
              {c.name}
            </Checkbox>
          ))}
        </div>
      </fieldset>
      <textarea name="body" className={s.bulkText} rows={4} required maxLength={4000} placeholder={t("spravy.bulk.placeholder")} aria-label={t("spravy.bulk.placeholder")} disabled={pending} />
      <div className={s.bulkFoot}>
        <Button type="submit" size="sm" busy={pending} disabled={sel.size === 0}>
          {pending ? t("spravy.bulk.sending") : sel.size > 0 ? t("spravy.bulk.sendTo", { count: sel.size }) : t("spravy.bulk.send")}
        </Button>
        {state.sentCount != null && !state.error && <span className={s.sub}>{t("spravy.bulk.sentTo", { count: state.sentCount })}</span>}
        {state.error && <ErrorText>{state.error}</ErrorText>}
      </div>
    </form>
  );
}

export function SpravyView({ threads, selectedId, selectedName, messages, preview }: { threads: Thread[]; selectedId: string | null; selectedName: string | null; messages: Msg[]; preview: boolean }) {
  const t = useTT();
  const intl = useTrainerLocale();
  const router = useRouter();
  const [bulk, setBulk] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const q = preview ? "&preview=1" : "";
  const unreadHere = threads.find((x) => x.id === selectedId)?.unread ?? 0;

  // označiť vlákno ako prečítané (rovnaká akcia ako v pôvodnej schránke) a obnoviť počty v obale
  useEffect(() => {
    if (!selectedId || preview || unreadHere === 0) return;
    void markTrainerChatSeenAction(selectedId).then(() => router.refresh());
  }, [selectedId, unreadHere, preview, router]);

  // nové správy: ľahká kontrola ID poslednej správy (GET /api/chat/marker); celá stránka sa obnoví
  // len keď sa marker zmení. Kým je karta skrytá, nič sa nesťahuje; po návrate sa skontroluje hneď.
  const lastMarker = useRef<string | null>(messages.length > 0 ? messages[messages.length - 1].id : null);
  useEffect(() => {
    lastMarker.current = messages.length > 0 ? messages[messages.length - 1].id : null;
  }, [messages, selectedId]);
  useEffect(() => {
    if (!selectedId || preview) return;
    const url = `/api/chat/marker?client=${encodeURIComponent(selectedId)}`;
    let stop = false;
    async function check() {
      if (stop || document.visibilityState !== "visible") return;
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) return;
        const { marker } = (await res.json()) as { marker: string | null };
        if (!stop && marker !== lastMarker.current) {
          lastMarker.current = marker;
          router.refresh();
        }
      } catch {
        /* ďalší tik to skúsi znova */
      }
    }
    const id = setInterval(check, 10_000);
    const onVis = () => void check();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stop = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [selectedId, preview, router]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, selectedId]);

  const stamp = (iso: string) => {
    const d = new Date(iso);
    return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString(intl, { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString(intl, { day: "numeric", month: "numeric" });
  };

  return (
    <>
      <div className={`${s.toggle} ${selectedId && !bulk ? s.hideMobile : ""}`}>
        <Button size="sm" variant="ghost" onClick={() => setBulk((b) => !b)}>
          {bulk ? t("spravy.backToInbox") : t("spravy.bulk")}
        </Button>
      </div>
      {bulk ? (
        <Card>
          <h2 className={s.h2}>{t("spravy.bulk")}</h2>
          <Bulk clients={threads.map((x) => ({ id: x.id, name: x.name }))} />
        </Card>
      ) : (
        <div className={s.grid} data-has-selection={selectedId ? "true" : "false"}>
          <Card pad={0} className={s.list}>
            <nav aria-label={t("spravy.list")}>
              {threads.map((th) => (
                <Link key={th.id} href={`/novy/trener/spravy?client=${th.id}${q}`} className={`${s.thread} ${th.id === selectedId ? s.threadOn : ""}`} aria-current={th.id === selectedId ? "true" : undefined}>
                  <Avatar name={th.name} size={40} />
                  <span className={s.threadMain}>
                    <span className={s.threadName}>{th.name}</span>
                    <span className={s.threadPrev}>{th.preview ?? t("spravy.noMessage")}</span>
                  </span>
                  <span className={s.threadMeta}>
                    {th.at && <span className={`${s.sub} ${s.num}`}>{stamp(th.at)}</span>}
                    {th.unread > 0 && (
                      <span className={s.pill} aria-label={t("spravy.unread", { count: th.unread })}>
                        {th.unread}
                      </span>
                    )}
                  </span>
                </Link>
              ))}
            </nav>
          </Card>

          <Card pad={0} className={s.pane}>
            {selectedId && selectedName ? (
              <>
                <div className={s.paneHead}>
                  <Link href={`/novy/trener/spravy${preview ? "?preview=1" : ""}`} className={s.back} aria-label={t("spravy.back")}>
                    <Icon name="x" size={18} />
                  </Link>
                  <Avatar name={selectedName} size={32} />
                  <b>{selectedName}</b>
                </div>
                <div className={s.msgs}>
                  {messages.length === 0 && <p className={s.sub}>{t("spravy.threadEmpty", { name: selectedName })}</p>}
                  {messages.map((m) => (
                    <div key={m.id} className={`${s.msg} ${m.sender === "trainer" ? s.mine : m.sender === "system" ? s.sys : ""}`}>
                      <p>{m.body}</p>
                      <span className={s.num}>{stamp(m.createdAt)}</span>
                    </div>
                  ))}
                  <div ref={endRef} />
                </div>
                <Composer key={selectedId} clientId={selectedId} live={!preview} />
              </>
            ) : (
              <EmptyState icon="message" title={t("spravy.pickTitle")} text={t("spravy.pickText")} />
            )}
          </Card>
        </div>
      )}
    </>
  );
}
