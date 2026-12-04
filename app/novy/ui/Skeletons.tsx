import type { ReactNode } from "react";
import { Card, Skeleton } from "./Surface";
import s from "./skeletons.module.css";

/* Stavebnica kostier pre loading.tsx jednotlivých trás. Server komponenty bez stavu — používajú
   Skeleton (pulz, pri prefers-reduced-motion statický) a Card, takže tvary sedia so skutočným obsahom. */

const sk = (width: number | string, height = 14) => <Skeleton width={width} height={height} />;

/** Hlavička stránky (meta riadok + názov 28/600 + akcie). */
export function SkHeader({ meta = true, actions = 0 }: { meta?: boolean; actions?: number }) {
  return (
    <div className={s.head}>
      <div className={`${s.headText} ${meta ? s.headTextMeta : ""}`}>
        {meta && sk(140, 20)}
        <Skeleton width={220} height={32} />
      </div>
      {actions > 0 && (
        <div className={s.pills}>
          {Array.from({ length: actions }, (_, i) => (
            <Skeleton key={i} width={i === 0 ? 120 : 44} height={40} style={{ borderRadius: 12 }} />
          ))}
        </div>
      )}
    </div>
  );
}

export function SkBody({ children }: { children: ReactNode }) {
  return <div className={s.body}>{children}</div>;
}

export function SkStats({ n = 3 }: { n?: number }) {
  return (
    <div className={s.stats}>
      {Array.from({ length: n }, (_, i) => (
        <Card key={i} pad={20}>
          <div className={s.stack}>
            {sk(90, 13)}
            {sk(72, 32)}
            {sk(130, 13)}
          </div>
        </Card>
      ))}
    </div>
  );
}

export function SkChart({ h = 160, title = true }: { h?: number; title?: boolean }) {
  const heights = [55, 80, 40, 95, 65, 30, 70];
  return (
    <Card pad={20}>
      <div className={s.stack}>
        {title && sk(160, 18)}
        <div className={s.chart} style={{ height: h, marginTop: 12 }}>
          {heights.map((x, i) => (
            <Skeleton key={i} width="100%" height={`${x}%`} style={{ borderRadius: 6 }} />
          ))}
        </div>
      </div>
    </Card>
  );
}

/** Karta so zoznamom riadkov (avatar + dva riadky + vpravo údaj). */
export function SkRows({ n = 5, avatar = true, title = false }: { n?: number; avatar?: boolean; title?: boolean }) {
  return (
    <Card pad={0}>
      {title && (
        <div className={s.row}>
          {sk(160, 18)}
        </div>
      )}
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className={s.row}>
          {avatar && <Skeleton width={40} height={40} style={{ borderRadius: "50%", flex: "none" }} />}
          <div className={s.rowText}>
            {sk(i % 2 ? "55%" : "70%", 15)}
            {sk(i % 2 ? "35%" : "45%", 13)}
          </div>
          {sk(48, 14)}
        </div>
      ))}
    </Card>
  );
}

/** Mriežka kariet (recepty, šablóny, klienti). `image` = fotka hore. */
export function SkGrid({ n = 6, image = false, h = 110 }: { n?: number; image?: boolean; h?: number }) {
  return (
    <div className={s.grid}>
      {Array.from({ length: n }, (_, i) => (
        <Card key={i} pad={0}>
          {image && <Skeleton width="100%" height={140} style={{ borderRadius: "16px 16px 0 0" }} />}
          <div className={s.stack} style={{ padding: 16, minHeight: image ? undefined : h }}>
            {sk("70%", 16)}
            {sk("45%", 13)}
            {!image && sk("30%", 13)}
          </div>
        </Card>
      ))}
    </div>
  );
}

export function SkTabs({ n = 3, segmented = false }: { n?: number; segmented?: boolean }) {
  if (segmented)
    return (
      <div className={s.pills}>
        {Array.from({ length: n }, (_, i) => (
          <Skeleton key={i} width={88} height={38} style={{ borderRadius: 12 }} />
        ))}
      </div>
    );
  return (
    <div className={s.tabs}>
      {Array.from({ length: n }, (_, i) => (
        <Skeleton key={i} width={72 + (i % 2) * 16} height={16} />
      ))}
    </div>
  );
}

/** Formulár: popisky + polia. */
export function SkForm({ n = 4 }: { n?: number }) {
  return (
    <Card pad={20}>
      <div className={s.stack} style={{ gap: 20 }}>
        {Array.from({ length: n }, (_, i) => (
          <div key={i} className={s.stack} style={{ gap: 8 }}>
            {sk(110, 14)}
            <Skeleton width="100%" height={48} style={{ borderRadius: 12 }} />
          </div>
        ))}
      </div>
    </Card>
  );
}

export function SkChat() {
  return (
    <div className={s.chat}>
      <SkRows n={5} />
      <Card pad={0} className={s.chatPane}>
        <div className={s.bubbles}>
          <Skeleton width="55%" height={44} style={{ borderRadius: 16 }} />
          <div className={s.bubbleMine}>
            <Skeleton width={220} height={44} style={{ borderRadius: 16 }} />
          </div>
          <Skeleton width="40%" height={44} style={{ borderRadius: 16 }} />
        </div>
      </Card>
    </div>
  );
}

export function SkCalendar() {
  return (
    <Card pad={20}>
      <div className={s.cal}>
        {Array.from({ length: 35 }, (_, i) => (
          <Skeleton key={i} width="100%" height={64} style={{ borderRadius: 10 }} />
        ))}
      </div>
    </Card>
  );
}

/** Pole kariet s obsahom (builder plánu, detail): bloky rôznej výšky. */
export function SkBlocks({ heights = [120, 200, 200] }: { heights?: number[] }) {
  return (
    <>
      {heights.map((h, i) => (
        <Card key={i} pad={20}>
          <div className={s.stack}>
            {sk(150, 18)}
            <Skeleton width="100%" height={h - 60} style={{ borderRadius: 12 }} />
          </div>
        </Card>
      ))}
    </>
  );
}

type Variant = "overview" | "list" | "grid" | "photoGrid" | "form" | "chat" | "calendar" | "detail" | "chart" | "builder" | "today" | "plain";

/**
 * Celá kostra stránky: hlavička + telo podľa variantu. Obal/sidebar ostáva viditeľný (rieši layout/shell),
 * kostra nahrádza len obsah.
 */
export function PageSkeleton({ variant, meta = true, actions = 0, tabs = 0, rows = 5 }: { variant: Variant; meta?: boolean; actions?: number; tabs?: number; rows?: number }) {
  let body: ReactNode;
  switch (variant) {
    case "overview":
      body = (
        <>
          <SkStats />
          <div className={s.mid}>
            <SkChart />
            <SkRows n={4} title />
          </div>
          <SkRows n={4} />
        </>
      );
      break;
    case "list":
      body = <SkRows n={rows} />;
      break;
    case "grid":
      body = <SkGrid />;
      break;
    case "photoGrid":
      body = <SkGrid image n={6} />;
      break;
    case "form":
      body = (
        <>
          <SkForm n={3} />
          <SkForm n={2} />
        </>
      );
      break;
    case "chat":
      body = <SkChat />;
      break;
    case "calendar":
      body = <SkCalendar />;
      break;
    case "detail":
      body = (
        <>
          <SkStats />
          <SkRows n={4} title />
          <SkChart h={140} />
        </>
      );
      break;
    case "chart":
      body = (
        <>
          <SkStats />
          <SkChart h={200} />
          <SkChart h={160} />
        </>
      );
      break;
    case "builder":
      body = <SkBlocks heights={[110, 230, 230]} />;
      break;
    case "today":
      body = (
        <>
          <SkBlocks heights={[150]} />
          <SkBlocks heights={[200]} />
          <SkStats n={2} />
        </>
      );
      break;
    default:
      body = <SkBlocks />;
  }
  return (
    <div className={s.page} aria-busy="true" role="status">
      <SkHeader meta={meta} actions={actions} />
      <SkBody>
        {tabs > 0 && <SkTabs n={tabs} />}
        {body}
      </SkBody>
    </div>
  );
}

/** Fallback pre dynamicky načítané okná (sheet/dialóg) — spodný panel s kostrou. */
export function SheetFallback() {
  return (
    <div className={s.sheetFallback} aria-busy="true" role="status">
      {sk(160, 20)}
      <Skeleton width="100%" height={48} style={{ borderRadius: 12 }} />
      {sk("80%", 16)}
      {sk("60%", 16)}
    </div>
  );
}

/** Fallback pre dynamicky načítaný blok (graf, formulár) — drží výšku, nič sa neposunie. */
export function BlockFallback({ height = 180 }: { height?: number }) {
  return <Skeleton width="100%" height={height} style={{ borderRadius: 12 }} />;
}
