"use client";

import { useLocale, useTranslations } from "next-intl";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Locale } from "@/lib/i18n/locales";
import { CompletedExercises } from "@/app/components/CompletedExercises";
import { BubbleIcon } from "@/app/components/WorkoutComments";
import wc from "@/app/components/workoutComments.module.css";
import { formatCompletedDate, type CompletedCompare } from "@/lib/workouts/completed";
import { EMPTY_LOG_COMMENTS, groupComments, type LogComments, type WorkoutComment } from "@/lib/workouts/comments";
import { markWorkoutCommentsSeenAction } from "./commentSeenAction";
import type { PortalCommentsPayload } from "@/app/api/portal/comments/route";

/*
 * Komentáre trénera v portáli klienta (migrácia 0092). Načítajú sa raz po hydratácii
 * (GET /api/portal/comments) a zdieľajú ich všetky miesta, kde klient vidí odcvičený tréning
 * (karta Dnes, Tento týždeň, Tréning → deň). Pred migráciou: `available: false` → nič sa nezobrazí.
 */

interface Ctx {
  available: boolean;
  author: string | null;
  byLog: Record<string, LogComments>;
  markSeen: (logId: string) => void;
}

const PortalCommentsContext = createContext<Ctx>({ available: false, author: null, byLog: {}, markSeen: () => {} });

export function PortalCommentsProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [data, setData] = useState<{ available: boolean; author: string | null; comments: WorkoutComment[] }>({
    available: false,
    author: null,
    comments: [],
  });

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/portal/comments", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as PortalCommentsPayload;
      setData({ available: json.available, author: json.author, comments: json.comments });
    } catch {
      /* bez komentárov ostane všetko po starom */
    }
  }, []);

  // pri zmene trasy a po návrate do okna (tréner mohol medzitým komentovať)
  useEffect(() => {
    void load();
  }, [load, pathname]);
  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);

  const seenSent = useRef(new Set<string>());
  const markSeen = useCallback((logId: string) => {
    if (seenSent.current.has(logId)) return;
    seenSent.current.add(logId);
    void markWorkoutCommentsSeenAction(logId).then((r) => {
      if (!r.ok) {
        seenSent.current.delete(logId);
        return;
      }
      seenSent.current.delete(logId); // ďalší (neskôr pridaný) komentár sa môže označiť znova
      const now = new Date().toISOString();
      setData((d) => ({
        ...d,
        comments: d.comments.map((c) => (c.logId === logId && !c.seenAt ? { ...c, seenAt: now } : c)),
      }));
    });
  }, []);

  const value = useMemo<Ctx>(
    () => ({ available: data.available, author: data.author, byLog: groupComments(data.comments), markSeen }),
    [data, markSeen],
  );
  return <PortalCommentsContext.Provider value={value}>{children}</PortalCommentsContext.Provider>;
}

export function useLogComments(logId: string | null | undefined): { comments: LogComments; author: string | null } {
  const ctx = useContext(PortalCommentsContext);
  return { comments: (logId && ctx.byLog[logId]) || EMPTY_LOG_COMMENTS, author: ctx.author };
}

/** Bublina pri zázname, ktorý tréner okomentoval. */
export function CommentMarker({ logId }: { logId: string | null | undefined }) {
  const t = useTranslations("components.workoutComments");
  const { comments } = useLogComments(logId);
  if (!comments.whole && Object.keys(comments.byExercise).length === 0) return null;
  return (
    <span className={wc.marker} role="img" aria-label={t("marker")} title={t("marker")} data-testid="comment-marker">
      <BubbleIcon size={14} />
    </span>
  );
}

/** Karta „Komentár od trénera“ k celému tréningu; zobrazenie označí komentáre ako videné. */
export function ClientWorkoutComment({ logId }: { logId: string | null | undefined }) {
  const t = useTranslations("components.workoutComments");
  const locale = useLocale() as Locale;
  const ctx = useContext(PortalCommentsContext);
  const { comments, author } = useLogComments(logId);
  const { markSeen } = ctx;
  // Komentár k celému tréningu sa označí ako videný len ak je videné aj všetko ostatné z logu:
  // RPC mark_workout_comments_seen označuje celý záznam, no komentáre k cvikom sú skryté, kým
  // sa zoznam cvikov nerozbalí (označí ich ClientExerciseComment). Dovtedy ostáva „nové“.
  const wholeUnseen = !!comments.whole && !comments.whole.seenAt;
  const hiddenUnseen = Object.values(comments.byExercise).some((x) => !x.seenAt);
  useEffect(() => {
    if (logId && wholeUnseen && !hiddenUnseen) markSeen(logId);
  }, [logId, wholeUnseen, hiddenUnseen, markSeen]);

  if (!ctx.available || !comments.whole) return null;
  const c = comments.whole;
  return (
    <section className={`${wc.block}`} aria-label={t("fromTrainer")} data-testid="client-workout-comment">
      <h3 className={wc.title}>
        <span className={wc.titleIcon}>
          <BubbleIcon />
        </span>
        {author ? t("fromNamed", { name: author }) : t("fromTrainer")}
      </h3>
      <p className={wc.body}>{c.body}</p>
      <p className={wc.meta}>
        {formatCompletedDate(c.createdAt, locale)}
        {c.updatedAt !== c.createdAt && <> · {t("edited")}</>}
      </p>
    </section>
  );
}

function ClientExerciseComment({ logId, exerciseKey }: { logId: string; exerciseKey: string }) {
  const t = useTranslations("components.workoutComments");
  const { comments } = useLogComments(logId);
  const c = comments.byExercise[exerciseKey];
  const { markSeen } = useContext(PortalCommentsContext);
  const unseen = !!c && !c.seenAt;
  useEffect(() => {
    if (unseen) markSeen(logId);
  }, [unseen, logId, markSeen]);
  if (!c) return null;
  return (
    <div className={wc.exSlot} data-testid="client-exercise-comment">
      <div className={wc.exComment}>
        <span className={wc.exCommentLabel}>
          <BubbleIcon size={12} /> {t("exerciseLabel")}
        </span>
        <p className={wc.body}>{c.body}</p>
      </div>
    </div>
  );
}

/** Odcvičené cviky klienta + komentáre trénera (celý tréning nad cvikmi, cvik pod cvikom). */
export function CompletedWithComments({
  logId,
  compare,
  flat,
  showWhole = true,
}: {
  logId: string | null | undefined;
  compare: CompletedCompare;
  flat?: boolean;
  /** karta k celému tréningu (false = zobrazená inde, napr. pri zbalených cvikoch) */
  showWhole?: boolean;
}) {
  return (
    <>
      {showWhole && <ClientWorkoutComment logId={logId} />}
      <CompletedExercises
        exercises={compare.exercises}
        hasPlan={compare.hasPlan}
        flat={flat}
        renderExtra={logId ? (ex) => <ClientExerciseComment logId={logId} exerciseKey={ex.key} /> : undefined}
      />
    </>
  );
}
