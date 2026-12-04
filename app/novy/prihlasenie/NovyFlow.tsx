"use client";

// Stavový automat prihlásenia a onboardingu /novy: uvítanie → e-mail → kód (alebo heslo) →
// [čerstvý účet: výber roly + súhlas] → onboarding klienta alebo trénera → appka.
// Server vždy rozhoduje (akcie v ./actions.ts a pôvodné prihlasovacie akcie); tu je len poradie krokov.

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { NextStepState } from "./actions";
import { ClientCodeStep } from "./steps/ClientCodeStep";
import { CodeStep } from "./steps/CodeStep";
import { EmailStep } from "./steps/EmailStep";
import { FirstClientStep } from "./steps/FirstClientStep";
import { NameStep } from "./steps/NameStep";
import { PasswordStep } from "./steps/PasswordStep";
import { RoleStep, type Role } from "./steps/RoleStep";
import { SpecStep } from "./steps/SpecStep";
import { TrialStep } from "./steps/TrialStep";
import { Welcome, rememberAuthMethod } from "./steps/Welcome";
import { useN } from "../i18n";
import f from "./flow.module.css";

export type Step = "welcome" | "email" | "code" | "password" | "role" | "c-name" | "c-code" | "t-trial" | "t-name" | "t-spec" | "t-first";

const CLIENT_TOTAL = 2;
const TRAINER_TOTAL = 3;

export function NovyFlow({
  initialStep = "welcome",
  preview = false,
  previewVariant,
}: {
  initialStep?: Step;
  /** DEV náhľad (?krok=): bez volaní servera, s ukážkovými dátami */
  preview?: boolean;
  previewVariant?: string;
}) {
  const router = useRouter();
  const [step, setStep] = useState<Step>(initialStep);
  const [email, setEmail] = useState(preview && initialStep !== "email" && initialStep !== "welcome" ? "jana@example.com" : "");
  const [cooldown, setCooldown] = useState(60);
  const [autoSend, setAutoSend] = useState(false);
  const [next, setNext] = useState<NextStepState>({
    step: "role",
    redirectTo: "/dashboard",
    clientAllowed: previewVariant !== "locked",
    fullName: preview ? "Jana Nováková" : "", // i18n-ignore
  });

  // po zmene kroku presunúť focus na nadpis (čítačky ohlásia nový krok), ak nič iné nemá focus
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const id = requestAnimationFrame(() => {
      if (document.activeElement === document.body || document.activeElement === null) {
        document.querySelector<HTMLElement>("[data-step-title]")?.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(id);
  }, [step]);

  /* Pôvodné akcie vracajú /dashboard a /portal — v novej verzii pristaneme na /novy ekvivalentoch. */
  const toApp = (path: string) => {
    if (preview) return;
    router.push(path === "/dashboard" ? "/novy/trener" : path === "/portal" ? "/novy/klient" : path);
  };

  function authed(result: NextStepState) {
    rememberAuthMethod("email");
    if (result.step === "role") {
      setNext(result);
      setStep("role");
    } else {
      toApp(result.redirectTo);
    }
  }

  switch (step) {
    case "welcome":
      return (
        <Welcome
          onEmail={() => setStep("email")}
          preview={preview}
          lastUsedPreview={previewVariant === "last-google" ? "google" : previewVariant === "last-email" ? "email" : undefined}
        />
      );
    case "email":
      return (
        <EmailStep
          initialEmail={email}
          preview={preview}
          onBack={() => setStep("welcome")}
          onSent={(value, wait) => {
            setEmail(value);
            setCooldown(wait);
            setAutoSend(false);
            setStep("code");
          }}
          onPassword={(value) => {
            setEmail(value);
            setStep("password");
          }}
        />
      );
    case "password":
      return (
        <PasswordStep
          email={email}
          preview={preview}
          onBack={() => setStep("email")}
          onUseCode={(value) => {
            setEmail(value);
            setStep("email");
          }}
          onSignedIn={(path) => {
            rememberAuthMethod("email");
            toApp(path);
          }}
          onNeedsCode={(value) => {
            setEmail(value);
            setCooldown(0);
            setAutoSend(true);
            setStep("code");
          }}
        />
      );
    case "code":
      return (
        <CodeStep
          email={email}
          initialCooldown={cooldown}
          autoSend={autoSend}
          preview={preview}
          onBack={() => setStep("email")}
          onVerified={authed}
        />
      );
    case "role":
      return (
        <RoleStep
          clientAllowed={next.clientAllowed}
          preview={preview}
          previewSelected={previewVariant === "selected"}
          onDone={(role: Role) => setStep(role === "client" ? "c-name" : "t-trial")}
        />
      );
    case "c-name":
      return (
        <NameStep
          kind="client"
          initialName={next.fullName}
          progress={{ index: 0, total: CLIENT_TOTAL }}
          preview={preview}
          onSkip={() => setStep("c-code")}
          onDone={() => setStep("c-code")}
        />
      );
    case "c-code":
      return (
        <ClientCodeStep
          progress={{ index: 1, total: CLIENT_TOTAL }}
          preview={preview}
          onBack={() => setStep("c-name")}
          onGo={() => toApp("/portal")}
        />
      );
    case "t-trial":
      return <TrialStep onStart={() => setStep("t-name")} />;
    case "t-name":
      return (
        <NameStep
          kind="trainer"
          initialName={next.fullName}
          progress={{ index: 0, total: TRAINER_TOTAL }}
          preview={preview}
          onBack={() => setStep("t-trial")}
          onSkip={() => setStep("t-spec")}
          onDone={() => setStep("t-spec")}
        />
      );
    case "t-spec":
      return (
        <SpecStep
          progress={{ index: 1, total: TRAINER_TOTAL }}
          preview={preview}
          onBack={() => setStep("t-name")}
          onSkip={() => setStep("t-first")}
          onDone={() => setStep("t-first")}
        />
      );
    case "t-first":
      return (
        <FirstClientStep
          progress={{ index: 2, total: TRAINER_TOTAL }}
          preview={preview}
          onBack={() => setStep("t-spec")}
          onSkip={() => toApp("/dashboard")}
          onDone={() => toApp("/dashboard")}
        />
      );
  }
}

/** Štítok dev náhľadu — vykreslí ho stránka len mimo produkcie. */
export function PreviewBadge() {
  const t = useN();
  return <span className={f.devBadge}>{t("preview.badge")}</span>;
}
