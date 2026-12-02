"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useState } from "react";

/* Chart tokens (validated reference palette, light mode). Status steps are reserved for state;
   categorical slot 1 (blue) carries single-series magnitude. */
export const CHART = {
  series1: "#257de0",
  good: "#0aac23",
  warning: "#fbb315",
  serious: "#f18a59",
  critical: "#dc3c3d",
  neutral: "#c2c2c2",
  pending: "#84b9f3",
};

export type Part = { key: string; label: string; value: number; color: string; ink?: "light" | "dark"; href?: string };

type TooltipState = { x: number; y: number; title: string; lines: string[] } | null;

/** "1 case", "3 cases": units are given in the plural. */
const count = (n: number, unit: string) => `${n} ${n === 1 ? unit.replace(/s$/, "") : unit}`;

function Tooltip({ state }: { state: TooltipState }) {
  if (!state) return null;
  return (
    <div className="chartTooltip" style={{ left: state.x, top: state.y }} role="presentation">
      <strong>{state.title}</strong>
      {state.lines.map((line) => <span key={line}>{line}</span>)}
    </div>
  );
}

function useTooltip() {
  const [tip, setTip] = useState<TooltipState>(null);
  const show = (event: React.MouseEvent | React.FocusEvent, title: string, lines: string[]) => {
    const host = (event.currentTarget as HTMLElement).closest(".chartHost") as HTMLElement | null;
    if (!host) return;
    const hostBox = host.getBoundingClientRect();
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    setTip({ x: box.left - hostBox.left + box.width / 2, y: box.top - hostBox.top, title, lines });
  };
  return { tip, show, hide: () => setTip(null) };
}

/** Wraps a chart with a Chart / Table switch so every value is reachable without color or hover. */
export function ChartFrame({ chart, table }: { chart: ReactNode; table: { head: string[]; rows: (string | number)[][] } }) {
  const [view, setView] = useState<"chart" | "table">("chart");
  return (
    <div className="chartFrame">
      <div className="segmented small" role="tablist" aria-label="Display as">
        <button role="tab" aria-selected={view === "chart"} className={view === "chart" ? "on" : ""} onClick={() => setView("chart")}>Chart</button>
        <button role="tab" aria-selected={view === "table"} className={view === "table" ? "on" : ""} onClick={() => setView("table")}>Table</button>
      </div>
      {view === "chart" ? chart : (
        <table className="dataTable compact">
          <thead><tr>{table.head.map((h, i) => <th key={h} className={i > 0 ? "num" : ""}>{h}</th>)}</tr></thead>
          <tbody>{table.rows.map((row) => <tr key={String(row[0])}>{row.map((cell, i) => <td key={i} className={i > 0 ? "num" : ""}>{cell}</td>)}</tr>)}</tbody>
        </table>
      )}
    </div>
  );
}

/** Tall segmented bar: one whole split into parts, with legend. */
export function SegmentedBar({ parts, unit = "cases" }: { parts: Part[]; unit?: string }) {
  const { tip, show, hide } = useTooltip();
  const total = parts.reduce((sum, p) => sum + p.value, 0);
  const visible = parts.filter((p) => p.value > 0);
  const label = visible.map((p) => `${p.label}: ${p.value}`).join(", ");
  return (
    <div className="chartHost">
      {total === 0 ? (
        <div className="segBar empty" aria-label={`No ${unit} yet`} />
      ) : (
        <div className="segBar" role="img" aria-label={`${total} ${unit}. ${label}`}>
          {visible.map((p) => {
            const share = p.value / total;
            const lines = [count(p.value, unit), `${Math.round(share * 100)}% of total`];
            return (
              <div
                key={p.key}
                className="segPart"
                tabIndex={0}
                style={{ flexGrow: p.value, background: p.color, color: p.ink === "dark" ? "#0b0b0b" : "#ffffff" }}
                onMouseEnter={(e) => show(e, p.label, lines)}
                onMouseLeave={hide}
                onFocus={(e) => show(e, p.label, lines)}
                onBlur={hide}
              >
                {share >= 0.09 && <span>{p.value}</span>}
              </div>
            );
          })}
        </div>
      )}
      <ul className="legend">
        {parts.map((p) => (
          <li key={p.key}>
            <span className="swatch" style={{ background: p.color }} aria-hidden />
            {p.href ? <Link href={p.href}>{p.label}</Link> : <span>{p.label}</span>}
            <span className="legendValue">{p.value}</span>
          </li>
        ))}
      </ul>
      <Tooltip state={tip} />
    </div>
  );
}

/** Horizontal ranked bars, single series. Value at the bar tip. */
export function BarList({ rows, max }: { rows: { key: string; label: ReactNode; sublabel?: string; value: number; hint?: string; href?: string }[]; max?: number }) {
  const { tip, show, hide } = useTooltip();
  const top = max ?? Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="chartHost">
      <ul className="barList">
        {rows.map((row) => {
          const content = (
            <>
              <span className="barLabel">
                <span className="barLabelMain">{row.label}</span>
                {row.sublabel && <span className="barLabelSub">{row.sublabel}</span>}
              </span>
              <span className="barTrack">
                <span className="barFill" style={{ width: `${(row.value / top) * 100}%`, background: CHART.series1 }} />
                <span className="barValue">{row.value}</span>
              </span>
            </>
          );
          const lines = [`${row.value} case${row.value === 1 ? "" : "s"} flagged`, ...(row.hint ? [row.hint] : [])];
          return (
            <li key={row.key} onMouseEnter={(e) => show(e, row.sublabel ?? row.key, lines)} onMouseLeave={hide}>
              {row.href ? <Link href={row.href} className="barRow">{content}</Link> : <div className="barRow">{content}</div>}
            </li>
          );
        })}
      </ul>
      <Tooltip state={tip} />
    </div>
  );
}

function niceMax(value: number): number {
  if (value <= 4) return 4;
  const step = Math.pow(10, Math.floor(Math.log10(value)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * step >= value) return m * step;
  return 10 * step;
}

/** Vertical columns over time (single series), baseline-anchored, with hover tooltips. */
export function ColumnChart({ points, unit = "submissions" }: { points: { key: string; label: string; full: string; value: number }[]; unit?: string }) {
  const { tip, show, hide } = useTooltip();
  const top = niceMax(Math.max(0, ...points.map((p) => p.value)));
  const ticks = [0, top / 2, top];
  const peak = points.reduce((best, p, i) => (p.value > points[best].value ? i : best), 0);
  return (
    <div className="chartHost">
      <div className="colChart" role="img" aria-label={`${unit} per day: ` + points.map((p) => `${p.full} ${p.value}`).join(", ")}>
        <div className="colAxis" aria-hidden>
          {[...ticks].reverse().map((t) => <span key={t}>{Number.isInteger(t) ? t : t.toFixed(1)}</span>)}
        </div>
        <div className="colPlot">
          {ticks.map((t) => <span key={t} className="gridline" style={{ bottom: `${(t / top) * 100}%` }} aria-hidden />)}
          <div className="colBars">
            {points.map((p, i) => (
              <div
                key={p.key}
                className="colSlot"
                tabIndex={0}
                onMouseEnter={(e) => show(e, p.full, [count(p.value, unit)])}
                onMouseLeave={hide}
                onFocus={(e) => show(e, p.full, [count(p.value, unit)])}
                onBlur={hide}
              >
                <div className="colBar" style={{ height: `${(p.value / top) * 100}%`, background: CHART.series1 }}>
                  {i === peak && p.value > 0 && <span className="colValue">{p.value}</span>}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="colLabels" aria-hidden>
        {points.map((p, i) => <span key={p.key}>{i % 2 === points.length % 2 ? "" : p.label}</span>)}
      </div>
      <Tooltip state={tip} />
    </div>
  );
}
