"use client";

// Akcie pri záujemcovi: stav, poznámky, pozvánka, zmazanie. Zobrazenie a pohodlie — všetko znova
// overuje server (../actions.ts: session, rola, prechody stavov, limity pozvánok, RLS).

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { charLength } from "@/lib/branding/validation";
import { LEAD_LIMITS_TEXT, LEAD_STATUSES, canSetStatus, type LeadStatus } from "@/lib/publicPage/leads";
import { AppLink as Link } from "@/app/components/AppLink";
import { addLeadAsClientAction, deleteLeadAction, inviteLeadAction, saveLeadNotesAction, setLeadStatusAction } from "../actions";
import styles from "@/app/dashboard/dashboard.module.css";
import b from "@/app/dashboard/nastavenia/branding.module.css";
import l from "../leads.module.css";
import pa from "@/app/components/planActions.module.css";

export function LeadActions({
  id,
  status,
  notes,
  invitedAt,
  replyHref,
  mailReady,
  clientId,
  convertedAt,
  canAddClient,
  personalInvite,
}: {
  id: string;
  status: LeadStatus;
  notes: string;
  invitedAt: string | null;
  replyHref: string;
  mailReady: boolean;
  /** klient spárovaný/vytvorený z tohto záujemcu (0104) */
  clientId: string | null;
  convertedAt: string | null;
  canAddClient: boolean;
  /** pozvánka ide s osobným odkazom (po migrácii 0104); inak po starom */
  personalInvite: boolean;
}) {
  const t = useTranslations("publicPage.leads");
  // každá akcia má vlastný stav behu — zmena stavu nesmie zablokovať/premenovať tlačidlo pozvánky (a naopak)
  const [statusPending, startStatus] = useTransition();
  const [invitePending, startInvite] = useTransition();
  const [clientPending, startClient] = useTransition();
  const [newClientId, setNewClientId] = useState<string | null>(null);
  const [notesPending, startNotes] = useTransition();
  const [deletePending, startDelete] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [text, setText] = useState(notes);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // vybraný stav, kým akcia beží (po nej platí stav zo servera — pri chybe teda pôvodný)
  const [picked, setPicked] = useState<LeadStatus | null>(null);
  const isClient = status === "client";
  const linkedClient = clientId ?? newClientId;

  // správa (chyba / potvrdenie) patrí poslednej spustenej akcii
  function run(startTransition: (cb: () => Promise<void>) => void, fn: () => Promise<{ error: string | null }>, ok?: string) {
    setError(null);
    setInfo(null);
    startTransition(async () => {
      const res = await fn();
      setPicked(null);
      if (res?.error) setError(res.error);
      else if (ok) setInfo(ok);
    });
  }

  return (
    <div className={l.side}>
      <section className={styles.card} aria-label={t("setStatus")}>
        <h3>{t("setStatus")}</h3>
        <select
          className={`${styles.addClientInput} ${l.statusSelect}`}
          aria-label={t("setStatus")}
          value={picked ?? status}
          disabled={statusPending || isClient}
          onChange={(e) => {
            const next = e.target.value as LeadStatus;
            setPicked(next);
            run(startStatus, () => setLeadStatusAction(id, next));
          }}
          data-testid="lead-status"
        >
          {LEAD_STATUSES.map((s) => (
            // „Pozvaný“ sa nastavuje len odoslaním pozvánky, „Klient“ len spárovaním záujemcu
            <option key={s} value={s} disabled={s !== status && !canSetStatus(status, s)}>
              {t(`status.${s}`)}
            </option>
          ))}
        </select>
        {invitedAt && <p className={l.hint}>{t("invitedAt", { date: invitedAt })}</p>}

        {convertedAt && <p className={l.hint}>{t("convertedAt", { date: convertedAt })}</p>}

        {isClient ? (
          <>
            <p className={l.hint} data-testid="lead-is-client">
              {t("isClient")}
            </p>
            <div className={l.actionRow}>
              {linkedClient && (
                <Link href={`/dashboard/klienti/${linkedClient}`} className={`${pa.action} ${pa.primary} ${pa.inline}`} data-testid="lead-open-client">
                  {t("openClient")}
                </Link>
              )}
              <a href={replyHref} className={`${pa.action} ${pa.small} ${pa.inline}`}>
                {t("reply")}
              </a>
            </div>
            <p className={l.hint}>{t("inviteDoneClient")}</p>
          </>
        ) : (
          <>
            <div className={l.actionRow}>
              <button type="button" className={`${pa.action} ${pa.primary}`} disabled={invitePending || !mailReady} onClick={() => run(startInvite, () => inviteLeadAction(id), t("invited"))} data-testid="lead-invite">
                {invitePending ? t("inviting") : t("invite")}
              </button>
              <a href={replyHref} className={`${pa.action} ${pa.small} ${pa.inline}`}>
                {t("reply")}
              </a>
            </div>
            <p className={l.hint}>{mailReady ? t(personalInvite ? "inviteLinkHint" : "inviteHint") : t("errors.mailNotConfigured")}</p>
            {linkedClient ? (
              <div className={l.actionRow}>
                <Link href={`/dashboard/klienti/${linkedClient}`} className={`${pa.action} ${pa.small} ${pa.inline}`} data-testid="lead-open-client">
                  {t("openClient")}
                </Link>
              </div>
            ) : (
              canAddClient && (
                <>
                  <div className={l.actionRow}>
                    <button
                      type="button"
                      className={`${pa.action} ${pa.small} ${pa.inline}`}
                      disabled={clientPending}
                      onClick={() =>
                        run(
                          startClient,
                          async () => {
                            const res = await addLeadAsClientAction(id);
                            if (!res.error && res.clientId) setNewClientId(res.clientId);
                            return res;
                          },
                          t("clientAdded"),
                        )
                      }
                      data-testid="lead-add-client"
                    >
                      {clientPending ? t("addingClient") : t("addClient")}
                    </button>
                  </div>
                  <p className={l.hint}>{t("addClientHint")}</p>
                </>
              )
            )}
          </>
        )}
      </section>

      <section className={styles.card} aria-label={t("notes")}>
        <h3>{t("notes")}</h3>
        <div className={b.field}>
          <textarea className={`${b.textarea} ${l.notes}`} rows={1} value={text} maxLength={LEAD_LIMITS_TEXT.notesMax} onChange={(e) => setText(e.target.value)} aria-label={t("notes")} data-testid="lead-notes" />
          <span className={b.count}>
            {charLength(text)} / {LEAD_LIMITS_TEXT.notesMax}
          </span>
          <p className={b.hint}>{t("notesHint", { max: LEAD_LIMITS_TEXT.notesMax })}</p>
        </div>
        <button type="button" className={`${pa.action} ${pa.small} ${pa.inline}`} disabled={notesPending || text === notes} onClick={() => run(startNotes, () => saveLeadNotesAction(id, text), t("notesSaved"))}>
          {t("saveNotes")}
        </button>
      </section>

      {(error || info) && (
        <p className={error ? b.err : b.ok} role={error ? "alert" : "status"}>
          {error ?? info}
        </p>
      )}

      <section className={styles.card} aria-label={t("delete")}>
        <h3>{t("delete")}</h3>
        <p className={l.hint}>{t("deleteHint")}</p>
        {confirmDelete ? (
          <div className={l.actionRow}>
            <span className={l.confirmText}>{t("deleteConfirm")}</span>
            <button type="button" className={`${pa.action} ${pa.small} ${pa.inline} ${pa.danger}`} disabled={deletePending} onClick={() => run(startDelete, () => deleteLeadAction(id))} data-testid="lead-delete-yes">
              {deletePending ? t("deleting") : t("deleteYes")}
            </button>
            <button type="button" className={`${pa.action} ${pa.small} ${pa.inline}`} disabled={deletePending} onClick={() => setConfirmDelete(false)}>
              {t("deleteNo")}
            </button>
          </div>
        ) : (
          <button type="button" className={`${pa.action} ${pa.small} ${pa.inline} ${pa.danger} ${l.deleteBtn}`} onClick={() => setConfirmDelete(true)} data-testid="lead-delete">
            {t("delete")}
          </button>
        )}
      </section>
    </div>
  );
}
