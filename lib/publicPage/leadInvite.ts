// FitPilot — osobná pozvánka záujemcu (0104): náhodný token + jeho hash. Token sa v DB NIKDY neukladá čitateľne
// (len sha256 hex); do e-mailu ide odkaz /pozvanka/z/<token>. Čistý modul bez I/O (testy: e2e/zaujemcovia-konverzia.spec.ts).

import { createHash, randomBytes } from "node:crypto";
import { LEAD_INVITE_DAYS } from "./leads";

/** 32 náhodných bajtov (256 bitov) v base64url = 43 znakov. */
export function newLeadToken(): string {
  return randomBytes(32).toString("base64url");
}

/** sha256 hex tokenu — rovnaká hodnota ako v SQL: encode(sha256(convert_to(token,'UTF8')),'hex'). */
export function hashLeadToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function leadInviteExpiry(now: Date = new Date(), days = LEAD_INVITE_DAYS): Date {
  return new Date(now.getTime() + days * 86_400_000);
}

export const leadInvitePath = (token: string): string => `/pozvanka/z/${token}`;
