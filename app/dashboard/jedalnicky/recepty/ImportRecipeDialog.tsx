"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { BuilderDialog } from "@/app/components/BuilderDialog";
import d from "@/app/components/builderDialog.module.css";
import { IMPORT_TEXT_RAW_MAX } from "@/lib/recipeImportCore";
import { IMPORT_DRAFT_KEY, IMPORT_DRAFT_PARAM } from "./importDraft";
import { importRecipeAction } from "./importActions";
import r from "./recepty.module.css";

const PROGRESS_KEYS = ["progress1", "progress2", "progress3"] as const;

/**
 * „Importovať recept“: dialóg s dvoma záložkami (vložený text / odkaz). Server vráti koncept, ktorý sa uloží
 * len do sessionStorage prehliadača (nie do DB) a otvorí sa v editore ako neuložený — tréner ho skontroluje a uloží sám.
 */
export function ImportRecipeButton({ className = "btn btn-ghost btn-sm" }: { className?: string }) {
  const t = useTranslations("recipes.import");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"text" | "url">("text");
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [step, setStep] = useState(0);

  // postup načítavania: text sa mení každých pár sekúnd, aby bolo vidno, že sa niečo deje
  useEffect(() => {
    if (!pending) {
      setStep(0);
      return;
    }
    const id = window.setInterval(() => setStep((s) => Math.min(s + 1, PROGRESS_KEYS.length - 1)), 5000);
    return () => window.clearInterval(id);
  }, [pending]);

  const close = () => {
    if (!pending) setOpen(false);
  };

  const submit = () => {
    setError(null);
    const fd = new FormData();
    fd.set("mode", mode);
    if (mode === "text") fd.set("text", text);
    else fd.set("url", url.trim());
    startTransition(async () => {
      const res = await importRecipeAction({ error: null }, fd);
      if (res.error || !res.draft) {
        setError(res.error ?? t("errors.aiFailed"));
        return;
      }
      try {
        sessionStorage.setItem(IMPORT_DRAFT_KEY, JSON.stringify({ at: Date.now(), draft: res.draft }));
      } catch {
        setError(t("errors.aiFailed"));
        return;
      }
      router.push(`/dashboard/jedalnicky/recepty/new?${IMPORT_DRAFT_PARAM}=1`);
    });
  };

  const canSubmit = mode === "text" ? text.trim().length >= 20 : url.trim().length >= 8;

  return (
    <>
      <button type="button" className={className} onClick={() => {
          setError(null);
          setOpen(true);
        }}
        data-testid="recipe-import-open" data-tour="recipe-import">
        {t("button")}
      </button>
      {open && (
        <BuilderDialog title={t("title")} closeLabel={t("close")} onClose={close}>
          <form
            className={d.form}
            onSubmit={(e) => {
              e.preventDefault();
              if (canSubmit && !pending) submit();
            }}
          >
            <p className={r.hint}>{t("intro")}</p>
            <div className={r.importTabs} role="group" aria-label={t("tabsAria")}>
              <button type="button" className={`${r.chip} ${mode === "text" ? r.chipActive : ""}`} aria-pressed={mode === "text"} onClick={() => {
                  setMode("text");
                  setError(null);
                }} disabled={pending}>
                {t("tabText")}
              </button>
              <button type="button" className={`${r.chip} ${mode === "url" ? r.chipActive : ""}`} aria-pressed={mode === "url"} onClick={() => {
                  setMode("url");
                  setError(null);
                }} disabled={pending} data-testid="import-tab-url">
                {t("tabUrl")}
              </button>
            </div>

            {mode === "text" ? (
              <div className={d.field}>
                <label htmlFor="import-text" className={d.label}>
                  {t("textLabel")}
                </label>
                <textarea
                  id="import-text"
                  className={r.textarea}
                  style={{ minHeight: 180 }}
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    setError(null);
                  }}
                  placeholder={t("textPlaceholder")}
                  maxLength={IMPORT_TEXT_RAW_MAX}
                  disabled={pending}
                />
              </div>
            ) : (
              <div className={d.field}>
                <label htmlFor="import-url" className={d.label}>
                  {t("urlLabel")}
                </label>
                <input
                  id="import-url"
                  className={r.input}
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  value={url}
                  onChange={(e) => {
                    setUrl(e.target.value);
                    setError(null);
                  }}
                  // natívna validácia URL zablokuje odoslanie ešte pred submit() — stará chyba by inak ostala visieť
                  onInvalid={() => setError(null)}
                  placeholder={t("urlPlaceholder")}
                  maxLength={2000}
                  disabled={pending}
                />
              </div>
            )}

            <p className={r.hint}>{t("rights")}</p>

            {pending && (
              <div className={r.importProgress} role="status" aria-live="polite">
                {t(PROGRESS_KEYS[step])}
                <span className={r.importProgressNote}>{t("progressNote")}</span>
              </div>
            )}
            {error && (
              <p className={d.error} role="alert" data-testid="import-error">
                {error}
              </p>
            )}

            <div className={d.actions}>
              <button type="button" className="btn btn-ghost btn-sm" onClick={close} disabled={pending}>
                {t("cancel")}
              </button>
              <button type="submit" className="btn btn-primary btn-sm" disabled={!canSubmit || pending} data-testid="import-submit">
                {t("submit")}
              </button>
            </div>
          </form>
        </BuilderDialog>
      )}
    </>
  );
}
