import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { createClient, getMyClient } from "@/lib/supabase/server";
import { getUser } from "../../../safeUser";
import { getUserLocale } from "@/lib/i18n/server";
import { intlLocale } from "@/lib/i18n/locales";
import { canonicalBadgeId, displayAmount } from "@/lib/gamification/badges";
import { loadGalleryData } from "@/lib/gamification/server";
import { todayIso } from "@/lib/reports/period";
import { ClientShell } from "../../../ui/shell";
import { isPreviewOn, loadKlientFrame } from "../../server";
import { UspechyView, type UspechyVM } from "./UspechyView";

const PREVIEW_VM: UspechyVM = {
  levelLine: "Úroveň 4: Pravidelný",
  xpLine: "620 XP",
  percent: 45,
  toNext: "Ešte 180 XP do úrovne 5",
  badges: [
    { id: "a", name: "Prvý tréning", desc: "Dokonči svoj prvý tréning.", earned: true, meta: "Získaný 3. 9. 2026", progress: null },
    { id: "b", name: "Desať tréningov", desc: "Dokonči 10 tréningov.", earned: false, meta: "", progress: { value: 7, goal: 10, text: "7 z 10" } },
    { id: "c", name: "Prvé meranie", desc: "Zapíš prvé meranie váhy.", earned: true, meta: "Získaný 5. 9. 2026", progress: null },
  ],
  records: [{ name: "Tlak na lavičke", best: "80 kg × 5", last: "Naposledy 12. 11." }],
};

export default async function UspechyPage({ searchParams }: { searchParams: Promise<{ preview?: string }> }) {
  const { preview } = await searchParams;
  const [frame, vm] = await Promise.all([loadKlientFrame(preview), loadVm(preview)]);
  return (
    <ClientShell active="profil" userName={frame.userName} badges={frame.badges}>
      <UspechyView vm={vm} />
    </ClientShell>
  );
}

async function loadVm(preview: string | undefined): Promise<UspechyVM | null> {
  let vm: UspechyVM | null = null;
  if (isPreviewOn(preview)) vm = PREVIEW_VM;
  else {
    const {
      data: { user },
    } = await getUser();
    if (!user) redirect("/novy/prihlasenie");
    const { data: client } = await getMyClient(user.id);
    if (client) {
      const [t, locale] = await Promise.all([getTranslations("gamification"), getUserLocale()]);
      const data = await loadGalleryData(await createClient(), { clientId: client.id, activePlanId: client.active_plan_id ?? null }, todayIso());
      if (!data) redirect("/novy/klient/profil");
      const dl = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(intlLocale(locale), { day: "numeric", month: "numeric", year: "numeric", timeZone: "UTC" });
      const { detail } = data;
      vm = {
        levelLine: t("levelDetail.detail", { n: detail.n, title: t(`levelTitles.${detail.n}` as never) }),
        xpLine: t("level.xp", { xp: detail.xp }),
        percent: Math.round(detail.fraction * 100),
        toNext: detail.nextN != null && detail.toNext != null ? t("levelDetail.toNext", { count: detail.toNext, n: detail.nextN }) : t("level.max"),
        badges: data.badges.map((b) => {
          const prog = b.progress;
          const tons = prog?.unit === "tons";
          const val = prog ? (tons ? displayAmount("tons", prog.value) : prog.value) : 0;
          const goal = prog ? (tons ? displayAmount("tons", prog.goal) : prog.goal) : 0;
          return {
            id: b.id,
            name: b.revealed ? t(`badges.${canonicalBadgeId(b.id)}.name` as never) : t("hidden.name"),
            desc: b.revealed ? t(`badges.${canonicalBadgeId(b.id)}.desc` as never) : t("hidden.desc"),
            earned: b.earned,
            meta: b.earned && b.earnedOn ? (b.backfilled ? t("gallery.fromHistory") : t("gallery.earnedOn", { date: dl(b.earnedOn) })) : "",
            progress: prog && !b.earned ? { value: prog.value, goal: prog.goal, text: tons ? t("next.progressTons", { value: val, goal }) : t("next.progress", { value: val, goal }) } : null,
          };
        }),
        records: data.records.map((r) => ({ name: r.exerciseName, best: t("records.best", { weight: r.bestWeightKg, reps: r.bestWeightReps }), last: t("records.last", { date: dl(r.lastOn) }) })),
      };
    }
  }
  return vm;
}
