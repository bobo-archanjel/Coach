// i18n-ignore-file: dev ukážka obalu trénera (len mimo produkcie)
import { notFound } from "next/navigation";
import { Button, Card, PageHeader } from "../../ui";
import { TrainerShell } from "../../ui/shell";

/** Dev-only náhľad TrainerShell — v produkcii 404. */
export default function UkazkaTrener() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <TrainerShell active="prehlad" userName="Mária Trénerová" counts={{ klienti: 7, spravy: 5 }} plan={{ name: "Starter 10", used: 7, limit: 10 }}>
      <PageHeader meta="Týždeň 8.–14. decembra" title="Prehľad" actions={<Button size="sm">Nový tréningový plán</Button>} />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 16, marginTop: 24 }}>
        {[["Aktívni klienti", "7"], ["Splnené tréningy", "23 z 31"], ["Neprečítané správy", "5"]].map(([k, v]) => (
          <Card key={k}>
            <small style={{ color: "var(--text-2)" }}>{k}</small>
            <b style={{ display: "block", fontSize: 30, fontWeight: 500, marginTop: 8, fontVariantNumeric: "tabular-nums" }}>{v}</b>
          </Card>
        ))}
      </div>
    </TrainerShell>
  );
}
