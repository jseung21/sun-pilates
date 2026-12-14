"use client";
import Link from "next/link";
import { Fragment, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { copyGroupSession } from "@/lib/actions";
import SubmitButton from "@/components/SubmitButton";
import { autoOrders, fmtDate, sameSet, seqNumbers } from "@/lib/util";
import SetTitle from "@/components/SetTitle";

export type Slot = { time: string; names: string[]; tags: string[]; planned: boolean; sessionId: number; own: boolean };
export type GroupDay = { key: string; id: number; date: string | null; equipment: string | null; purpose: string | null; review: string | null; moves: number; people: number; slots: Slot[] };
type Line = { block_order: string | null; body_part: string | null; setup: string | null; line_type: string; step_no: number | null; content: string | null; note: string | null; set_equipment: string | null; set_note: string | null };

const cache = new Map<number, Promise<Line[]>>();
function loadLines(id: number) {
  if (!cache.has(id)) {
    cache.set(id, (async () => {
      const { data, error } = await createClient().from("session_lines")
        .select("block_order, body_part, setup, line_type, step_no, content, note, set_equipment, set_note").eq("session_id", id).order("line_no").limit(1000);
      if (error) { cache.delete(id); throw new Error(error.message); }
      return (data ?? []) as Line[];
    })());
  }
  return cache.get(id)!;
}

export default function GroupDays({ days }: { days: GroupDay[] }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!days.length) return <div className="list"><div className="li muted">이 달의 그룹수업 기록이 없습니다.</div></div>;
  return (
    <div className="list">
      {days.map((d) => {
        const slots: Slot[] = d.slots.length ? d.slots : [{ time: "전체", names: [], tags: [], planned: true, sessionId: d.id, own: false }];
        return (
          <div key={d.key} className="gday">
            <div className="row" style={{ gap: "6px 14px", width: "100%" }}>
              <strong style={{ width: 110 }}>{fmtDate(d.date)}</strong>
              <span style={{ flex: "1 1 220px", fontSize: 14 }}>{d.equipment ?? ""}{d.purpose ? ` · ${d.purpose}` : ""}</span>
              <span className="muted">동작 {d.moves} · 출석 {d.people}</span>
              {d.review && <span className="chip warn">{d.review}</span>}
            </div>
            <div className="gslots">
              {slots.map((t) => {
                const key = `${d.key}|${t.time}`;
                const isOpen = open === key;
                return (
                  <Fragment key={key}>
                    <button type="button" className={isOpen ? "gslot open" : "gslot"} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : key)}>
                      <span className="gtime">
                        <svg className="acc-caret" viewBox="0 0 24 24" width="12" height="12" aria-hidden><path d="m9 6 6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
                        {t.time}
                      </span>
                      <span className="gcount">{t.planned ? "–" : `${t.names.length}명`}</span>
                      <span className="gnames">
                        {t.own && <span className="chip accent" style={{ marginRight: 6 }}>이 시간 전용 수업</span>}
                        {t.planned
                          ? <span className="muted" style={{ fontSize: 13 }}>{t.own ? "출석 미기록" : d.slots.length ? "출석 미기록 (시간표 기준)" : "시퀀스 보기"}</span>
                          : t.names.join(", ")}
                        {t.tags.map((tag) => <span key={tag} className="chip warn" style={{ marginLeft: 6 }}>{tag}</span>)}
                      </span>
                    </button>
                    {isOpen && <SlotPanel day={d} slot={t} />}
                  </Fragment>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function SlotPanel({ day, slot }: { day: GroupDay; slot: Slot }) {
  const [lines, setLines] = useState<Line[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let alive = true;
    loadLines(slot.sessionId)
      .then((l) => { if (alive) setLines(l); })
      .catch((e) => { if (alive) setErr(e instanceof Error ? e.message : String(e)); });
    return () => { alive = false; };
  }, [slot.sessionId]);
  const time = slot.time === "전체" ? null : slot.time;
  const copy = copyGroupSession.bind(null, slot.sessionId, time);

  // group consecutive lines by their block order
  const groups: { order: string; part: string; eq: string; memo: string; items: Line[] }[] = [];
  for (const l of lines ?? []) {
    const order = l.block_order ?? "";
    const last = groups[groups.length - 1];
    if (last && sameSet({ block_order: last.order, body_part: last.part, set_equipment: last.eq, set_note: last.memo }, l)) { last.items.push(l); if (!last.part && l.body_part) last.part = l.body_part; if (!last.eq && l.set_equipment) last.eq = l.set_equipment; if (!last.memo && l.set_note) last.memo = l.set_note; }
    else groups.push({ order, part: l.body_part ?? "", eq: l.set_equipment ?? "", memo: l.set_note ?? "", items: [l] });
  }

  const orders = autoOrders(groups.map((g) => ({ part: g.part, order: g.order })));
  return (
    <div className="gpanel">
      <div className="row" style={{ gap: 8 }}>
        <form action={copy}><SubmitButton className="btn primary small" pendingText="새 수업 만드는 중…">복사하여 신규 수업 생성</SubmitButton></form>
        <Link className="btn small" href={`/sessions/${slot.sessionId}${!slot.own && time ? `?t=${time}` : ""}`}>수업 보기</Link>
        <span className="muted" style={{ fontSize: 13 }}>{time ? `오늘 날짜의 ${time} 수업 하나만 새로 만들고 편집 화면으로 이동합니다. 다른 시간대는 그대로입니다.` : "오늘 날짜의 새 그룹수업을 만들고 편집 화면으로 이동합니다."}</span>
      </div>

      {slot.time !== "전체" && (
        <div style={{ fontSize: 14 }}>
          <strong>{slot.time} 출석</strong>{" "}
          {slot.planned ? <span className="muted">기록 없음</span> : <span>{slot.names.join(", ") || "없음"}</span>}
        </div>
      )}

      <div>
        <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>시퀀스 {slot.own ? <span className="muted" style={{ fontWeight: 400 }}>· 이 시간 전용</span> : day.equipment ? <span className="muted" style={{ fontWeight: 400 }}>· {day.equipment}</span> : null}</div>
        {err && <div className="warn">불러오지 못했습니다: {err}</div>}
        {!lines && !err && <div className="row muted" style={{ gap: 8 }}><span className="spinner small" aria-hidden />불러오는 중…</div>}
        {lines && lines.length === 0 && <div className="muted" style={{ fontSize: 13 }}>이 날은 동작 기록이 없습니다.</div>}
        {groups.map((g, i) => (
          <div key={i} className="gseq">
            <div className="gseq-head"><span className="set-no">{orders[i]}</span><SetTitle size="sm" part={g.part} equipment={g.eq || day.equipment} memo={g.memo} stretch={orders[i] === "*"} /></div>
            {g.items.map((l, j, arr) => (
              <div key={j} className={l.line_type === "동작" ? "gseq-line" : "gseq-line muted"}>
                {l.line_type === "동작" ? `${seqNumbers(arr)[j]}) ` : ""}{l.content || l.setup}{l.note ? <span className="muted"> · {l.note}</span> : null}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
