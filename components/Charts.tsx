"use client";
import { useState } from "react";

export const SERIES = { personal: "#00897b", group: "#e07a2e" };

/** Monthly grouped bars (개인 / 그룹) with a hover tooltip per month and a table toggle. */
export function MonthlyBars({ data }: { data: { month: string; personal: number; group: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const max = Math.max(1, ...data.map((d) => Math.max(d.personal, d.group)));
  const ticks = [0, Math.round(max / 2), max];
  const H = 180;
  return (
    <div>
      <div className="row" style={{ gap: 14, marginBottom: 10, fontSize: 13 }}>
        <span className="row" style={{ gap: 6 }}><span style={{ width: 10, height: 10, borderRadius: 2, background: SERIES.personal }} />개인수업</span>
        <span className="row" style={{ gap: 6 }}><span style={{ width: 10, height: 10, borderRadius: 2, background: SERIES.group }} />그룹수업(일)</span>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn small" onClick={() => setTable(!table)}>{table ? "차트로 보기" : "표로 보기"}</button>
      </div>
      {table ? (
        <div className="scroll-x">
          <table className="tbl">
            <thead><tr><th>월</th><th>개인수업</th><th>그룹수업(일)</th></tr></thead>
            <tbody>{data.map((d) => <tr key={d.month}><td>{d.month}</td><td>{d.personal}</td><td>{d.group}</td></tr>)}</tbody>
          </table>
        </div>
      ) : (
        <div style={{ display: "flex", gap: 8 }}>
          <div style={{ display: "flex", flexDirection: "column-reverse", justifyContent: "space-between", height: H, fontSize: 11, color: "var(--muted)", textAlign: "right", minWidth: 22 }}>
            {ticks.map((t) => <span key={t}>{t}</span>)}
          </div>
          <div style={{ flex: 1, minWidth: 0, position: "relative" }}>
            <div style={{ position: "absolute", inset: `0 0 22px 0`, borderBottom: "1px solid var(--line)", backgroundImage: "linear-gradient(var(--line-soft) 1px, transparent 1px)", backgroundSize: `100% ${H / 2}px` }} />
            <div style={{ display: "flex", alignItems: "flex-end", height: H, position: "relative" }}>
              {data.map((d, i) => (
                <div key={d.month} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0}
                  aria-label={`${d.month} 개인 ${d.personal}회, 그룹 ${d.group}일`}
                  style={{ flex: 1, height: "100%", display: "flex", alignItems: "flex-end", justifyContent: "center", gap: 2, position: "relative", background: hover === i ? "rgba(31,35,40,.04)" : "transparent", outline: "none" }}>
                  <div style={{ width: "34%", maxWidth: 16, height: `${(d.personal / max) * 100}%`, background: SERIES.personal, borderRadius: "4px 4px 0 0", minHeight: d.personal ? 2 : 0 }} />
                  <div style={{ width: "34%", maxWidth: 16, height: `${(d.group / max) * 100}%`, background: SERIES.group, borderRadius: "4px 4px 0 0", minHeight: d.group ? 2 : 0 }} />
                  {hover === i && (
                    <div role="tooltip" style={{ position: "absolute", bottom: "100%", left: "50%", transform: `translate(${i > data.length - 3 ? "-90%" : i < 2 ? "-10%" : "-50%"}, -6px)`, background: "var(--ink)", color: "#fff", borderRadius: 8, padding: "6px 10px", fontSize: 12, whiteSpace: "nowrap", zIndex: 2 }}>
                      <strong>{d.month}</strong><br />개인 {d.personal}회 · 그룹 {d.group}일
                    </div>
                  )}
                </div>
              ))}
            </div>
            <div style={{ display: "flex", height: 22, alignItems: "center" }}>
              {data.map((d, i) => (
                <span key={d.month} style={{ flex: 1, textAlign: "center", fontSize: 11, color: "var(--muted)" }}>
                  {i % 2 === (data.length - 1) % 2 ? d.month.slice(2).replace("-", ".") : ""}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Horizontal bars, one series, values labelled at the bar end; hover shows the full label. */
export function HBars({ data, unit, color = SERIES.personal, hrefOf }: { data: { label: string; value: number; sub?: string; href?: string }[]; unit: string; color?: string; hrefOf?: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  if (!data.length) return <div className="muted">이 기간 데이터가 없습니다.</div>;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(70px, 34%) minmax(0, 1fr)", gap: "6px 10px", alignItems: "center", fontSize: 13 }}>
      {data.map((d, i) => {
        const name = hrefOf && d.href ? <a href={d.href} style={{ color: "var(--ink)" }}>{d.label}</a> : d.label;
        return (
          <div key={d.label + i} style={{ display: "contents" }} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            <span title={d.label} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</span>
            <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 22, position: "relative" }}>
              <div style={{ width: `${(d.value / max) * 100}%`, minWidth: 2, height: 12, background: color, borderRadius: "0 4px 4px 0", opacity: hover === null || hover === i ? 1 : 0.55 }} />
              <span style={{ color: "var(--ink-2)", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{d.value}{unit}</span>
              {hover === i && d.sub && (
                <div role="tooltip" style={{ position: "absolute", left: 0, bottom: "100%", background: "var(--ink)", color: "#fff", borderRadius: 8, padding: "5px 9px", fontSize: 12, whiteSpace: "nowrap", zIndex: 2 }}>{d.sub}</div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Seven vertical bars for weekdays, value labelled on top. */
export function WeekdayBars({ data }: { data: { label: string; value: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 10, height: 150, paddingTop: 18 }}>
      {data.map((d) => (
        <div key={d.label} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4, height: "100%", justifyContent: "flex-end" }} title={`${d.label}요일 ${d.value}회`}>
          <span style={{ fontSize: 12, color: "var(--ink-2)" }}>{d.value}</span>
          <div style={{ width: "60%", maxWidth: 28, height: `${(d.value / max) * 100}%`, minHeight: d.value ? 2 : 0, background: SERIES.personal, borderRadius: "4px 4px 0 0" }} />
          <span style={{ fontSize: 12, color: "var(--muted)" }}>{d.label}</span>
        </div>
      ))}
    </div>
  );
}
