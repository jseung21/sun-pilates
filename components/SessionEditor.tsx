"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { hitForbidden } from "@/lib/util";

type Line = { key: number; block_order: string; body_part: string; setup: string; line_type: string; step_no: number | null; content: string; note: string };
type Session = { id: number; kind: string; session_no: number | null; session_date: string | null; equipment: string | null; purpose: string | null; memo: string | null; status: string };
type Raw = { block_order: string | null; body_part: string | null; setup: string | null; line_type: string; step_no: number | null; content: string | null; note: string | null };

let seq = 1;
const toLine = (r: Partial<Raw>): Line => ({
  key: seq++, block_order: r.block_order ?? "", body_part: r.body_part ?? "", setup: r.setup ?? "",
  line_type: r.line_type ?? "동작", step_no: r.step_no ?? null, content: r.content ?? "", note: r.note ?? "",
});

export default function SessionEditor({ session, initialLines, forbidden, names }: { session: Session; initialLines: Raw[]; forbidden: string[]; names: string[] }) {
  const router = useRouter();
  const [head, setHead] = useState({
    session_no: session.session_no?.toString() ?? "", session_date: session.session_date ?? "",
    equipment: session.equipment ?? "", purpose: session.purpose ?? "", memo: session.memo ?? "",
  });
  const [lines, setLines] = useState<Line[]>(() => initialLines.map(toLine));
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [err, setErr] = useState("");
  const dirty = () => setStatus("idle");

  const set = (key: number, patch: Partial<Line>) => { setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l))); dirty(); };
  const remove = (key: number) => { setLines((ls) => ls.filter((l) => l.key !== key)); dirty(); };
  const move = (key: number, d: -1 | 1) => {
    setLines((ls) => {
      const i = ls.findIndex((l) => l.key === key), j = i + d;
      if (i < 0 || j < 0 || j >= ls.length) return ls;
      const c = [...ls]; [c[i], c[j]] = [c[j], c[i]]; return c;
    });
    dirty();
  };
  const addAfter = (key: number | null, patch: Partial<Line> = {}) => {
    setLines((ls) => {
      const i = key == null ? ls.length - 1 : ls.findIndex((l) => l.key === key);
      const base = i >= 0 ? ls[i] : null;
      const nl = toLine({ block_order: base?.block_order ?? "*", body_part: base?.body_part ?? "", line_type: "동작", step_no: base?.step_no != null ? base.step_no + 1 : 1, ...patch });
      const c = [...ls]; c.splice(i + 1, 0, nl); return c;
    });
    dirty();
  };
  const addBlock = (order: string) => {
    const nums = lines.map((l) => Number(l.block_order)).filter((n) => !Number.isNaN(n));
    const next = order === "next" ? String((nums.length ? Math.max(...nums) : 0) + 1) : order;
    addAfter(null, { block_order: next, body_part: "", step_no: 1 });
  };

  // group consecutive lines that share a block marker so blocks read like the paper/excel layout
  const blocks = useMemo(() => {
    const out: { order: string; part: string; items: Line[] }[] = [];
    for (const l of lines) {
      const last = out[out.length - 1];
      if (last && last.order === l.block_order) last.items.push(l);
      else out.push({ order: l.block_order, part: l.body_part, items: [l] });
    }
    return out;
  }, [lines]);

  async function save(done?: boolean) {
    setStatus("saving"); setErr("");
    const supabase = createClient();
    const upd = await supabase.from("sessions").update({
      session_no: head.session_no ? Number(head.session_no) : null,
      session_date: head.session_date || null,
      equipment: head.equipment || null, purpose: head.purpose || null, memo: head.memo || null,
      ...(done ? { status: "done" } : {}),
    }).eq("id", session.id);
    if (upd.error) { setStatus("error"); setErr(upd.error.message); return; }
    const del = await supabase.from("session_lines").delete().eq("session_id", session.id);
    if (del.error) { setStatus("error"); setErr(del.error.message); return; }
    const rows = lines
      .filter((l) => l.content.trim() || l.note.trim() || l.setup.trim() || l.body_part.trim())
      .map((l, i) => ({
        session_id: session.id, line_no: i + 1, block_order: l.block_order || null, body_part: l.body_part || null,
        setup: l.setup || null, line_type: l.line_type, step_no: l.step_no, content: l.content || null, note: l.note || null,
      }));
    if (rows.length) {
      const ins = await supabase.from("session_lines").insert(rows);
      if (ins.error) { setStatus("error"); setErr(ins.error.message); return; }
    }
    setStatus("saved");
    router.refresh();
  }

  const flagged = lines.filter((l) => hitForbidden(l.content, forbidden)).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <datalist id="ex-names">{names.map((n) => <option key={n} value={n} />)}</datalist>

      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div className="row">
          {session.kind === "personal" && (
            <label className="field" style={{ width: 90 }}>회차<input className="input" inputMode="numeric" value={head.session_no} onChange={(e) => { setHead({ ...head, session_no: e.target.value }); dirty(); }} /></label>
          )}
          <label className="field" style={{ width: 170 }}>날짜<input className="input" type="date" value={head.session_date} onChange={(e) => { setHead({ ...head, session_date: e.target.value }); dirty(); }} /></label>
          <label className="field" style={{ flex: "1 1 220px" }}>기구<input className="input" value={head.equipment} onChange={(e) => { setHead({ ...head, equipment: e.target.value }); dirty(); }} placeholder="예: 캐딜락 / 리포머" /></label>
        </div>
        <div className="row">
          <label className="field" style={{ flex: "2 1 260px" }}>목적<input className="input" value={head.purpose} onChange={(e) => { setHead({ ...head, purpose: e.target.value }); dirty(); }} /></label>
          <label className="field" style={{ flex: "1 1 160px" }}>메모<input className="input" value={head.memo} onChange={(e) => { setHead({ ...head, memo: e.target.value }); dirty(); }} placeholder="결석, 컨디션 등" /></label>
        </div>
      </section>

      {flagged > 0 && <div className="warn">이 회원의 금기·주의에 걸리는 동작이 {flagged}개 있습니다. 주황색 칸을 확인하세요.</div>}

      {blocks.map((b, bi) => (
        <section key={bi} className="block">
          <div className="row" style={{ gap: 8, padding: "2px 4px 8px" }}>
            <input className="input" aria-label="블록 순서" value={b.order} onChange={(e) => b.items.forEach((l) => set(l.key, { block_order: e.target.value }))} style={{ width: 54, fontWeight: 700, textAlign: "center" }} />
            <input className="input" aria-label="운동부위" value={b.part} placeholder="운동부위 (예: 코어)" onChange={(e) => b.items.forEach((l) => set(l.key, { body_part: e.target.value }))} style={{ maxWidth: 260, fontWeight: 700 }} />
            <span className="muted">{b.order === "*" ? "스트레칭·쿨다운" : `블록 ${b.order}`} · {b.items.length}줄</span>
          </div>
          {b.items.map((l) => {
            const hit = hitForbidden(l.content, forbidden);
            return (
              <div key={l.key} className={hit ? "line flag" : "line"}>
                <select className="select" aria-label="줄 종류" value={l.line_type} onChange={(e) => set(l.key, { line_type: e.target.value })} style={{ padding: "7px 4px", fontSize: 13 }}>
                  <option value="동작">동작</option><option value="세팅·메모">세팅</option><option value="메모">메모</option>
                </select>
                <input className="input" aria-label="동작 번호" inputMode="numeric" value={l.step_no ?? ""} placeholder="번호" onChange={(e) => set(l.key, { step_no: e.target.value ? Number(e.target.value) : null })} />
                <div className="wide">
                  <input className="input content" list="ex-names" aria-label="내용" value={l.content} placeholder={l.line_type === "동작" ? "동작 (자동완성)" : "세팅·자세 안내"} onChange={(e) => set(l.key, { content: e.target.value })} />
                  {hit && <div className="tag-warn">금기·주의: {hit}</div>}
                </div>
                <input className="input wide" aria-label="비고" value={l.note} placeholder="비고·링크" onChange={(e) => set(l.key, { note: e.target.value })} />
                <div className="row wide" style={{ gap: 4, flexWrap: "nowrap" }}>
                  <button type="button" className="btn small" aria-label="위로" onClick={() => move(l.key, -1)}>↑</button>
                  <button type="button" className="btn small" aria-label="아래로" onClick={() => move(l.key, 1)}>↓</button>
                  <button type="button" className="btn small" aria-label="삭제" onClick={() => remove(l.key)}>✕</button>
                </div>
              </div>
            );
          })}
          <button type="button" className="btn ghost small" style={{ marginTop: 8 }} onClick={() => addAfter(b.items[b.items.length - 1].key)}>+ 이 블록에 줄 추가</button>
        </section>
      ))}

      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn ghost" onClick={() => addBlock("*")}>+ 스트레칭 블록</button>
        <button type="button" className="btn ghost" onClick={() => addBlock("next")}>+ 메인 블록</button>
      </div>

      <div className="row" style={{ position: "sticky", bottom: 0, background: "var(--bg)", padding: "12px 0", gap: 10, borderTop: "1px solid var(--line)" }}>
        <button type="button" className="btn primary" disabled={status === "saving"} onClick={() => save()}>저장</button>
        {session.status !== "done" && <button type="button" className="btn" disabled={status === "saving"} onClick={() => save(true)}>저장하고 수업 완료</button>}
        <span className="muted">{status === "saving" ? "저장 중…" : status === "saved" ? "저장됨" : status === "error" ? "" : "저장 안 된 변경이 있을 수 있음"}</span>
        {err && <span className="err">{err}</span>}
      </div>
    </div>
  );
}
