"use client";

import { useRouter } from "next/navigation";
import { GlassButton, Icon } from "../../ui";
import { useHref } from "../_i18n-ostatne";

/** Plávajúci návrat nad fotkou receptu — sklo len na ovládači, fotka ostáva obsahom. */
export function FloatBack({ href, label }: { href: string; label: string }) {
  const h = useHref();
  const router = useRouter();
  return (
    <GlassButton aria-label={label} title={label} onClick={() => router.push(h(href))}>
      <Icon name="chevronLeft" size={20} />
    </GlassButton>
  );
}
