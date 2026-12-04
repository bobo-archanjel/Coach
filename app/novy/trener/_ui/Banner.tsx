import Link from "next/link";
import s from "./ui.module.css";

/** Pruh nad obsahom (stav predplatného). `tone`: warn = jantárový, alert = akcentový. */
export function Banner({ tone, title, text, cta, href }: { tone: "warn" | "alert"; title: string; text: string; cta: string; href: string }) {
  return (
    <div className={`${s.banner} ${tone === "alert" ? s.bannerAlert : ""}`} role="status" data-testid="billing-banner" data-tone={tone}>
      <div className={s.bannerText}>
        <strong>{title}</strong>
        <span>{text}</span>
      </div>
      <Link href={href} className={s.bannerCta}>
        {cta}
      </Link>
    </div>
  );
}
