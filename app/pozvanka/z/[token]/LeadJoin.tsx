"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { claimLeadInviteAction } from "./actions";
import styles from "../../invite.module.css";

/* Tlačidlo „Pripojiť sa“ na osobnej pozvánke záujemcu. Spárovanie nastane až po kliknutí (explicitný súhlas). Po úspechu
   sa token zneplatní, preto sa výsledok ukáže hneď tu (nie prekreslením stránky). */
export interface LeadJoinLabels {
  text: string;
  join: string;
  joining: string;
  pairedText: string;
  toPortal: string;
}

/* Texty ide zo servera (verejné stránky nenesú menný priestor „branding“ v klientskom bundli). */
export function LeadJoin({ token, labels }: { token: string; labels: LeadJoinLabels }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  if (done) {
    return (
      <>
        <p className={styles.steps} data-testid="lead-invite-paired">
          {labels.pairedText}
        </p>
        <Link href="/portal" className={styles.cta} data-testid="lead-invite-portal">
          {labels.toPortal}
        </Link>
      </>
    );
  }

  return (
    <>
      <p className={styles.steps}>{labels.text}</p>
      {error && (
        <p className={styles.steps} role="alert" data-testid="lead-invite-error">
          {error}
        </p>
      )}
      <button
        type="button"
        className={styles.cta}
        disabled={pending}
        data-testid="lead-invite-join"
        onClick={() => {
          setError(null);
          startTransition(async () => {
            const res = await claimLeadInviteAction(token);
            if (res.ok) setDone(true);
            else setError(res.message);
          });
        }}
      >
        {pending ? labels.joining : labels.join}
      </button>
    </>
  );
}
