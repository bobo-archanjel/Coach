// FitPilot — kontrola sily hesla (feature/optimalizacia, security audit).
// Žiadna knižnica (zxcvbn a pod. sú desiatky kB) — appka nemá bankové
// požiadavky na heslá, stačí odfiltrovať tie najslabšie/najbežnejšie a dať
// používateľovi jasnú spätnú väzbu. Používa sa pri registrácii aj resete hesla.

const COMMON_PASSWORDS = new Set([
  "password",
  "password1",
  "password123",
  "12345678",
  "123456789",
  "1234567890",
  "qwerty123",
  "qwertyuiop",
  "letmein",
  "admin123",
  "welcome1",
  "iloveyou",
  "123123123",
  "football1",
  "monkey123",
  "dragon123",
  "master123",
  "abc123456",
  "heslo123",
  "heslo1234",
  "trener123",
  "zaheslo1",
]);

/** Kód problému s heslom — text je v messages/<jazyk>/password.json (`issue.<kód>`). */
export type PasswordIssue = "length" | "mix" | "common" | "context";

export interface PasswordCheck {
  /** false = submit by mal byť zablokovaný, `issues` obsahuje prečo. */
  ok: boolean;
  score: 0 | 1 | 2 | 3 | 4;
  /** Blokujúce problémy — prázdne pole = heslo prejde. */
  issues: PasswordIssue[];
}

/** Text položky je v messages/<jazyk>/password.json (`criterion.<key>`). */
export interface PasswordCriterion {
  key: "length" | "letter" | "digit";
  met: boolean;
}

/**
 * Rovnaké tri blokujúce podmienky ako `checkPassword` issues, ale ako
 * jednotlivé zaškrtávacie položky pre živý checklist pri písaní hesla
 * (feature/navod — "ukáž, čo už splnil"). Zámerne bez "bežné heslo" a
 * "neobsahuje meno/e-mail" — tie sa vyhodnocujú binárne/pri submite,
 * nie priebežne pri každom stlačení klávesy.
 */
export function passwordCriteria(password: string): PasswordCriterion[] {
  return [
    { key: "length", met: password.length >= 8 },
    { key: "letter", met: /[a-zA-Z]/.test(password) },
    { key: "digit", met: /[0-9]/.test(password) },
  ];
}

/** Malé písmená bez diakritiky — „Ľubomír“ a „lubomir“ sú pre kontrolu to isté. */
function fold(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/**
 * Z kontextu (meno, e-mail) urobí reťazce, ktoré heslo nesmie obsahovať: celá hodnota
 * (aj bez medzier), každá časť mena (krstné meno, priezvisko) s ≥ 3 znakmi a pri e-maile
 * jeho časť pred @ (doména sa nepočíta).
 */
function contextNeedles(context: string[]): string[] {
  const needles = new Set<string>();
  for (const raw of context) {
    const base = raw.includes("@") ? raw.split("@")[0] : raw;
    const folded = fold(base).trim();
    const parts = folded.split(/[^a-z0-9]+/).filter(Boolean);
    const candidates = [folded, parts.join(""), ...parts];
    for (const c of candidates) if (c.length >= 3) needles.add(c);
  }
  return [...needles];
}

/**
 * `context` = reťazce, ktoré heslo nesmie obsahovať (meno, časť e-mailu pred @) —
 * najčastejší spôsob, ako je "silné" heslo v skutočnosti triviálne uhádnuteľné.
 */
export function checkPassword(password: string, context: string[] = []): PasswordCheck {
  const issues: PasswordIssue[] = [];
  const lower = password.toLowerCase();
  const hasLetter = /[a-zA-Z]/.test(password);
  const hasDigit = /[0-9]/.test(password);
  const hasSymbol = /[^a-zA-Z0-9]/.test(password);

  if (password.length < 8) issues.push("length");
  if (!hasLetter || !hasDigit) issues.push("mix");
  if (COMMON_PASSWORDS.has(lower)) issues.push("common");

  const foldedPassword = fold(password);
  if (contextNeedles(context).some((needle) => foldedPassword.includes(needle))) issues.push("context");

  let score = 0;
  if (password.length >= 8) score++;
  if (password.length >= 12) score++;
  if (hasLetter && hasDigit) score++;
  if (hasSymbol) score++;
  if (COMMON_PASSWORDS.has(lower)) score = 0;
  const clamped = Math.min(score, 4) as PasswordCheck["score"];

  return { ok: issues.length === 0, score: clamped, issues };
}
