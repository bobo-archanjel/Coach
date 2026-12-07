"use client";

import { useTranslations } from "next-intl";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { addClientAction, addClientByCodeAction, type AddClientState, type AddByCodeState } from "./actions";
import type { RosterItem } from "./ClientRoster";
import { AppLink as Link } from "@/app/components/AppLink";
import { InfoTip } from "@/app/components/InfoTip";
import { useBilling } from "./BillingContext";
import { ClientLimitNotice } from "./LockedFeature";
import styles from "./dashboard.module.css";

const initialState: AddClientState = { error: null };
const initialCodeState: AddByCodeState = { error: null, addedName: null };

const CheckIcon = () => (
  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M3 8.5l3 3 7-7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/**
 * "+ Nový klient" — dve cesty (feature/registracia-update):
 *  1. Klient už má účet → tréner zadá jeho kód (FP-…), appka ho napojí a klient
 *     dostane potvrdenie do chatu. Toto je primárna cesta.
 *  2. Klient ešte nemá účet → tréner mu vytvorí záznam ako doteraz (a dá mu kód,
 *     ktorý si klient pri registrácii nárokuje — pôvodný flow, ostáva funkčný).
 */
/** Očakávaný tvar kódu: FP- + 20 hex znakov (viď add_client_by_code RPC). */
const CODE_PREFIX = "FP-";
const CODE_BODY_LEN = 20;

/** Forgiving formatting — veľké písmená, bez medzier, zachová "FP-" prefix aj
 * keď ho niekto pri copy-paste čiastočne prepíše. */
function normalizeCode(raw: string): string {
  return raw.toUpperCase().replace(/\s+/g, "");
}

export function AddClientForm({ onOptimisticAdd }: { onOptimisticAdd?: (item: RosterItem) => void }) {
  const t = useTranslations("clients.add");
  const billing = useBilling();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"code" | "manual">("code");
  const [codeValue, setCodeValue] = useState("");

  const [manualState, manualAction, manualPending] = useActionState(addClientAction, initialState);
  const [codeState, codeAction, codePending] = useActionState(addClientByCodeAction, initialCodeState);

  // Ručný formulár je kontrolovaný: React 19 po akcii resetuje nekontrolovaný formulár,
  // takže po serverovej chybe (vek 9, váha 600…) by zmizlo aj meno a cieľ.
  const emptyDraft = { full_name: "", goal: "", age: "", weight_kg: "", height_cm: "" };
  const [draft, setDraft] = useState(emptyDraft);
  const setField = (key: keyof typeof emptyDraft) => (e: { currentTarget: { value: string } }) => {
    const value = e.currentTarget.value;
    setDraft((d) => ({ ...d, [key]: value }));
    setErrorHidden(true); // úprava poľa = stará chyba už neplatí
  };
  const [errorHidden, setErrorHidden] = useState(false);
  // Nový výsledok akcie (aj tá istá chyba znova) chybu opäť zobrazí.
  useEffect(() => {
    setErrorHidden(false);
  }, [manualState]);

  const prevManualPending = useRef(false);

  useEffect(() => {
    if (prevManualPending.current && !manualPending && !manualState.error) {
      setOpen(false);
      setDraft(emptyDraft); // vyčisti len po úspechu
    }
    prevManualPending.current = manualPending;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manualPending, manualState.error]);

  // Po úspešnom pridaní kódom vyčisti pole — tréner môže rovno pridať ďalšieho.
  // `value={codeValue}` už robí toto pole plne kontrolovaným — priame nastavenie
  // `input.value` cez ref (predtým tu bolo) obchádza Reactovo sledovanie hodnoty
  // a spôsobovalo "changing from controlled to uncontrolled" warning.
  useEffect(() => {
    if (codeState.addedName) setCodeValue("");
  }, [codeState.addedName]);

  // Skok z prázdneho stavu zoznamu ("#add-client", EmptyState CTA) otvorí panel
  // rovno — inak by človek pristál len pri skrytom "+ Nový klient" tlačidle.
  useEffect(() => {
    if (window.location.hash === "#add-client") setOpen(true);
  }, []);

  const codeDigitsLen = Math.max(0, codeValue.length - CODE_PREFIX.length);

  // tarifa / read-only nepustí ďalšieho klienta — namiesto formulára vysvetlenie + odkaz na Predplatné
  // Tlačidlo na novú výzvu ostáva dostupné aj pri limite (výzvy nie sú obmedzené počtom klientov).
  const challengeLink = (
    <Link href="/dashboard/vyzvy#nova-vyzva" className="btn btn-ghost btn-sm" data-testid="new-challenge-link">
      {t("newChallenge")}
    </Link>
  );
  if (!billing.canAddClient) {
    return (
      <div className={styles.addClientButtons}>
        <ClientLimitNotice />
        {challengeLink}
      </div>
    );
  }

  if (!open) {
    return (
      <div id="add-client" className={`${styles.addClientForm} ${styles.addClientButtons}`}>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setOpen(true)} data-tour="clients-add">
          {t("newClient")}
        </button>
        {/* druhé tlačidlo vedie priamo na formulár novej výzvy (sekcia Výzvy je na mobile bez položky v menu) */}
        {challengeLink}
      </div>
    );
  }

  return (
    <div id="add-client" className={`${styles.addClientForm} ${styles.addClientPanel}`}>
      {/* Prepínač + otáznik s vysvetlením zvolenej cesty (InfoTip) v jednom riadku. */}
      <div className={styles.addClientModesRow}>
        <div className={styles.addClientModes} role="tablist" aria-label={t("modes")}>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "code"}
            className={`${styles.addClientModeBtn} ${mode === "code" ? styles.addClientModeActive : ""}`}
            onClick={() => setMode("code")}
          >
            {t("hasAccount")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "manual"}
            className={`${styles.addClientModeBtn} ${mode === "manual" ? styles.addClientModeActive : ""}`}
            onClick={() => setMode("manual")}
          >
            {t("noAccount")}
          </button>
        </div>
        {mode === "code" ? (
          <InfoTip title={t("hasAccountTitle")}>
            {t.rich("hasAccountText", { b: (chunks) => <strong>{chunks}</strong> })}
          </InfoTip>
        ) : (
          <InfoTip title={t("noAccountTitle")}>{t("noAccountText")}</InfoTip>
        )}
      </div>

      {/* key: dva rôzne formuláre na tom istom mieste — bez neho by React pri prepnutí
          prerobil pole kódu (kontrolované) na „Meno a priezvisko“ (nekontrolované) a
          rozpísaný kód by v ňom ostal. */}
      {mode === "code" ? (
        <form key="code" action={codeAction}>
          <div className={styles.addClientFields}>
            <input
              name="code"
              type="text"
              value={codeValue}
              onChange={(e) => setCodeValue(normalizeCode(e.currentTarget.value))}
              placeholder="FP-XXXXXXXXXXXXXXXXXXXX"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              required
              disabled={codePending}
              className={styles.addClientInput}
              aria-label={t("code")}
              aria-describedby="add-client-code-count"
            />
            <button type="submit" className="btn btn-primary btn-sm" disabled={codePending}>
              {codePending ? t("adding") : t("addClient")}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)} disabled={codePending}>
              {t("close")}
            </button>
          </div>
          {codeValue.length > 0 && (
            <p id="add-client-code-count" className={styles.addClientHint} style={{ marginTop: -8 }}>
              {t("codeCount", { count: codeDigitsLen, total: CODE_BODY_LEN })}
            </p>
          )}
          {codeState.error && <p className={styles.addClientError}>{codeState.error}</p>}
          {codeState.addedName && !codeState.error && (
            <p className={styles.addClientOk} role="status">
              <CheckIcon />
              {t("added", { name: codeState.addedName })}
            </p>
          )}
        </form>
      ) : (
        <form
          key="manual"
          action={manualAction}
          noValidate // chyby hlási server v jazyku appky (bublina prehliadača je v jazyku prehliadača)
          onSubmit={(e) => {
            setErrorHidden(true);
            if (!onOptimisticAdd) return;
            const fd = new FormData(e.currentTarget);
            const fullName = String(fd.get("full_name") ?? "").trim();
            if (!fullName) return;
            const goal = String(fd.get("goal") ?? "").trim();
            startTransition(() => {
              onOptimisticAdd({
                id: `optimistic-${Date.now()}`,
                fullName,
                goal: goal || null,
                since: new Date().toISOString(),
                unread: 0,
                pendingDeletion: false,
                deletionLabel: null,
                ended: false,
                statusLabel: null,
                statusTone: null,
                pending: true,
              });
            });
          }}
        >
          <div className={styles.addClientFields}>
            <input name="full_name" type="text" placeholder={t("fullName")} aria-label={t("fullName")} maxLength={120} required value={draft.full_name} onChange={setField("full_name")} disabled={manualPending} className={styles.addClientInput} />
            <input name="goal" type="text" placeholder={t("goal")} aria-label={t("goal")} maxLength={300} value={draft.goal} onChange={setField("goal")} disabled={manualPending} className={styles.addClientInput} />
          </div>
          {/* Viditeľné popisky nad poľami, nie placeholder: tri polia v riadku majú na
              mobile ~57–67px na text a „Výška (cm)" (85px pri 16px písme) sa orezávala.
              Rovnaký vzor ako Od/Do v AddAppointmentForm (.timeField). */}
          <div className={styles.addClientFieldsRow}>
            <label className={styles.timeField}>
              <span className={styles.timeFieldLabel}>{t("age")}</span>
              <input name="age" type="number" inputMode="numeric" min={10} max={119} value={draft.age} onChange={setField("age")} disabled={manualPending} className={styles.addClientInputSm} />
            </label>
            <label className={styles.timeField}>
              <span className={styles.timeFieldLabel}>{t("weight")}</span>
              <input name="weight_kg" type="number" inputMode="decimal" min={1} step="0.1" value={draft.weight_kg} onChange={setField("weight_kg")} disabled={manualPending} className={styles.addClientInputSm} />
            </label>
            <label className={styles.timeField}>
              <span className={styles.timeFieldLabel}>{t("height")}</span>
              <input name="height_cm" type="number" inputMode="decimal" min={1} step="0.1" value={draft.height_cm} onChange={setField("height_cm")} disabled={manualPending} className={styles.addClientInputSm} />
            </label>
          </div>
          <div className={styles.addClientFields}>
            <button type="submit" className="btn btn-primary btn-sm" disabled={manualPending}>
              {manualPending ? t("adding") : t("createRecord")}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)} disabled={manualPending}>
              {t("cancel")}
            </button>
          </div>
          {manualState.error && !errorHidden && !manualPending && <p className={styles.addClientError}>{manualState.error}</p>}
        </form>
      )}
    </div>
  );
}
