// Téma /novy — svetlá / tmavá / podľa zariadenia. Cookie (nie localStorage), nech server
// vykreslí správnu tému hneď v prvom HTML bez záblesku opačnej farby.

export const NOVY_THEME_COOKIE = "fp-novy-theme";

export type NovyTheme = "auto" | "light" | "dark";

export function parseNovyTheme(value: string | undefined): NovyTheme {
  return value === "light" || value === "dark" ? value : "auto";
}

/** farba stavového riadku (meta theme-color) — rovnaká ako pozadie témy */
export const NOVY_THEME_COLOR = { light: "#f4f0ea", dark: "#141110" } as const;

export function novyThemeColor(theme: NovyTheme) {
  if (theme === "auto") {
    return [
      { media: "(prefers-color-scheme: light)", color: NOVY_THEME_COLOR.light },
      { media: "(prefers-color-scheme: dark)", color: NOVY_THEME_COLOR.dark },
    ];
  }
  return NOVY_THEME_COLOR[theme];
}
