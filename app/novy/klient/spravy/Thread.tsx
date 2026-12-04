"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { localizeSystemMessage } from "@/lib/i18n/systemMessages";
import type { ChatApplySwap, ChatMessage, ChatSendAction } from "@/app/components/ChatThread";
import { Badge, Button, EmptyState, Icon, useToast } from "../../ui";
import { useIntlLocale, useK } from "../i18n";
import s from "./spravy.module.css";

const TZ = "Europe/Bratislava";

/** Vlákno správ (tréner aj AI kouč): optimistické odoslanie, poll cez marker, označenie prečítaných. */
export function Thread({
  messages,
  sendAction,
  onSeen,
  markerUrl,
  pollMs = 12_000,
  emptyTitle,
  emptyText,
  placeholder,
  applySwap,
  preview,
}: {
  messages: ChatMessage[];
  sendAction: ChatSendAction;
  onSeen?: () => void | Promise<void>;
  markerUrl?: string;
  pollMs?: number;
  emptyTitle: string;
  emptyText: string;
  placeholder: string;
  applySwap?: ChatApplySwap;
  preview: boolean;
}) {
  const t = useK();
  const locale = useIntlLocale();
  const router = useRouter();
  const toast = useToast();
  const [text, setText] = useState("");
  const [pendingBody, setPendingBody] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  const listRef = useRef<HTMLDivElement>(null);
  const lastMarker = useRef<string | null>(messages[messages.length - 1]?.id ?? null);
  const seenRef = useRef(onSeen);
  useEffect(() => {
    seenRef.current = onSeen;
  });

  useEffect(() => {
    lastMarker.current = messages[messages.length - 1]?.id ?? null;
  }, [messages]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, pendingBody]);

  const markSeen = useCallback(() => {
    if (preview) return;
    void Promise.resolve(seenRef.current?.()).catch(() => {});
  }, [preview]);

  useEffect(() => {
    if (!onSeen) return;
    markSeen();
    const onVis = () => document.visibilityState === "visible" && markSeen();
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!pollMs || !markerUrl || preview) return;
    const id = window.setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch(markerUrl, { cache: "no-store" });
        if (!res.ok) return;
        const { marker } = (await res.json()) as { marker: string | null };
        if (marker !== lastMarker.current) {
          lastMarker.current = marker;
          router.refresh();
        }
      } catch {
        /* ďalší tik to skúsi znova */
      }
    }, pollMs);
    return () => window.clearInterval(id);
  }, [pollMs, markerUrl, router, preview]);

  function send() {
    const body = text.trim();
    if (!body || pendingBody != null) return;
    if (preview) return toast(t("common.previewNoSave"));
    setText("");
    setPendingBody(body);
    setError(null);
    const fd = new FormData();
    fd.set("body", body);
    start(async () => {
      let res: { error: string | null };
      try {
        res = await sendAction({ error: null }, fd);
      } catch {
        res = { error: t("chat.sendFailed") };
      }
      setPendingBody(null);
      if (res.error) {
        setError(res.error);
        setText((cur) => cur || body);
      } else router.refresh();
    });
  }

  const dayKey = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ });
  const today = dayKey(new Date().toISOString());
  const dayLabel = (iso: string) => (dayKey(iso) === today ? t("diary.today") : new Date(iso).toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "numeric", timeZone: TZ }));
  const time = (iso: string) => new Date(iso).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", timeZone: TZ });

  const rows: React.ReactNode[] = [];
  let prevDay = "";
  for (const m of messages) {
    const dk = dayKey(m.createdAt);
    if (dk !== prevDay) {
      prevDay = dk;
      rows.push(
        <span key={`d-${m.id}`} className={s.day}>
          {dayLabel(m.createdAt)}
        </span>,
      );
    }
    if (m.sender === "system") {
      rows.push(
        <p key={m.id} className={s.system}>
          {localizeSystemMessage(m.body, locale === "cs-CZ" ? "cs" : "sk")}
        </p>,
      );
      continue;
    }
    const mine = m.sender === "client";
    rows.push(
      <div key={m.id} className={`${s.bubble} ${mine ? s.mine : s.theirs}`}>
        {m.body}
        {m.exerciseRefs && m.exerciseRefs.length > 0 && (
          <div className={s.refs}>
            {m.exerciseRefs.map((r) => (
              <Badge key={r.id}>{r.name}</Badge>
            ))}
          </div>
        )}
        {applySwap && m.swaps?.map((sw, i) => (
          <div key={`${sw.dayId}-${sw.oldId}`} className={s.swap}>
            <SwapButton messageId={m.id} index={i} label={t("chat.swap", { from: sw.oldName, to: sw.newName, day: sw.dayName })} applied={sw.applied} apply={applySwap} preview={preview} />
          </div>
        ))}
      </div>,
      <span key={`t-${m.id}`} className={`${s.meta} ${mine ? s.metaMine : ""}`}>
        {time(m.createdAt)}
      </span>,
    );
  }
  if (pendingBody != null) {
    rows.push(
      <div key="pending" className={`${s.bubble} ${s.mine} ${s.pending}`}>
        {pendingBody}
      </div>,
    );
  }

  return (
    <div className={s.thread}>
      <div ref={listRef} className={s.list} aria-live="polite">
        {messages.length === 0 && pendingBody == null ? <EmptyState icon="message" title={emptyTitle} text={emptyText} /> : rows}
      </div>
      {error && (
        <p role="alert" style={{ color: "var(--error)", fontSize: 14, padding: "4px 2px" }}>
          {error}
        </p>
      )}
      <form
        className={s.composer}
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <textarea
          value={text}
          rows={1}
          maxLength={2000}
          placeholder={placeholder}
          aria-label={placeholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
        />
        <Button type="submit" iconOnly aria-label={t("chat.send")} disabled={!text.trim() || pendingBody != null}>
          <Icon name="chevronRight" />
        </Button>
      </form>
    </div>
  );
}

function SwapButton({ messageId, index, label, applied, apply, preview }: { messageId: string; index: number; label: string; applied?: boolean; apply: ChatApplySwap; preview: boolean }) {
  const t = useK();
  const router = useRouter();
  const [done, setDone] = useState(Boolean(applied));
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (done) return <Badge tone="moss">{t("chat.swapped")}</Badge>;
  return (
    <div>
      <Button
        size="sm"
        variant="secondary"
        busy={pending}
        onClick={() => {
          if (preview) return setDone(true);
          start(async () => {
            const res = await apply(messageId, index);
            if (res.error) setErr(res.error);
            else {
              setDone(true);
              router.refresh();
            }
          });
        }}
      >
        {label}
      </Button>
      {err && <p style={{ color: "var(--error)", fontSize: 13, marginTop: 4 }}>{err}</p>}
    </div>
  );
}
