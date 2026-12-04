"use client";

import type { ReactNode } from "react";
import { useStuck } from "./Sticky";
import s from "./ui.module.css";

/**
 * Hlavička stránky: riadok s dátumom/metainformáciou, názov 28/600, akcie vpravo. Pri posune sa
 * prilepí hore ako kompaktná plávajúca sklenená lišta (názov sa zmenší, akcie ostanú po ruke) a obsah
 * ide pod ňou. Akcie sú tie isté elementy — nič sa neduplikuje.
 */
export function PageHeader({ meta, title, actions }: { meta?: ReactNode; title: ReactNode; actions?: ReactNode }) {
  const [ref, stuck] = useStuck<HTMLElement>();
  return (
    <header ref={ref} className={s.pageHeader} data-stuck={stuck ? "true" : "false"}>
      <div>
        {meta && <p className={s.pageMeta}>{meta}</p>}
        <h1 className={s.pageTitle}>{title}</h1>
      </div>
      {actions && <div className={s.pageActions}>{actions}</div>}
    </header>
  );
}
