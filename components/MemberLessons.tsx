"use client";
import Link from "next/link";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import SessionView from "@/components/SessionView";
import { fmtDate } from "@/lib/util";

export type LessonRow = { id: number; session_no: number | null; session_date: string | null; date_raw: string | null; class_time: string | null; equipment: string | null; purpose: string | null; memo: string | null; parts: string[] };
type Line = { block_order: string | null; body_part: string | null; setup: string | null; line_type: string; step_no: number | null; content: string | null; note: string | null; source_block_id: number | null; set_equipment: string | null; set_note: string | null };

/** Member page lesson list: click a lesson to read its sequence right below it (several can be open). */
export default function MemberLessons({ rows, forbidden }: { rows: LessonRow[]; forbidden: string[] }) {
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [data, setData] = useState<Record<number, { lines: Line[]; setNames: Record<number, string> } | "err">>({});

  async function toggle(id: number) {
    const next = new Set(open);
    if (next.has(id)) { next.delete(id); setOpen(next); return; }
    next.add(id); setOpen(next);
    if (data[id] && data[id] !== "err") return;
    const sb = createClient();
    const { data: lines, error } = await sb.from("session_lines").select("block_order, body_part, setup, line_type, step_no, content, note, source_block_id, set_equipment, set_note").eq("session_id", id).order("line_no").limit(500);
    if (error) { setData((d) => ({ ...d, [id]: "err" })); return; }
    const srcIds = [...new Set((lines ?? []).map((l) => l.source_block_id).filter((x): x is number => x != null))];
    const setNames: Record<number, string> = {};
    if (srcIds.length) {
      const { data: blocks } = await sb.from("blocks").select("id, name").in("id", srcIds);
      for (const b of blocks ?? []) setNames[b.id] = b.name;
    }
    setData((d) => ({ ...d, [id]: { lines: (lines ?? []) as Line[], setNames } }));
  }

  return (
    <div className="ml">
      {rows.map((s) => {
        const isOpen = open.has(s.id);
        const d = data[s.id];
        return (
          <div key={s.id} className={isOpen ? "ml-item open" : "ml-item"}>
            <button type="button" className="ml-head" aria-expanded={isOpen} onClick={() => toggle(s.id)}>
              <svg className="acc-caret" viewBox="0 0 24 24" width="14" height="14" aria-hidden><path d="m9 6 6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
              <span className="ml-when">
                <strong>{s.session_no ? `${s.session_no}회차` : "회차 없음"}</strong>
                <span className="muted">{s.session_date ? fmtDate(s.session_date) : s.date_raw ?? ""}</span>
              </span>
              <span className="ml-eq">{s.equipment ?? ""}{s.purpose ? ` · ${s.purpose}` : ""}</span>
              <span className="ml-parts">{s.parts.slice(0, 3).map((p) => <span key={p} className="chip">{p}</span>)}</span>
            </button>
            {isOpen && (
              <div className="ml-body">
                <div className="sv-meta">
                  <span><span className="sv-k">날짜</span><strong>{s.session_date ? fmtDate(s.session_date) : s.date_raw ?? "—"}</strong></span>
                  {s.class_time && <span><span className="sv-k">시간</span><strong>{s.class_time}</strong></span>}
                  {s.equipment && <span><span className="sv-k">기구</span>{s.equipment}</span>}
                  {s.purpose && <span><span className="sv-k">목적</span>{s.purpose}</span>}
                </div>
                {s.memo && <div className="muted" style={{ whiteSpace: "pre-line", fontSize: 14 }}>{s.memo}</div>}
                {!d ? <div className="row muted" style={{ gap: 8 }}><span className="spinner small" aria-hidden />불러오는 중…</div>
                  : d === "err" ? <div className="err">불러오지 못했습니다. 다시 눌러 주세요.</div>
                  : <SessionView lines={d.lines} setNames={d.setNames} forbidden={forbidden} equipment={s.equipment} />}
                <div className="row" style={{ gap: 8 }}>
                  <Link className="btn small" href={`/sessions/${s.id}`}>수업 보기</Link>
                  <Link className="btn small" href={`/sessions/${s.id}?edit=1`}>수정</Link>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
