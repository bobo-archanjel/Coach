// i18n-ignore-file: dev ukážka obalu klienta (len mimo produkcie)
import { notFound } from "next/navigation";
import { Badge, Button, Card, PageHeader, Ticks } from "../../ui";
import { ClientShell } from "../../ui/shell";

/** Dev-only náhľad ClientShell — v produkcii 404. */
export default function UkazkaKlient() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <ClientShell active="dnes" userName="Ján Novák" badges={{ spravy: 2 }}>
      <PageHeader meta="Utorok 9. decembra" title="Dnes" actions={<Badge tone="moss">Séria 6 dní</Badge>} />
      <Card style={{ marginTop: 20 }}>
        <p style={{ fontSize: 13, color: "var(--text-3)" }}>Tréning · deň 2 zo 4</p>
        <p style={{ fontSize: 20, fontWeight: 500, marginTop: 4 }}>Horná časť tela</p>
        <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 16 }}>
          <Ticks fill total={18} done={7} />
          <span style={{ fontSize: 13, color: "var(--text-2)" }}>7 z 18</span>
        </div>
        <div style={{ marginTop: 16 }}>
          <Button block>Pokračovať v tréningu</Button>
        </div>
      </Card>
    </ClientShell>
  );
}
