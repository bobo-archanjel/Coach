"use client";

import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useMemo, useState, useTransition } from "react";
import { Badge, Button, ButtonLink, Card, Checkbox, PageHeader, Select, Tabs, Textarea, TextField, Icon } from "../../ui";
import { ThemeSwitch } from "../../ui/shell";
import { cancelTrainerDeletionAction, requestTrainerDeletionAction } from "@/app/dashboard/nastavenia/actions";
import { saveWelcomeMessageAction, sendInviteEmailAction, type InviteEmailState, type WelcomeState } from "@/app/dashboard/nastavenia/commsActions";
import { saveBrandingAction, type BrandingState } from "@/app/dashboard/nastavenia/brandingActions";
import { savePublicPageAction, setPagePublishedAction, type PublicPageState } from "@/app/dashboard/nastavenia/publicPageActions";
import { signOut as signOutAction } from "../../actions-spolocne";
import { setLocaleAction } from "@/lib/i18n/actions";
import { LOCALES, LOCALE_NAME, intlLocale, isLocale, type Locale } from "@/lib/i18n/locales";
import { charLength } from "@/lib/branding/validation";
import { BRAND_NAME_MAX, WELCOME_TEXT_MAX } from "@/lib/branding/validation";
import { WELCOME_MESSAGE_MAX, renderWelcomeMessage } from "@/lib/mail/welcome";
import { RECIPIENT_NAME_MAX } from "@/lib/mail/sanitize";
import { LIMITS } from "@/lib/publicPage/profile";
import { HANDLE_MAX, normalizeHandle } from "@/lib/publicPage/handle";
import { SOCIAL_KINDS } from "@/lib/publicPage/socials";
import { buildTrainerPublicUrl } from "@/lib/publicPage/subdomain";
import type { SettingsData } from "../_data-ostatne/nastavenia";
import { useHref, useIsPreview, useO } from "../_i18n-ostatne";
import { Locked, PLink } from "./Common";
import { ExternalIcon, TrashIcon } from "./icons";
import o from "./o.module.css";

type Section = "ucet" | "komunikacia" | "znacka" | "stranka" | "predplatne" | "aplikacia";

/** /novy/trener/nastavenia — účet, komunikácia, značka, verejná stránka, predplatné a vzhľad. */
export function SettingsView({ data, initial }: { data: SettingsData; initial?: string }) {
  const t = useTranslations("settings");
  const [section, setSection] = useState<Section>((["ucet", "komunikacia", "znacka", "stranka", "predplatne", "aplikacia"] as const).find((s) => s === initial) ?? "ucet");

  return (
    <div className={o.page}>
      <PageHeader meta={t("subtitle")} title={t("title")} />
      <Tabs
        sticky
        label={t("tabsAria")}
        value={section}
        onChange={setSection}
        items={[
          { value: "ucet", label: t("tabs.account") },
          { value: "komunikacia", label: t("tabs.comms") },
          { value: "znacka", label: t("tabs.brand") },
          { value: "stranka", label: t("tabs.page") },
          { value: "predplatne", label: t("tabs.billing") },
          { value: "aplikacia", label: t("tabs.app") },
        ]}
      />
      {section === "ucet" && <AccountSection data={data} />}
      {section === "komunikacia" && <CommsSection data={data} />}
      {section === "znacka" && <BrandingSection data={data} />}
      {section === "stranka" && <PageSection data={data} />}
      {section === "predplatne" && <BillingSection data={data} />}
      {section === "aplikacia" && <AppSection />}
    </div>
  );
}

/* ---------- účet ---------- */

function AccountSection({ data }: { data: SettingsData }) {
  const t = useTranslations("settings");
  const tc = useTranslations("components");
  return (
    <div className={o.stack}>
      <Card>
        <h2 className={o.h2} style={{ marginBottom: 12 }}>
          {t("profile")}
        </h2>
        <div className={o.kv}>
          <span className={o.kvLabel}>{t("name")}</span>
          <span className={o.kvValue}>{data.fullName}</span>
        </div>
        <div className={o.kv}>
          <span className={o.kvLabel}>{t("email")}</span>
          <span className={o.kvValue}>{data.email}</span>
        </div>
        <div className={o.kv}>
          <span className={o.kvLabel}>{t("role")}</span>
          <span className={o.kvValue}>{t("roleTrainer")}</span>
        </div>
        <form action={signOutAction} style={{ marginTop: 16 }}>
          <Button type="submit" variant="secondary" size="sm">
            <Icon name="logout" size={16} />
            {tc("signOut")}
          </Button>
        </form>
      </Card>
      <DeleteAccount requestedAt={data.deletionRequestedAt} />
    </div>
  );
}

const GRACE_DAYS = 30;
const DAY_MS = 24 * 3600_000;

function DeleteAccount({ requestedAt }: { requestedAt: string | null }) {
  const t = useTranslations("settings.deletion");
  const locale = useLocale();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const run = (fn: () => Promise<{ error: string | null }>) =>
    start(async () => {
      const res = await fn();
      setError(res.error);
      if (!res.error) {
        setConfirming(false);
        router.refresh();
      }
    });

  let info: { days: number; date: string } | null = null;
  if (requestedAt) {
    const deadline = new Date(requestedAt).getTime() + GRACE_DAYS * DAY_MS;
    info = { days: Math.max(0, Math.ceil((deadline - Date.now()) / DAY_MS)), date: new Date(deadline).toLocaleDateString(intlLocale(locale), { day: "numeric", month: "numeric", year: "numeric" }) };
  }

  return (
    <Card>
      <h2 className={o.h2} style={{ marginBottom: 8 }}>
        {t("title")}
      </h2>
      {info ? (
        <div className={o.stack}>
          <p className={o.sub} role="status">
            {t("pending", info)}
          </p>
          <div>
            <Button variant="secondary" size="sm" onClick={() => run(cancelTrainerDeletionAction)} busy={pending}>
              {t("cancel")}
            </Button>
          </div>
        </div>
      ) : confirming ? (
        <div className={o.confirmRow} role="alertdialog" aria-label={t("confirm")}>
          <span className={o.confirmText}>{t("confirm")}</span>
          <Button variant="ghost" size="sm" onClick={() => setConfirming(false)} disabled={pending}>
            {t("no")}
          </Button>
          <Button size="sm" onClick={() => run(requestTrainerDeletionAction)} busy={pending}>
            {t("yes")}
          </Button>
        </div>
      ) : (
        <div className={o.stack}>
          <p className={o.sub}>{t("hint")}</p>
          <div>
            <Button variant="secondary" size="sm" onClick={() => setConfirming(true)}>
              <TrashIcon size={16} />
              {t("request")}
            </Button>
          </div>
        </div>
      )}
      {error && (
        <p className={o.err} role="alert" style={{ marginTop: 8 }}>
          {error}
        </p>
      )}
    </Card>
  );
}

/* ---------- komunikácia ---------- */

const welcomeInitial: WelcomeState = { error: null, saved: false };
const inviteInitial: InviteEmailState = { error: null, sent: false, remaining: null };

function CommsSection({ data }: { data: SettingsData }) {
  const tc = useTranslations("branding.comms");
  return (
    <div className={o.stack}>
      <p className={o.sub}>{tc("subtitle")}</p>
      <WelcomeEditor body={data.comms.welcomeBody} enabled={data.comms.welcomeEnabled} />
      <InviteEmail mailConfigured={data.comms.mailConfigured} invitesLeft={data.comms.invitesLeft} business={data.comms.business} />
    </div>
  );
}

function WelcomeEditor({ body, enabled }: { body: string; enabled: boolean }) {
  const t = useTranslations("branding.comms.welcome");
  const [state, action, pending] = useActionState(saveWelcomeMessageAction, welcomeInitial);
  const [text, setText] = useState(body);
  const [on, setOn] = useState(enabled);
  const preview = useMemo(() => renderWelcomeMessage(text, t("sampleName")), [text, t]);
  return (
    <Card>
      <form action={action} className={o.stack}>
        <h2 className={o.h2}>{t("title")}</h2>
        <Textarea label={t("title")} name="welcome_message" value={text} onChange={(e) => setText(e.target.value)} placeholder={t("placeholder")} maxLength={WELCOME_MESSAGE_MAX} rows={5} hint={`${t("hint")} (${charLength(text)} / ${WELCOME_MESSAGE_MAX})`} />
        <Checkbox checked={on} onChange={(e) => setOn(e.target.checked)}>
          {t("enabled")}
        </Checkbox>
        <input type="hidden" name="enabled" value={on ? "1" : "0"} />
        <div>
          <p className={o.h3} style={{ marginBottom: 8 }}>
            {t("previewTitle")}
          </p>
          <div style={{ padding: 16, borderRadius: 12, background: "var(--raised)" }}>
            {preview ? (
              <div style={{ maxWidth: 420, padding: "10px 14px", borderRadius: "14px 14px 14px 4px", background: "var(--card)", whiteSpace: "pre-wrap", fontSize: 15 }}>{preview}</div>
            ) : (
              <span className={o.muted}>{t("previewEmpty")}</span>
            )}
          </div>
        </div>
        <div className={o.actions}>
          <Button type="submit" size="sm" busy={pending}>
            {pending ? t("saving") : t("save")}
          </Button>
          {state.saved && !state.error && (
            <span className={o.ok} role="status">
              {t("saved")}
            </span>
          )}
          {state.error && (
            <span className={o.err} role="alert">
              {state.error}
            </span>
          )}
        </div>
      </form>
    </Card>
  );
}

function InviteEmail({ mailConfigured, invitesLeft, business }: { mailConfigured: boolean; invitesLeft: number | null; business: boolean }) {
  const t = useTranslations("branding.comms.invite");
  const [state, action, pending] = useActionState(sendInviteEmailAction, inviteInitial);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [lastSent, setLastSent] = useState<InviteEmailState | null>(null);
  if (state.sent && state !== lastSent) {
    setLastSent(state);
    setEmail("");
    setName("");
  }
  const left = state.remaining ?? invitesLeft;
  return (
    <Card>
      <form action={action} className={o.stack}>
        <div>
          <h2 className={o.h2}>{t("title")}</h2>
          <p className={o.sub}>{business ? t("hintBranded") : t("hintDefault")}</p>
        </div>
        {!mailConfigured && <p className={`${o.notice} ${o.noticeWarn}`}>{t("notConfigured")}</p>}
        <div className={`${o.fieldGrid} ${o.fieldGrid2}`}>
          <TextField label={t("email")} name="email" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t("emailPlaceholder")} maxLength={254} required disabled={!mailConfigured} />
          <TextField label={t("name")} name="name" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} placeholder={t("namePlaceholder")} maxLength={RECIPIENT_NAME_MAX} disabled={!mailConfigured} />
        </div>
        <div className={o.actions}>
          <Button type="submit" size="sm" busy={pending} disabled={!mailConfigured || left === 0}>
            {pending ? t("sending") : t("send")}
          </Button>
          {left !== null && mailConfigured && <span className={o.muted}>{t("remaining", { count: left })}</span>}
          {state.sent && !state.error && (
            <span className={o.ok} role="status">
              {t("sent")}
            </span>
          )}
          {state.error && (
            <span className={o.err} role="alert">
              {state.error}
            </span>
          )}
        </div>
        <p className={o.muted}>{t("limitsNote")}</p>
      </form>
    </Card>
  );
}

/* ---------- značka (Business) ---------- */

const brandingInitial: BrandingState = { error: null, saved: false };

function BrandingSection({ data }: { data: SettingsData }) {
  const t = useTranslations("branding");
  const to = useO();
  const [state, action, pending] = useActionState(saveBrandingAction, brandingInitial);
  const b = data.branding;
  const [accent, setAccent] = useState(b?.accent ?? "");
  const [text, setText] = useState(b?.welcomeText ?? "");
  const validAccent = /^#?[0-9a-fA-F]{6}$/.test(accent.trim());

  if (!data.brandingUnlocked || !b) return <Locked title={t("locked.title")} text={t("locked.text")} cta={t("locked.upgrade")} />;

  return (
    <Card>
      <form action={action} className={o.stack}>
        <div className={o.cardHead} style={{ marginBottom: 0 }}>
          <h2 className={o.h2}>{t("title")}</h2>
          <Badge tone="accent">{t("badge")}</Badge>
        </div>
        <p className={o.sub}>{t("subtitle")}</p>
        <TextField label={t("brandName")} name="brand_name" defaultValue={b.brandName} placeholder={t("brandNamePlaceholder")} maxLength={BRAND_NAME_MAX} hint={t("brandNameHint", { max: BRAND_NAME_MAX })} />
        <TextField
          label={t("accent")}
          name="accent"
          value={accent}
          onChange={(e) => setAccent(e.target.value)}
          placeholder="#c2553a"
          maxLength={7}
          hint={t("accentHint")}
          end={<span aria-hidden="true" style={{ width: 28, height: 28, borderRadius: 8, border: "1px solid var(--line)", background: validAccent ? (accent.startsWith("#") ? accent : `#${accent}`) : "var(--raised)" }} />}
        />
        <Textarea label={t("welcome")} name="welcome_text" value={text} onChange={(e) => setText(e.target.value)} placeholder={t("welcomePlaceholder")} maxLength={WELCOME_TEXT_MAX} hint={t("welcomeHint", { max: WELCOME_TEXT_MAX })} />
        <div>
          <p className={o.h3}>{t("logo")}</p>
          {b.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- verejná URL z úložiska značky
            <img src={b.logoUrl} alt="" height={48} style={{ height: 48, width: "auto", marginTop: 8, borderRadius: 8 }} />
          ) : (
            <p className={o.muted}>{t("noFile")}</p>
          )}
          <p className={o.muted} style={{ marginTop: 8 }}>
            {to("settings.logoElsewhere")}{" "}
            <a href="/dashboard/nastavenia?sekcia=znacka" className={o.link}>
              {to("settings.openOriginal")}
            </a>
          </p>
        </div>
        {b.invitePath && (
          <p className={o.muted}>
            {t("invite.title")}: <span className={o.num}>{b.invitePath}</span>
          </p>
        )}
        <div className={o.actions}>
          <Button type="submit" size="sm" busy={pending}>
            {pending ? t("saving") : t("save")}
          </Button>
          {state.saved && !state.error && (
            <span className={o.ok} role="status">
              {t("saved")}
            </span>
          )}
          {state.error && (
            <span className={o.err} role="alert">
              {state.error}
            </span>
          )}
        </div>
      </form>
    </Card>
  );
}

/* ---------- verejná stránka ---------- */

const pageInitial: PublicPageState = { error: null, saved: false };

function PageSection({ data }: { data: SettingsData }) {
  const t = useTranslations("publicPage.settings");
  const to = useO();
  const href = useHref();
  const router = useRouter();
  const preview = useIsPreview();
  const p = data.page;
  const [state, action, pending] = useActionState(savePublicPageAction, pageInitial);
  const [handle, setHandle] = useState(p?.handle ?? "");
  const [headline, setHeadline] = useState(p?.headline ?? "");
  const [bio, setBio] = useState(p?.bio ?? "");
  const [location, setLocation] = useState(p?.location ?? "");
  const [online, setOnline] = useState(p?.online ?? false);
  const [specs, setSpecs] = useState((p?.specializations ?? []).join(", "));
  const [socials, setSocials] = useState<Record<string, string>>({ ...(p?.socials ?? {}) });
  const [services, setServices] = useState(p?.services ?? []);
  const [published, setPublished] = useState(p?.published ?? false);
  const [pubErr, setPubErr] = useState<string | null>(null);
  const [pubPending, startPub] = useTransition();

  if (!data.pageUnlocked || !p) return <Locked title={t("locked.title")} text={t("locked.text")} cta={t("locked.upgrade")} />;

  const payload = JSON.stringify({
    handle,
    headline,
    bio,
    location,
    online,
    specializations: specs.split(","),
    socials,
    services,
    // referencie sa v tejto verzii needitujú — posielajú sa nezmenené, aby sa neprepísali
    testimonials: p.testimonials,
  });
  const setSvc = (i: number, patch: Partial<(typeof services)[number]>) => setServices((prev) => prev.map((s, idx) => (idx === i ? { ...s, ...patch } : patch.featured ? { ...s, featured: false } : s)));
  const savedHandle = p.saved ? p.handle : null;

  return (
    <div className={o.stack}>
      <Card>
        <div className={o.cardHead} style={{ marginBottom: 8 }}>
          <h2 className={o.h2}>{t("title")}</h2>
          <Badge tone={published ? "moss" : "neutral"}>{published ? t("stateLive") : t("stateDraft")}</Badge>
        </div>
        <p className={o.sub}>{t("subtitle")}</p>
        {savedHandle && (
          <div className={o.actions} style={{ marginTop: 16 }}>
            <ButtonLink variant="secondary" size="sm" href={buildTrainerPublicUrl(savedHandle, data.publicBase.subdomainBase, data.publicBase.siteOrigin)} target="_blank" rel="noopener noreferrer">
              <ExternalIcon size={16} />
              {t("view")}
            </ButtonLink>
            <ButtonLink variant="secondary" size="sm" href="/dashboard/nastavenia/stranka-nahlad" target="_blank">
              {t("preview")}
            </ButtonLink>
            <ButtonLink variant="ghost" size="sm" href={href("/novy/trener/zaujemcovia")}>
              {t("leadsLink")}
            </ButtonLink>
          </div>
        )}
        {savedHandle && (
          <div className={o.stack} style={{ marginTop: 16 }}>
            <p className={o.muted}>{published ? t("activeHint") : t("inactiveHint")}</p>
            <div>
              <Button
                variant={published ? "secondary" : "primary"}
                size="sm"
                busy={pubPending}
                onClick={() =>
                  startPub(async () => {
                    setPubErr(null);
                    const res = await setPagePublishedAction(!published);
                    if (res.error) return setPubErr(res.error);
                    setPublished(!published);
                    router.refresh();
                  })
                }
              >
                {published ? t("deactivate") : t("activate")}
              </Button>
              {pubErr && (
                <p className={o.err} role="alert">
                  {pubErr}
                </p>
              )}
            </div>
          </div>
        )}
        {!savedHandle && <p className={o.muted} style={{ marginTop: 12 }}>{t("activateSaveFirst")}</p>}
      </Card>

      {p.loadFailed && <p className={`${o.notice} ${o.noticeError}`}>{t("loadFailed")}</p>}

      <Card>
        <form action={action} className={o.stack}>
          <input type="hidden" name="payload" value={payload} />
          <TextField
            label={t("handle")}
            value={handle}
            onChange={(e) => setHandle(normalizeHandle(e.target.value))}
            placeholder={t("handlePlaceholder")}
            maxLength={HANDLE_MAX}
            hint={t("handleHint")}
            end={<span className={o.muted}>{t("handlePrefix")}</span>}
            style={{ paddingRight: 130 }}
          />
          <TextField label={t("headline")} value={headline} onChange={(e) => setHeadline(e.target.value)} placeholder={t("headlinePlaceholder")} maxLength={LIMITS.headline} hint={t("headlineHint", { max: LIMITS.headline })} />
          <Textarea label={t("bio")} value={bio} onChange={(e) => setBio(e.target.value)} placeholder={t("bioPlaceholder")} maxLength={LIMITS.bio} rows={5} hint={t("bioHint", { max: LIMITS.bio })} />
          <div className={`${o.fieldGrid} ${o.fieldGrid2}`}>
            <TextField label={t("location")} value={location} onChange={(e) => setLocation(e.target.value)} placeholder={t("locationPlaceholder")} maxLength={LIMITS.location} />
            <TextField label={t("specializations")} value={specs} onChange={(e) => setSpecs(e.target.value)} placeholder={t("specializationsPlaceholder")} hint={t("specializationsHint", { max: LIMITS.specializations })} />
          </div>
          <Checkbox checked={online} onChange={(e) => setOnline(e.target.checked)}>
            {t("online")}
          </Checkbox>

          <div>
            <h3 className={o.h3}>{t("socials")}</h3>
            <p className={o.muted} style={{ marginBottom: 8 }}>
              {t("socialsHint")}
            </p>
            <div className={`${o.fieldGrid} ${o.fieldGrid2}`}>
              {SOCIAL_KINDS.map((k) => (
                <TextField key={k} label={k} value={socials[k] ?? ""} onChange={(e) => setSocials((s) => ({ ...s, [k]: e.target.value }))} placeholder="https://" inputMode="url" />
              ))}
            </div>
          </div>

          <div className={o.stack}>
            <div className={o.cardHead} style={{ marginBottom: 0 }}>
              <div>
                <h3 className={o.h3}>{t("servicesTitle")}</h3>
                <p className={o.muted}>{t("servicesHint", { max: LIMITS.services })}</p>
              </div>
              <Button variant="secondary" size="sm" onClick={() => setServices((s) => [...s, { name: "", description: "", priceText: "", featured: false }])} disabled={services.length >= LIMITS.services}>
                {t("addService")}
              </Button>
            </div>
            {services.map((s, i) => (
              <div key={i} className={o.stack} style={{ padding: 16, borderRadius: 12, background: "var(--raised)" }}>
                <div className={`${o.fieldGrid} ${o.fieldGrid2}`}>
                  <TextField label={t("serviceName")} value={s.name} onChange={(e) => setSvc(i, { name: e.target.value })} placeholder={t("serviceNamePlaceholder")} maxLength={LIMITS.serviceName} />
                  <TextField label={t("servicePrice")} value={s.priceText} onChange={(e) => setSvc(i, { priceText: e.target.value })} placeholder={t("servicePricePlaceholder")} maxLength={LIMITS.servicePrice} />
                </div>
                <Textarea label={t("serviceDesc")} value={s.description} onChange={(e) => setSvc(i, { description: e.target.value })} maxLength={LIMITS.serviceDesc} hint={t("serviceDescHint")} rows={3} />
                <div className={o.actions} style={{ justifyContent: "space-between" }}>
                  <Checkbox checked={s.featured} onChange={(e) => setSvc(i, { featured: e.target.checked })}>
                    {t("serviceFeatured")}
                  </Checkbox>
                  <Button variant="ghost" size="sm" onClick={() => setServices((prev) => prev.filter((_, idx) => idx !== i))} aria-label={t("removeService", { n: i + 1 })}>
                    <TrashIcon size={16} />
                  </Button>
                </div>
              </div>
            ))}
          </div>

          {p.testimonials.length > 0 && <p className={o.muted}>{to("settings.testimonialsKept", { count: p.testimonials.length })}</p>}
          <p className={o.muted}>
            {to("settings.pageLookElsewhere")}{" "}
            <a href="/dashboard/nastavenia?sekcia=stranka" className={o.link}>
              {to("settings.openOriginal")}
            </a>
          </p>

          <div className={o.actions}>
            <Button type="submit" size="sm" busy={pending} disabled={p.loadFailed || preview}>
              {pending ? t("saving") : t("save")}
            </Button>
            {state.saved && !state.error && (
              <span className={o.ok} role="status">
                {t("saved")}
              </span>
            )}
            {state.error && (
              <span className={o.err} role="alert">
                {state.error}
              </span>
            )}
          </div>
        </form>
      </Card>
    </div>
  );
}

/* ---------- predplatné (odkazy + AI náklady) ---------- */

const usd = (v: number) => `$${v.toFixed(v < 1 ? 3 : 2)}`;

function BillingSection({ data }: { data: SettingsData }) {
  const t = useTranslations("settings");
  const to = useO();
  const href = useHref();
  const u = data.aiUsage;
  return (
    <div className={o.stack}>
      <Card>
        <h2 className={o.h2} style={{ marginBottom: 4 }}>
          {t("billing")}
        </h2>
        <p className={o.sub} style={{ marginBottom: 16 }}>
          {t("billingHint")}
        </p>
        <ButtonLink href={href("/novy/trener/predplatne")} variant="secondary" size="sm">
          {t("billingOpen")}
        </ButtonLink>
      </Card>
      <Card>
        <h2 className={o.h2} style={{ marginBottom: 12 }}>
          {t("aiCosts")}
        </h2>
        {u ? (
          <>
            <div className={o.kv}>
              <span className={o.kvLabel}>{t("today")}</span>
              <span className={o.kvValue}>
                {t("aiRequests", { count: u.todayCount })} · ~{usd(u.todayCostUsd)}
              </span>
            </div>
            <div className={o.kv}>
              <span className={o.kvLabel}>{t("last7Days")}</span>
              <span className={o.kvValue}>
                {t("aiRequests", { count: u.weekCount })} · ~{usd(u.weekCostUsd)}
              </span>
            </div>
            <p className={o.muted} style={{ marginTop: 12 }}>
              {t("aiCostsHint")}
            </p>
          </>
        ) : (
          <p className={o.sub}>{t("aiNone")}</p>
        )}
      </Card>
      <Card pad={0}>
        <ul className={o.list}>
          {[
            { to: "/novy/trener/zaujemcovia", label: t("tabs.leads"), meta: String(data.leadsCount) },
            { to: "/novy/trener/vyzvy", label: to("nav.vyzvy"), meta: "" },
            { to: "/novy/trener/analytika", label: to("nav.analytika"), meta: "" },
          ].map((l) => (
            <li key={l.to}>
              <PLink to={l.to} className={o.listRow}>
                <span className={o.rowMain}>
                  <span className={o.rowTitle}>{l.label}</span>
                </span>
                <span className={o.rowEnd}>
                  {l.meta && <span className={o.num}>{l.meta}</span>}
                  <Icon name="chevronRight" size={18} />
                </span>
              </PLink>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

/* ---------- aplikácia ---------- */

function AppSection() {
  const t = useTranslations("settings");
  const tl = useTranslations("language");
  const locale = useLocale();
  const router = useRouter();
  const [value, setValue] = useState<Locale>(locale as Locale);
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState(false);

  const change = (next: string) => {
    if (!isLocale(next) || next === value) return;
    setValue(next);
    setFailed(false);
    start(async () => {
      const res = await setLocaleAction(next);
      if (res.signedIn && !res.savedToAccount && !res.accountUnsupported) setFailed(true);
      router.refresh();
    });
  };

  return (
    <div className={o.stack}>
      <Card>
        <h2 className={o.h2} style={{ marginBottom: 12 }}>
          {t("appearance")}
        </h2>
        <ThemeSwitch />
        <p className={o.muted} style={{ marginTop: 12 }}>
          {t("appearanceHint")}
        </p>
      </Card>
      <Card>
        <h2 className={o.h2} style={{ marginBottom: 12 }}>
          {tl("title")}
        </h2>
        <Select label={tl("label")} value={value} onChange={(e) => change(e.target.value)} disabled={pending}>
          {LOCALES.map((l) => (
            <option key={l} value={l} lang={l}>
              {LOCALE_NAME[l]}
            </option>
          ))}
        </Select>
        {failed && (
          <p className={o.err} role="alert" style={{ marginTop: 8 }}>
            {tl("saveFailed")}
          </p>
        )}
        <p className={o.muted} style={{ marginTop: 12 }}>
          {tl("hint")}
        </p>
      </Card>
    </div>
  );
}
