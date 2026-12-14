"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import BlockEditor from "@/components/BlockEditor";
import SetTitle from "@/components/SetTitle";
import { fmtDate } from "@/lib/util";

export type BlockRow = { id: number; name: string; kind: string; body_part: string | null; equipment: string | null; note: string | null; moves: number; usage: string };
type Raw = { line_type: string; step_no: number | null; setup: string | null; content: string | null; note: string | null };
type Detail = {
  block: { id: number; name: string; body_part: string | null; kind: string; equipment: string | null; note: string | null; source: string | null; origin: string | null; history_count: number | null };
  lines: Raw[];
  sessions: { id: number; label: string; date: string | null }[];
};

async function loadDetail(id: number): Promise<Detail> {
  const sb = createClient();
  const [{ data: block, error }, { data: lines }, { data: used }] = await Promise.all([
    sb.from("blocks").select("id, name, body_part, kind, equipment, note, source, origin, history_count").eq("id", id).single(),
    sb.from("block_lines").select("line_type, step_no, setup, content, note").eq("block_id", id).order("line_no"),
    sb.from("session_lines").select("session_id").eq("source_block_id", id).limit(2000),
  ]);
  if (error || !block) throw new Error(error?.message ?? "동작 세트를 찾지 못했습니다.");
  const sids = [...new Set((used ?? []).map((u) => u.session_id))];
  const { data: ss } = sids.length
    ? await sb.from("sessions").select("id, kind, session_no, session_date, members(name)").in("id", sids).order("session_date", { ascending: false }).limit(10)
    : { data: [] };
  const sessions = (ss ?? []).map((s) => {
    const m = (s as unknown as { members: { name: string } | null }).members;
    return { id: s.id, label: `${m?.name ?? (s.kind === "group" ? "그룹수업" : "템플릿")}${s.session_no ? ` ${s.session_no}회차` : ""}`, date: s.session_date };
  });
  return { block, lines: lines ?? [], sessions };
}

export default function BlockList({ blocks, names, openId }: { blocks: BlockRow[]; names: string[]; openId: number | null }) {
  const [open, setOpen] = useState<Set<number>>(() => new Set(openId ? [openId] : []));
  const toggle = (id: number) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  useEffect(() => {
    if (!openId) return;
    setOpen((s) => new Set(s).add(openId));
    setTimeout(() => document.getElementById(`b${openId}`)?.scrollIntoView({ block: "start", behavior: "smooth" }), 100);
  }, [openId]);

  return (
    <div className="list">
      <datalist id="ex-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
      {blocks.length === 0 && <div className="li muted">동작 세트가 없습니다. &quot;+ 새 동작 세트&quot;로 만들거나, 수업 기록에서 동작 세트를 저장하세요.</div>}
      {blocks.map((b) => {
        const isOpen = open.has(b.id);
        return (
          <div key={b.id} id={`b${b.id}`} className={isOpen ? "acc open" : "acc"}>
            <button type="button" className="acc-head" aria-expanded={isOpen} aria-controls={`bp${b.id}`} onClick={() => toggle(b.id)}>
              <svg className="acc-caret" viewBox="0 0 24 24" width="16" height="16" aria-hidden><path d="m9 6 6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
              <span style={{ flex: "1 1 240px", display: "flex" }}><SetTitle size="md" part={b.body_part} equipment={b.equipment} memo={b.note} /></span>
              <span className="muted">동작 {b.moves}</span>
              {b.usage && <span className="muted">{b.usage}</span>}
            </button>
            {isOpen && <div id={`bp${b.id}`} className="acc-body"><Panel id={b.id} names={names} onDeleted={() => toggle(b.id)} /></div>}
          </div>
        );
      })}
    </div>
  );
}

function Panel({ id, names, onDeleted }: { id: number; names: string[]; onDeleted: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState("");
  const loaded = useRef(false);
  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    loadDetail(id).then(setD).catch((e) => setErr(e instanceof Error ? e.message : String(e)));
  }, [id]);

  if (err) return <div className="warn">불러오지 못했습니다: {err}</div>;
  if (!d) return <div className="row muted" style={{ gap: 8, padding: "6px 0" }}><span className="spinner small" aria-hidden />불러오는 중…</div>;
  const b = d.block;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="muted" style={{ fontSize: 13 }}>
        {[b.source, b.origin ? `처음: ${b.origin}` : "", b.history_count ? `엑셀 기록에서 ${b.history_count}번 쓰임` : ""].filter(Boolean).join(" · ")}
      </div>
      <BlockEditor block={b} initialLines={d.lines} names={names} inline onDeleted={onDeleted} />
      <div>
        <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>이 동작 세트를 넣은 수업</div>
        {d.sessions.length === 0
          ? <div className="muted" style={{ fontSize: 13 }}>아직 앱에서 넣은 수업이 없습니다.</div>
          : <div className="row" style={{ gap: 6 }}>{d.sessions.map((s) => <Link key={s.id} className="chip" href={`/sessions/${s.id}`}>{s.label} · {fmtDate(s.date)}</Link>)}</div>}
      </div>
    </div>
  );
}
