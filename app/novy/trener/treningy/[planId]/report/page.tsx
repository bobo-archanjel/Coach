import { TrScope } from "../../_i18n-server";
import { loadReport, previewOf } from "../../data";
import { ReportView } from "../../_ui/ReportView";

/** Report plánu (vyhodnotenie + odcvičené dni). Dev náhľad: ?preview=1. */
export default async function ReportPage({ params, searchParams }: { params: Promise<{ planId: string }>; searchParams: Promise<{ preview?: string }> }) {
  const [{ planId }, sp] = await Promise.all([params, searchParams]);
  const data = await loadReport(planId, sp);
  return (
    <TrScope>
      <ReportView data={data} preview={!!previewOf(sp)} />
    </TrScope>
  );
}
