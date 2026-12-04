import { Card } from "../../ui";
import s from "./ui.module.css";

/** Karta s jedným číslom: popis, hodnota, podpis (voliteľne so zafarbením trendu). */
export function Stat({ label, value, sub, trend }: { label: string; value: string; sub?: string; trend?: "up" | "down" | null }) {
  return (
    <Card pad={16} className={s.statCard}>
      <div className={s.stat}>
        <span className={s.statLabel}>{label}</span>
        <b className={s.statValue}>{value}</b>
        {sub && <span className={`${s.statSub} ${trend === "up" ? s.statUp : trend === "down" ? s.statDown : ""}`}>{sub}</span>}
      </div>
    </Card>
  );
}
