"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { fmtDate, lessonSetName } from "@/lib/util";
import { fetchBlockNames } from "@/lib/blocks";

type Item = { id: number; session_no: number | null; session_date: string | null; class_time: string | null; equipment: string | null; purpose: string | null; memo: string | null };
type Line = { block_order: string | null; body_part: string | null; setup: string | null; line_type: string; step_no: number | null; content: string | null; note: string | null; source_block_id?: number | null };

/** "지난 수업": right-side drawer listing earlier lessons; click one to read its sequence underneath. */
export default function PastLessonsDrawer({ kind, memberId, currentId, title }: { kind: string; memberId: number | null; currentId: number; title: string }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[] | null>(null);
  const [err, setErr] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);
  const [lines, setLines] = useState<Record<number, Line[]>>({});
  const [libNames, setLibNames] = useState<Record<number, string>>({});
  const [limit, setLimit] = useState(20);

  useEffect(() => {
    if (!open) return;
    const sb = createClient();
    let q = sb.from("sessions").select("id, session_no, session_date, class_time, equipment, purpose, memo").neq("id", currentId)
      .order("session_date", { ascending: false, nullsFirst: false }).order("session_no", { ascending: false }).limit(limit);
    q = kind === "personal" && memberId ? q.eq("member_id", memberId) : q.eq("kind", "group");
    q.then(({ data, error }) => { if (error) setErr(error.message); else setItems((data ?? []) as Item[]); });
  }, [open, kind, memberId, currentId, limit]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  async function toggle(id: number) {
    if (openId === id) { setOpenId(null); return; }
    setOpenId(id);
    if (!lines[id]) {
      const { data } = await createClient().from("session_lines").select("block_order, body_part, setup, line_type, step_no, content, note, source_block_id").eq("session_id", id).order("line_no").limit(500);
      const got = (data ?? []) as Line[];
      const names = await fetchBlockNames(got.map((l) => l.source_block_id));
      setLibNames((n) => ({ ...n, ...names }));
      setLines((m) => ({ ...m, [id]: got }));
    }
  }

  return (
    <>
      {!open && (
        <button type="button" className="past-fab" onClick={() => setOpen(true)} aria-label="지난 수업 열기">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden><path d="M12 8v4l3 2M3.5 12a8.5 8.5 0 1 0 2.5-6M3 4v4h4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
          지난 수업
        </button>
      )}
      <aside className={open ? "ai-drawer open" : "ai-drawer"} role="dialog" aria-label="지난 수업" aria-hidden={!open}>
        <header className="ai-head">
          <div style={{ flex: 1 }}>
            <strong style={{ fontSize: 16 }}>지난 수업</strong>
            <div className="muted" style={{ fontSize: 12 }}>{title} · 누르면 시퀀스가 펼쳐집니다</div>
          </div>
          <button type="button" className="btn small" onClick={() => setOpen(false)} aria-label="닫기">✕</button>
        </header>
        <div className="ai-list" style={{ gap: 0, padding: "6px 12px 16px" }}>
          {err && <div className="warn">불러오지 못했습니다: {err}</div>}
          {!items && !err && <div className="row muted" style={{ gap: 8, padding: 12 }}><span className="spinner small" aria-hidden />불러오는 중…</div>}
          {items && items.length === 0 && <div className="muted" style={{ padding: 12 }}>지난 수업이 없습니다.</div>}
          {items?.map((it) => {
            const isOpen = openId === it.id;
            return (
              <div key={it.id} className={isOpen ? "pl-item open" : "pl-item"}>
                <button type="button" className="pl-head" aria-expanded={isOpen} onClick={() => toggle(it.id)}>
                  <svg className="acc-caret" viewBox="0 0 24 24" width="14" height="14" aria-hidden><path d="m9 6 6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  <span className="pl-when">
                    <strong>{it.session_no ? `${it.session_no}회차` : fmtDate(it.session_date)}</strong>
                    <span className="muted">{it.session_no ? fmtDate(it.session_date) : it.class_time ?? ""}</span>
                  </span>
                  <span className="pl-eq">{[it.equipment, it.purpose].filter(Boolean).join(" · ")}</span>
                </button>
                {isOpen && <Detail id={it.id} memo={it.memo} lines={lines[it.id]} equipment={it.equipment} libNames={libNames} />}
              </div>
            );
          })}
          {items && items.length >= limit && (
            <button type="button" className="btn small" style={{ alignSelf: "center", marginTop: 10 }} onClick={() => setLimit((n) => n + 20)}>더 보기</button>
          )}
        </div>
      </aside>
    </>
  );
}

function Detail({ id, memo, lines, equipment, libNames }: { id: number; memo: string | null; lines?: Line[]; equipment: string | null; libNames: Record<number, string> }) {
  if (!lines) return <div className="row muted pl-body" style={{ gap: 8 }}><span className="spinner small" aria-hidden />불러오는 중…</div>;
  const groups: { order: string; part: string; src: number | null; items: Line[] }[] = [];
  for (const l of lines) {
    if (!(l.content ?? "").trim() && !(l.setup ?? "").trim()) continue;
    const order = l.block_order ?? "";
    const last = groups[groups.length - 1];
    if (last && last.order === order) { last.items.push(l); if (!last.part && l.body_part) last.part = l.body_part; if (last.src !== (l.source_block_id ?? null)) last.src = null; }
    else groups.push({ order, part: l.body_part ?? "", src: l.source_block_id ?? null, items: [l] });
  }
  return (
    <div className="pl-body">
      {memo && <div className="muted" style={{ fontSize: 12, marginBottom: 6 }}>메모: {memo}</div>}
      {groups.length === 0 && <div className="muted" style={{ fontSize: 13 }}>적힌 동작이 없습니다.</div>}
      {groups.map((g, i) => (
        <div key={i} className="pl-block">
          <div className="pl-block-head">{g.order && g.order !== "*" ? `${g.order}. ` : g.order === "*" ? "* " : ""}{lessonSetName(g.part, g.order, equipment, g.src != null ? libNames[g.src] : undefined)}</div>
          {g.items.map((l, j) => (
            <div key={j} className={l.line_type === "동작" ? "pl-line" : "pl-line setup"}>
              {l.line_type === "동작" ? (l.step_no != null ? `${l.step_no}) ` : "") : "세팅 · "}
              {(l.content || l.setup || "").replace(/\s*>\s*/g, " › ")}
              {l.note && <span className="muted"> ({l.note})</span>}
            </div>
          ))}
        </div>
      ))}
      <Link href={`/sessions/${id}`} className="btn small" style={{ marginTop: 6 }}>이 수업 열기</Link>
    </div>
  );
}
