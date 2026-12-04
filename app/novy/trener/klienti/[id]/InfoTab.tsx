"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  cancelClientDeletionAction,
  endClientCooperationAction,
  removeClientFromPortfolioAction,
  requestClientDeletionAction,
  resumeClientCooperationAction,
} from "@/app/dashboard/klienti/actions";
import { Button, Card, Dialog, ErrorText } from "../../../ui";
import { useTT, useTrainerLocale } from "../../_i18n";
import type { ClientDetail } from "../../_data/klient";
import s from "./detail.module.css";

const GRACE_DAYS = 30;
const daysLeft = (at: string) => Math.max(0, Math.ceil((new Date(at).getTime() + GRACE_DAYS * 86_400_000 - Date.now()) / 86_400_000));

type Confirm = "end" | "delete" | "remove" | null;

function Danger({ client }: { client: ClientDetail["client"] }) {
  const t = useTT();
  const router = useRouter();
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const first = client.fullName.split(/\s+/)[0];

  const run = (fn: () => Promise<{ error: string | null }>, goBack?: boolean) =>
    start(async () => {
      const r = await fn();
      if (r.error) return setError(r.error);
      setError(null);
      setConfirm(null);
      if (goBack) router.push("/novy/trener/klienti");
      else router.refresh();
    });

  const deletion = client.deletionRequestedAt;
  return (
    <div className={s.stack}>
      {!deletion && (
        <section className={s.danger}>
          <h3>{t("klient.danger.coopTitle")}</h3>
          {client.endedAt ? (
            <>
              <p className={s.sub}>{t("klient.danger.coopEnded", { name: first })}</p>
              <Button size="sm" variant="secondary" busy={pending} onClick={() => run(() => resumeClientCooperationAction(client.id))}>
                {t("klient.danger.resume")}
              </Button>
            </>
          ) : (
            <Button size="sm" variant="secondary" onClick={() => setConfirm("end")}>
              {t("klient.danger.end")}
            </Button>
          )}
        </section>
      )}
      {client.hasAccount && !deletion ? (
        <section className={s.danger}>
          <h3>{t("klient.danger.removeTitle")}</h3>
          <p className={s.sub}>{t("klient.danger.removeHint", { name: first })}</p>
          <Button size="sm" variant="secondary" onClick={() => setConfirm("remove")}>
            {t("klient.danger.remove")}
          </Button>
        </section>
      ) : (
        <section className={s.danger}>
          <h3>{t("klient.danger.deleteTitle")}</h3>
          {deletion ? (
            <>
              <p className={s.sub}>{t(client.deletionRequestedBy === "client" ? "klient.danger.requestedByClient" : "klient.danger.requestedByYou", { name: first, days: daysLeft(deletion) })}</p>
              <Button size="sm" variant="secondary" busy={pending} onClick={() => run(() => cancelClientDeletionAction(client.id))}>
                {t("klient.danger.cancelDeletion")}
              </Button>
            </>
          ) : (
            <Button size="sm" variant="secondary" onClick={() => setConfirm("delete")}>
              {t("klient.danger.requestDelete")}
            </Button>
          )}
        </section>
      )}
      {error && !confirm && <ErrorText>{error}</ErrorText>}

      <Dialog open={confirm !== null} onClose={() => setConfirm(null)} title={confirm === "end" ? t("klient.danger.end") : confirm === "remove" ? t("klient.danger.remove") : t("klient.danger.requestDelete")} closeLabel={t("common.close")}>
        <p>{confirm === "end" ? t("klient.danger.confirmEnd", { name: first }) : confirm === "remove" ? t("klient.danger.confirmRemove", { name: first }) : t("klient.danger.confirmDelete", { name: first })}</p>
        {error && <ErrorText>{error}</ErrorText>}
        <div className={s.dialogActions}>
          <Button variant="ghost" onClick={() => setConfirm(null)}>
            {t("klient.danger.no")}
          </Button>
          <Button
            busy={pending}
            onClick={() =>
              confirm === "end"
                ? run(() => endClientCooperationAction(client.id))
                : confirm === "remove"
                  ? run(() => removeClientFromPortfolioAction(client.id), true)
                  : run(() => requestClientDeletionAction(client.id))
            }
          >
            {confirm === "end" ? t("klient.danger.yesEnd") : confirm === "remove" ? t("klient.danger.yesRemove") : t("klient.danger.yesDelete")}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

export function InfoTab({ client, privateNote }: { client: ClientDetail["client"]; privateNote: string | null }) {
  const t = useTT();
  const intl = useTrainerLocale();
  const since = new Date(client.since).toLocaleDateString(intl, { day: "numeric", month: "long", year: "numeric" });
  const body = [client.age ? t("klient.info.age", { age: client.age }) : null, client.weightKg ? `${client.weightKg} kg` : null, client.heightCm ? `${client.heightCm} cm` : null].filter(Boolean).join(" · ");
  return (
    <div className={s.stack}>
      <Card>
        <h2 className={s.cardTitle}>{t("klient.info.title")}</h2>
        <dl className={s.dl}>
          <dt>{t("klient.info.since")}</dt>
          <dd>{since}</dd>
          {body && (
            <>
              <dt>{t("klient.info.body")}</dt>
              <dd>{body}</dd>
            </>
          )}
          <dt>{t("klient.info.notes")}</dt>
          <dd>{privateNote ?? <span className={s.sub}>{t("klient.info.noNotes")}</span>}</dd>
        </dl>
      </Card>
      <Card>
        <Danger client={client} />
      </Card>
    </div>
  );
}
