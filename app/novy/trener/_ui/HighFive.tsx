"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { sendHighFiveAction } from "@/app/dashboard/highFiveActions";
import { Button } from "../../ui";
import { useTT } from "../_i18n";

/** Gratulácia klientovi za úspech (high five) — rovnaká server action ako v pôvodnom dashboarde. */
export function HighFive({ achievementId }: { achievementId: string }) {
  const t = useTT();
  const router = useRouter();
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="ghost"
      busy={pending}
      disabled={done}
      onClick={() =>
        start(async () => {
          const r = await sendHighFiveAction(achievementId);
          if (!r.error) {
            setDone(true);
            router.refresh();
          }
        })
      }
    >
      {done ? t("prehlad.attention.congratsDone") : t("prehlad.attention.congrats")}
    </Button>
  );
}
