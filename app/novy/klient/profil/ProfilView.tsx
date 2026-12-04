"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cancelOwnDeletionAction, leaveTrainerAction, requestOwnDeletionAction } from "@/app/portal/actions";
import { setWeeklyEmailAction } from "@/app/portal/profil/emailActions";
import type { ProfilView as View } from "@/app/portal/profil/profilView";
import { signOut as signOutAction } from "../../actions-spolocne";
import { setLocaleAction } from "@/lib/i18n/actions";
import { Button, Card, Icon, PageHeader, Select, Sheet, useToast } from "../../ui";
import { ThemeSwitch } from "../../ui/shell";
import { Notice, SectionHead } from "../_ui/kui";
import { useIntlLocale, useK } from "../i18n";
import s from "./profil.module.css";
import k from "../_ui/kui.module.css";

export function ProfilView({ view, fullName, email, weeklyEnabled, preview }: { view: View; fullName: string; email: string; weeklyEnabled: boolean | null; preview: boolean }) {
  const t = useK();
  const locale = useIntlLocale();
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [copied, setCopied] = useState(false);
  const [weekly, setWeekly] = useState(weeklyEnabled ?? true);
  const [confirm, setConfirm] = useState<"leave" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lang = locale === "cs-CZ" ? "cs" : "sk";

  const guard = (fn: () => void) => (preview ? toast(t("common.previewNoSave")) : fn());

  function copy() {
    if (!view.code) return;
    void navigator.clipboard?.writeText(view.code).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    });
  }

  function toggleWeekly() {
    const next = !weekly;
    guard(() => {
      setWeekly(next);
      start(async () => {
        const res = await setWeeklyEmailAction(next);
        if (!res.ok) setWeekly(!next);
      });
    });
  }

  function run(fn: () => Promise<{ error: string | null }>) {
    guard(() =>
      start(async () => {
        const res = await fn();
        if (res.error) return setError(res.error);
        setError(null);
        setConfirm(null);
        router.refresh();
      }),
    );
    if (preview) setConfirm(null);
  }

  return (
    <div className={k.stackLg}>
      <PageHeader title={t("nav.profile")} meta={t("profile.sub")} />

      <div className={k.stack}>
        {view.deletionRequestedAt && (
          <Notice tone="amber" icon="alert" title={view.deletionRequestedBy === "trainer" ? t("today.removedByTrainer") : t("today.deletionInProgress")} action={<Button size="sm" variant="secondary" busy={pending} onClick={() => run(() => cancelOwnDeletionAction())}>{t("profile.cancelDeletion")}</Button>}>
            {t("today.deletionText", { date: new Date(new Date(view.deletionRequestedAt).getTime() + 30 * 86_400_000).toLocaleDateString(locale) })}
          </Notice>
        )}

        <Card pad={20}>
          <SectionHead title={t("profile.trainer")} />
          {view.hasTrainer ? (
            <p>{view.trainerName ? t("profile.linkedNamed", { name: view.trainerName }) : t("profile.linked")}</p>
          ) : (
            <p className={k.muted}>{t("profile.noTrainer")}</p>
          )}
          {view.code && (
            <div style={{ marginTop: 14 }}>
              <p className={k.muted} style={{ marginBottom: 6 }}>{t("profile.codeLabel")}</p>
              <p className={s.code}>{view.code}</p>
              <div style={{ marginTop: 10 }}>
                <Button variant="secondary" size="sm" onClick={copy}>
                  <Icon name={copied ? "check" : "copy"} size={16} />
                  {copied ? t("profile.copied") : t("profile.copy")}
                </Button>
              </div>
              <p className={k.muted} style={{ marginTop: 8 }}>{t("profile.codeHint")}</p>
            </div>
          )}
          {view.hasTrainer && (
            <div style={{ marginTop: 14 }}>
              <Button variant="ghost" size="sm" onClick={() => setConfirm("leave")}>
                {t("profile.leave")}
              </Button>
            </div>
          )}
        </Card>

        <Card pad={20}>
          <SectionHead title={t("profile.appearance")} />
          <ThemeSwitch />
        </Card>

        <Card pad={20}>
          <SectionHead title={t("profile.language")} />
          <Select
            label={t("profile.language")}
            value={lang}
            onChange={(e) =>
              guard(() =>
                start(async () => {
                  await setLocaleAction(e.target.value as "sk" | "cs");
                  router.refresh();
                }),
              )
            }
          >
            <option value="sk">Slovenčina</option>
            <option value="cs">Čeština</option>
          </Select>
        </Card>

        <Card pad={20}>
          <SectionHead title={t("profile.account")} />
          <dl className={s.rows}>
            <div className={s.rowItem}>
              <dt>{t("profile.name")}</dt>
              <dd>{fullName}</dd>
            </div>
            <div className={s.rowItem}>
              <dt>{t("profile.email")}</dt>
              <dd>{email}</dd>
            </div>
          </dl>
          <form action={signOutAction} style={{ marginTop: 14 }}>
            <Button type="submit" variant="secondary" size="sm" disabled={preview}>
              <Icon name="logout" size={16} />
              {t("profile.signOut")}
            </Button>
          </form>
        </Card>

        {weeklyEnabled !== null && (
          <Card pad={20}>
            <div className={s.toggle}>
              <div>
                <p style={{ fontWeight: 500 }}>{t("profile.weeklyTitle")}</p>
                <p className={k.muted}>{t("profile.weeklyText")}</p>
              </div>
              <button type="button" role="switch" aria-checked={weekly} aria-label={t("profile.weeklyTitle")} className={s.sw} onClick={toggleWeekly} />
            </div>
          </Card>
        )}

        <Card pad={16}>
          <Link href="/novy/klient/profil/uspechy" className={k.linkRow}>
            <span>{t("profile.achievements")}</span>
            <Icon name="chevronRight" />
          </Link>
        </Card>

        {!view.deletionRequestedAt && (
          <Card pad={20}>
            <SectionHead title={t("profile.deleteTitle")} sub={t("profile.deleteText")} />
            <Button variant="secondary" size="sm" onClick={() => setConfirm("delete")}>
              {t("profile.deleteButton")}
            </Button>
          </Card>
        )}
      </div>

      <Sheet open={confirm != null} onClose={() => setConfirm(null)} title={confirm === "delete" ? t("profile.deleteTitle") : t("profile.leave")} closeLabel={t("common.close")}>
        <div className={k.stack}>
          <p>{confirm === "delete" ? t("profile.deleteConfirm") : t("profile.leaveConfirm", { name: view.trainerName ?? t("chat.trainer") })}</p>
          {error && <p role="alert" style={{ color: "var(--error)", fontSize: 14 }}>{error}</p>}
          <div className={k.row} style={{ gap: 8 }}>
            <Button variant="secondary" onClick={() => setConfirm(null)}>
              {t("common.cancel")}
            </Button>
            <Button busy={pending} onClick={() => run(() => (confirm === "delete" ? requestOwnDeletionAction() : leaveTrainerAction()))}>
              {confirm === "delete" ? t("profile.deleteButton") : t("profile.leave")}
            </Button>
          </div>
        </div>
      </Sheet>
    </div>
  );
}
