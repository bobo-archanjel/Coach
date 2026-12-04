import { cookies } from "next/headers";
import { getPortalData, getPortalFoodDiary } from "@/lib/portal/data";
import { previewResult } from "@/app/portal/preview";
import { previewResult as previewDiary } from "@/app/portal/dennik/preview";
import { HIDDEN_APPOINTMENT_COOKIE } from "@/lib/portal/appointmentNotice";
import { getUserLocale } from "@/lib/i18n/server";
import { ClientShell } from "../../ui/shell";
import { isPreviewOn, loadKlientFrame } from "../server";
import { DnesView } from "./DnesView";
import { diaryGlance, gamView, loadMissionsAndChallenges } from "./server";
import { DnesState } from "./DnesState";

export default async function DnesPage({ searchParams }: { searchParams: Promise<{ preview?: string }> }) {
  const { preview } = await searchParams;
  const isPreview = isPreviewOn(preview);
  // všetko, čo spolu nezávisí, ide súbežne (predtým ~6 dopytov za sebou)
  const [frame, locale, jar] = await Promise.all([loadKlientFrame(preview), getUserLocale(), cookies()]);
  const [result, diaryRes, extra] = await Promise.all([
    Promise.resolve((preview && previewResult(preview)) || getPortalData()),
    isPreview ? Promise.resolve(previewDiary("ok")) : getPortalFoodDiary(),
    isPreview ? Promise.resolve({ missions: [], challenges: [] }) : loadMissionsAndChallenges(locale),
  ]);

  let body: React.ReactNode;
  if (result.state !== "ok") {
    body = <DnesState state={result.state} firstName={result.state === "unlinked" ? result.firstName : null} />;
  } else {
    const diary = diaryRes?.state === "ok" ? diaryGlance(diaryRes.data) : null;
    const gam = result.data.gamification ? await gamView(result.data.gamification, result.data.freezes?.available ?? null) : null;
    const hidden = decodeURIComponent(jar.get(HIDDEN_APPOINTMENT_COOKIE)?.value ?? "");
    body = (
      <DnesView
        data={result.data}
        diary={diary}
        gam={gam}
        missions={extra.missions}
        challenges={extra.challenges}
        preview={isPreviewOn(preview)}
        hiddenAppointmentId={hidden}
        userName={frame.userName}
        aiKoucVisible={frame.aiKoucVisible}
      />
    );
  }
  return (
    <ClientShell active="dnes" userName={frame.userName} badges={frame.badges}>
      {body}
    </ClientShell>
  );
}
