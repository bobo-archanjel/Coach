"use client";

// Formulár „Chcem trénovať s tebou“ na verejnej stránke trénera. Zobrazenie a pohodlie — všetko
// (validáciu, Turnstile, limity, zápis) znova overuje server (app/t/[handle]/actions.ts).
// Honeypot `hp` je skryté pole (mimo obrazovky, tabIndex -1, autocomplete off) — človek ho nevyplní.
// Výber služby (voliteľný): „Mám záujem“ pri službe (sections/ServicePick) pošle udalosť `fp:pick-service` → služba
// sa vyberie a hore sa ukáže „Vybraná služba: …“ (aria-live). Funguje aj vo vypnutom formulári v náhľade.

import { startTransition, useActionState, useEffect, useState, type FocusEvent } from "react";
import { useTranslations } from "next-intl";
import { TurnstileScript, useTurnstile } from "@/app/components/Turnstile";
import { LEAD_EXPERIENCE, LEAD_GOALS, LEAD_LIMITS_TEXT, cleanPhone } from "@/lib/publicPage/leads";
import { normalizeEmail } from "@/lib/mail/sanitize";
import { charLength } from "@/lib/branding/validation";
import { submitLeadAction, type LeadFormState } from "./[handle]/actions";
import { PICK_SERVICE_EVENT } from "./sections/ServicePick";
import styles from "./leadForm.module.css";

const initial: LeadFormState = { error: null, sent: false };

export interface LeadFormService {
  name: string;
  price: string;
}

export function LeadForm({ handle, disabled = false, privacyHref, services = [] }: { handle: string; disabled?: boolean; privacyHref: string; services?: LeadFormService[] }) {
  const t = useTranslations("publicPage.lead");
  const [state, formAction, pending] = useActionState(submitLeadAction, initial);
  const [message, setMessage] = useState("");
  const [service, setService] = useState("");
  // čakanie na token Turnstile pred odoslaním (tlačidlo je vtedy už vypnuté — žiadne dvojité odoslanie)
  const [preparing, setPreparing] = useState(false);
  const turnstile = useTurnstile();
  // názvy služieb ako jeden reťazec (stála hodnota pre závislosti efektu; názov služby neobsahuje zalomenie riadku)
  const namesKey = services.map((s) => s.name).join("\n");

  useEffect(() => {
    const names = namesKey ? namesKey.split("\n") : [];
    function onPick(e: Event) {
      const name = (e as CustomEvent<unknown>).detail;
      if (typeof name === "string" && names.includes(name)) setService(name);
    }
    window.addEventListener(PICK_SERVICE_EVENT, onPick);
    return () => window.removeEventListener(PICK_SERVICE_EVENT, onPick);
  }, [namesKey]);

  // Okamžitá kontrola e-mailu a telefónu (rovnaké pravidlá ako na serveri — normalizeEmail / cleanPhone; server ostáva
  // zdrojom pravdy). Pole sa označí pri opustení alebo odoslaní, potom sa kontroluje pri každom písaní.
  const [fieldErrors, setFieldErrors] = useState<{ email: boolean; phone: boolean }>({ email: false, phone: false });
  // po načítaní JS vlastné hlášky nahradia prehliadačové bubliny; bez JS ostáva natívna validácia (a server)
  const [js, setJs] = useState(false);
  useEffect(() => setJs(true), []);
  const isInvalid = (field: "email" | "phone", value: string) => (field === "email" ? !normalizeEmail(value) : !cleanPhone(value).ok);
  const setInvalid = (field: "email" | "phone", bad: boolean) => setFieldErrors((prev) => (prev[field] === bad ? prev : { ...prev, [field]: bad }));
  const onFieldBlur = (field: "email" | "phone") => (e: FocusEvent<HTMLInputElement>) => setInvalid(field, isInvalid(field, e.currentTarget.value));
  const onFieldInput = (field: "email" | "phone", value: string) => {
    if (fieldErrors[field]) setInvalid(field, isInvalid(field, value));
  };

  const picked = services.find((s) => s.name === service) ?? null;

  if (state.sent) {
    return (
      <p className={styles.success} role="status" data-testid="lead-success">
        <svg className={styles.successIcon} width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="m8 12.4 2.6 2.6L16 9.6" />
        </svg>
        <span>{t("success")}</span>
      </p>
    );
  }

  // Odoslanie cez onSubmit (nie <form action={…}>): React by formulár po akcii sám vynuloval, takže po chybe zo servera
  // by návštevník prišiel o vyplnené polia a vybraná služba by sa rozišla so stavom. Token Turnstile sa pridá až pri
  // odoslaní (je jednorazový a vypršanie rieši widget sám).
  async function submit(form: HTMLFormElement) {
    if (preparing || pending) return;
    const emailBad = isInvalid("email", String(new FormData(form).get("email") ?? ""));
    const phoneBad = isInvalid("phone", String(new FormData(form).get("phone") ?? ""));
    setFieldErrors({ email: emailBad, phone: phoneBad });
    if (emailBad || phoneBad) {
      form.querySelector<HTMLInputElement>(emailBad ? "#lead-email" : "#lead-phone")?.focus();
      return;
    }
    // ostatné povinné polia (meno, cieľ, skúsenosti, súhlas) — natívna bublina, keďže `noValidate` je zapnuté
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }
    setPreparing(true);
    try {
      const formData = new FormData(form);
      formData.set("turnstile", await turnstile.waitForToken(6_000));
      // dispatch useActionState mimo akcie formulára musí ísť cez startTransition
      startTransition(() => formAction(formData));
      turnstile.reset();
    } finally {
      setPreparing(false);
    }
  }

  return (
    <>
      <p className={styles.formIntro}>{t("intro")}</p>
      {disabled && <p className={styles.note}>{t("previewNote")}</p>}
      {services.length > 0 && (
        <div aria-live="polite" aria-atomic="true">
          {picked && (
            <p className={styles.picked} data-testid="lead-service-picked">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m5 12.5 4.5 4.5L19 7.5" />
              </svg>
              <span>
                {t("servicePicked")} <strong>{picked.name}</strong>
                {picked.price && <span className={styles.pickedPrice}> · {picked.price}</span>}
              </span>
            </p>
          )}
        </div>
      )}
      {!disabled && <TurnstileScript />}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit(e.currentTarget);
        }}
        className={`${styles.form} ${disabled ? styles.formDisabled : ""}`}
        data-testid="lead-form"
        noValidate={js}
      >
        <input type="hidden" name="handle" value={handle} />
        <div className={styles.trap} aria-hidden="true">
          <label>
            Web
            <input type="text" name="hp" tabIndex={-1} autoComplete="off" />
          </label>
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="lead-name">
            {t("name")}
          </label>
          <input id="lead-name" name="name" className={styles.input} required minLength={LEAD_LIMITS_TEXT.nameMin} maxLength={LEAD_LIMITS_TEXT.nameMax} autoComplete="name" disabled={disabled} />
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="lead-email">
            {t("email")}
          </label>
          <input
            id="lead-email"
            name="email"
            type="email"
            className={styles.input}
            required
            maxLength={254}
            autoComplete="email"
            inputMode="email"
            spellCheck={false}
            disabled={disabled}
            aria-invalid={fieldErrors.email || undefined}
            aria-describedby={fieldErrors.email ? "lead-email-error" : undefined}
            onBlur={onFieldBlur("email")}
            onChange={(e) => onFieldInput("email", e.currentTarget.value)}
          />
          {fieldErrors.email && (
            <p id="lead-email-error" className={styles.fieldError} role="alert" data-testid="lead-email-error">
              {t("errors.emailInvalid")}
            </p>
          )}
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="lead-phone">
            {t("phone")} <span className={styles.opt}>{t("optional")}</span>
          </label>
          <input
            id="lead-phone"
            name="phone"
            type="tel"
            className={styles.input}
            maxLength={LEAD_LIMITS_TEXT.phoneMax}
            autoComplete="tel"
            inputMode="tel"
            disabled={disabled}
            aria-invalid={fieldErrors.phone || undefined}
            aria-describedby={fieldErrors.phone ? "lead-phone-error" : undefined}
            onBlur={onFieldBlur("phone")}
            onChange={(e) => onFieldInput("phone", e.currentTarget.value)}
          />
          {fieldErrors.phone && (
            <p id="lead-phone-error" className={styles.fieldError} role="alert" data-testid="lead-phone-error">
              {t("errors.phoneInvalid")}
            </p>
          )}
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="lead-goal">
            {t("goal")}
          </label>
          <select id="lead-goal" name="goal" className={styles.select} required defaultValue="" disabled={disabled}>
            <option value="" disabled>
              {t("goalPlaceholder")}
            </option>
            {LEAD_GOALS.map((g) => (
              <option key={g} value={g}>
                {t(`goals.${g}`)}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="lead-exp">
            {t("experience")}
          </label>
          <select id="lead-exp" name="experience" className={styles.select} required defaultValue="" disabled={disabled}>
            <option value="" disabled>
              {t("experiencePlaceholder")}
            </option>
            {LEAD_EXPERIENCE.map((e) => (
              <option key={e} value={e}>
                {t(`experiences.${e}`)}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="lead-avail">
            {t("availability")} <span className={styles.opt}>{t("optional")}</span>
          </label>
          <input id="lead-avail" name="availability" className={styles.input} maxLength={LEAD_LIMITS_TEXT.availabilityMax} placeholder={t("availabilityPlaceholder")} disabled={disabled} />
        </div>
        {services.length > 0 && (
          <div className={`${styles.field} ${styles.span2}`}>
            <label className={styles.label} htmlFor="lead-service">
              {t("service")} <span className={styles.opt}>{t("optional")}</span>
            </label>
            <select id="lead-service" name="service" className={styles.select} value={service} onChange={(e) => setService(e.target.value)} disabled={disabled} data-testid="lead-service">
              <option value="">{t("serviceNone")}</option>
              {services.map((s, i) => (
                <option key={`${i}-${s.name}`} value={s.name}>
                  {s.price ? `${s.name} · ${s.price}` : s.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className={`${styles.field} ${styles.span2}`}>
          <label className={styles.label} htmlFor="lead-message">
            {t("message")} <span className={styles.opt}>{t("optional")}</span>
          </label>
          <textarea
            id="lead-message"
            name="message"
            className={styles.textarea}
            maxLength={LEAD_LIMITS_TEXT.messageMax}
            placeholder={t("messagePlaceholder")}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            aria-describedby="lead-count"
            disabled={disabled}
          />
          <span id="lead-count" className={styles.count}>
            {charLength(message)} / {LEAD_LIMITS_TEXT.messageMax}
          </span>
        </div>

        <label className={`${styles.consent} ${styles.span2}`}>
          <input type="checkbox" name="consent" value="1" required disabled={disabled} />
          <span>
            {t("consent")}{" "}
            <a href={privacyHref} className={styles.privacy} target="_blank" rel="noopener">
              {t("privacyLink")}
            </a>
          </span>
        </label>

        {!disabled && <div ref={turnstile.containerRef} className={`${styles.captcha} ${styles.span2}`} />}

        {state.error && (
          <p className={`${styles.error} ${styles.span2}`} role="alert" data-testid="lead-error">
            {state.error}
          </p>
        )}

        <div className={styles.span2}>
          <button type="submit" className={styles.submit} disabled={pending || preparing || disabled} data-testid="lead-submit">
            {pending || preparing ? t("sending") : t("submit")}
          </button>
        </div>
      </form>
    </>
  );
}
