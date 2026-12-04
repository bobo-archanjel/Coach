import { redirect } from "next/navigation";

/** Predvolený odkaz TrainerShell vedie na /prehlad — Prehľad žije na /novy/trener. */
export default function PrehladRedirect() {
  redirect("/novy/trener");
}
