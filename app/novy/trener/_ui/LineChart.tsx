"use client";

import { useEffect, useRef, useState } from "react";
import s from "./ui.module.css";

export type Point = { x: number; y: number; label: string };

/**
 * Čiarový graf trendu (jedna séria, akcent, tlmená mriežka). Šírku meria z kontajnera, takže text
 * má vždy skutočnú veľkosť. `x` = čas v ms; os X ukazuje prvý a posledný dátum, os Y min/max.
 */
export function LineChart({ points, unit, height = 180, ariaLabel, formatX }: { points: Point[]; unit: string; height?: number; ariaLabel: string; formatX: (x: number) => string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const padL = 40;
  const padR = 12;
  const padT = 10;
  const padB = 24;
  const innerW = Math.max(0, w - padL - padR);
  const innerH = height - padT - padB;

  let body = null;
  if (w > 0 && points.length > 0) {
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    let minY = Math.min(...ys);
    let maxY = Math.max(...ys);
    if (maxY - minY < 1) {
      minY -= 1;
      maxY += 1;
    }
    const pad = (maxY - minY) * 0.1;
    minY -= pad;
    maxY += pad;
    const sx = (x: number) => padL + (maxX === minX ? innerW / 2 : ((x - minX) / (maxX - minX)) * innerW);
    const sy = (y: number) => padT + innerH - ((y - minY) / (maxY - minY)) * innerH;
    const path = points.map((p, i) => `${i ? "L" : "M"}${sx(p.x).toFixed(1)} ${sy(p.y).toFixed(1)}`).join(" ");
    const grid = [maxY, (maxY + minY) / 2, minY];
    body = (
      <svg className={s.chart} width={w} height={height} role="img" aria-label={ariaLabel}>
        {grid.map((g) => (
          <g key={g}>
            <line className={s.gridLine} x1={padL} x2={w - padR} y1={sy(g)} y2={sy(g)} />
            <text className={s.axis} x={padL - 8} y={sy(g) + 4} textAnchor="end">
              {Math.round(g * 10) / 10}
            </text>
          </g>
        ))}
        {points.length > 1 && <path className={s.line} d={path} />}
        {points.map((p) => (
          <circle key={p.x} className={s.point} cx={sx(p.x)} cy={sy(p.y)} r={3.5}>
            <title>{`${p.label}: ${p.y} ${unit}`}</title>
          </circle>
        ))}
        <text className={s.axis} x={padL} y={height - 4} textAnchor="start">
          {formatX(minX)}
        </text>
        {maxX !== minX && (
          <text className={s.axis} x={w - padR} y={height - 4} textAnchor="end">
            {formatX(maxX)}
          </text>
        )}
      </svg>
    );
  }
  return (
    <div ref={ref} style={{ height }}>
      {body}
    </div>
  );
}
