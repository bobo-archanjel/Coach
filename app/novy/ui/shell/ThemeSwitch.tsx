"use client";

import { useEffect, useState } from "react";
import { useN } from "../../i18n";
import { Icon } from "../Icon";
import { NOVY_THEME_COOKIE, type NovyTheme } from "../theme";
import s from "./shell.module.css";

const OPTIONS: { value: NovyTheme; icon: "sun" | "moon" | "monitor"; key: "theme.light" | "theme.dark" | "theme.auto" }[] = [
  { value: "light", icon: "sun", key: "theme.light" },
  { value: "dark", icon: "moon", key: "theme.dark" },
  { value: "auto", icon: "monitor", key: "theme.auto" },
];

/** Prepínač svetlá / tmavá / auto. Ukladá cookie `fp-novy-theme` a hneď nastaví data-theme na koreni. */
export function ThemeSwitch({ initial = "auto" }: { initial?: NovyTheme }) {
  const t = useN();
  const [theme, setTheme] = useState<NovyTheme>(initial);

  useEffect(() => {
    const cur = document.querySelector("[data-novy-root]")?.getAttribute("data-theme");
    if (cur === "light" || cur === "dark" || cur === "auto") setTheme(cur);
  }, []);

  function apply(next: NovyTheme) {
    setTheme(next);
    document.cookie = `${NOVY_THEME_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    document.querySelector("[data-novy-root]")?.setAttribute("data-theme", next);
  }

  return (
    <div className={s.themeSwitch} role="group" aria-label={t("theme.label")}>
      {OPTIONS.map((o) => (
        <button key={o.value} type="button" className={s.themeBtn} aria-pressed={theme === o.value} onClick={() => apply(o.value)}>
          <Icon name={o.icon} size={16} />
          {t(o.key)}
        </button>
      ))}
    </div>
  );
}
