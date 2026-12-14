"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { autoOrders, fmtDate, sameSet, seqNumbers } from "@/lib/util";
import SetTitle from "@/components/SetTitle";

type Item = { id: number; session_no: number | null; session_date: string | null; class_time: string | null; equipment: string | null; purpose: string | null; memo: string | null };
type Line = { block_order: string | null; body_part: string | null; setup: string | null; line_type: string; step_no: number | null; content: string | null; note: string | null; set_equipment?: string | null; set_note?: string | null; source_block_id?: number | null };
type Person = { id: number; name: string; is_active: boolean | null };
/** whose lessons to list: a member, or all group classes */
type Who = { kind: "member"; id: number; name: string } | { kind: "group" };
const LINE_COLS = "block_order, body_part, setup, line_type, step_no, content, note, set_equipment, set_note, source_block_id";

/** "다른 수업 참고": right-side drawer. Pick a member (or 그룹수업), read their earlier lessons,
 *  and — while editing — copy one whole lesson into this one (replacing all its 동작 세트). */
export default function PastLessonsDrawer({ kind, memberId, memberName, currentId, editing = false, editHref }: {
  kind: string; memberId: number | null; memberName?: string | null; currentId: number; editing?: boolean; editHref?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [who, setWho] = useState<Who>(() => (kind === "personal" && memberId ? { kind: "member", id: memberId, name: memberName ?? "회원" } : { kind: "group" }));
  const [people, setPeople] = useState<Person[] | null>(null);
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Item[] | null>(null);
  const [err, setErr] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);
  const [lines, setLines] = useState<Record<number, Line[]>>({});
  const [limit, setLimit] = useState(20);
  const [askCopy, setAskCopy] = useState<Item | null>(null);
  const [copying, setCopying] = useState(false);
  const [copyErr, setCopyErr] = useState("");

  // members for the search box (once)
  useEffect(() => {
    if (!open || people) return;
    createClient().from("members").select("id, name, is_active").order("name").limit(1000)
      .then(({ data }) => setPeople((data ?? []) as Person[]));
  }, [open, people]);

  useEffect(() => {
    if (!open) return;
    setItems(null); setErr("");
    const sb = createClient();
    let qq = sb.from("sessions").select("id, session_no, session_date, class_time, equipment, purpose, memo").neq("id", currentId)
      .order("session_date", { ascending: false, nullsFirst: false }).order("session_no", { ascending: false }).limit(limit);
    qq = who.kind === "member" ? qq.eq("kind", "personal").eq("member_id", who.id) : qq.eq("kind", "group");
    qq.then(({ data, error }) => { if (error) setErr(error.message); else setItems((data ?? []) as Item[]); });
  }, [open, who, currentId, limit]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !askCopy) setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, askCopy]);

  const matches = useMemo(() => {
    const t = q.replace(/\s+/g, "");
    if (!t || !people) return [];
    return people.filter((p) => p.name.replace(/\s+/g, "").includes(t)).slice(0, 12);
  }, [q, people]);
  const choose = (w: Who) => { setWho(w); setQ(""); setOpenId(null); setLimit(20); };

  async function loadLines(id: number) {
    if (lines[id]) return lines[id];
    const { data } = await createClient().from("session_lines").select(LINE_COLS).eq("session_id", id).order("line_no").limit(1000);
    const got = (data ?? []) as Line[];
    setLines((m) => ({ ...m, [id]: got }));
    return got;
  }
  async function toggle(id: number) {
    if (openId === id) { setOpenId(null); return; }
    setOpenId(id);
    await loadLines(id);
  }

  /** Replace every line of the current lesson with the chosen lesson's lines, then reopen the editor. */
  async function copyAll(src: Item) {
    setCopying(true); setCopyErr("");
    try {
      const sb = createClient();
      const { data, error } = await sb.from("session_lines").select(LINE_COLS).eq("session_id", src.id).order("line_no").limit(1000);
      if (error) throw new Error(error.message);
      const rows = (data ?? []).map((l, i) => ({
        ...l, session_id: currentId, line_no: i + 1,
        set_equipment: (l as Line).set_equipment || src.equipment || null,
      }));
      const del = await sb.from("session_lines").delete().eq("session_id", currentId);
      if (del.error) throw new Error(del.error.message);
      if (rows.length) {
        const ins = await sb.from("session_lines").insert(rows);
        if (ins.error) throw new Error(ins.error.message);
      }
      await sb.from("sessions").update({ equipment: src.equipment, purpose: src.purpose }).eq("id", currentId);
      setAskCopy(null); setOpen(false);
      const href = editHref ?? `/sessions/${currentId}?edit=1`;
      router.push(`${href}${href.includes("?") ? "&" : "?"}c=${Date.now()}`);
      router.refresh();
    } catch (e) {
      setCopyErr(e instanceof Error ? e.message : String(e));
    } finally {
      setCopying(false);
    }
  }

  const whoLabel = who.kind === "member" ? `${who.name} 회원` : "그룹수업";
  const label = (it: Item) => (who.kind === "member" && it.session_no ? `${it.session_no}회차` : `${fmtDate(it.session_date)}${it.class_time ? ` ${it.class_time}` : ""}`);

  return (
    <>
      {!open && (
        <button type="button" className="past-fab" onClick={() => setOpen(true)} aria-label="다른 수업 참고 열기">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden><path d="M12 8v4l3 2M3.5 12a8.5 8.5 0 1 0 2.5-6M3 4v4h4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
          다른 수업 참고
        </button>
      )}
      <aside className={open ? "ai-drawer open" : "ai-drawer"} role="dialog" aria-label="다른 수업 참고" aria-hidden={!open}>
        <header className="ai-head">
          <div style={{ flex: 1 }}>
            <strong style={{ fontSize: 16 }}>다른 수업 참고</strong>
            <div className="muted" style={{ fontSize: 12 }}>{whoLabel} · 누르면 시퀀스가 펼쳐집니다{editing ? " · \"이 수업 전체 복사\"로 지금 수업에 가져오기" : ""}</div>
          </div>
          <button type="button" className="btn small" onClick={() => setOpen(false)} aria-label="닫기">✕</button>
        </header>

        <div className="pl-search">
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="회원 이름 검색" aria-label="회원 이름 검색" />
          <div className="pl-who">
            {kind === "personal" && memberId && (who.kind !== "member" || who.id !== memberId) && (
              <button type="button" className="chip" onClick={() => choose({ kind: "member", id: memberId, name: memberName ?? "회원" })}>{memberName ?? "이 회원"}</button>
            )}
            <button type="button" className={who.kind === "group" ? "chip accent" : "chip"} onClick={() => choose({ kind: "group" })}>그룹수업</button>
            {who.kind === "member" && <span className="chip accent">{who.name}</span>}
          </div>
          {q.trim() && (
            <div className="pl-matches">
              {!people && <span className="muted" style={{ fontSize: 13 }}>회원 목록을 불러오는 중…</span>}
              {people && matches.length === 0 && <span className="muted" style={{ fontSize: 13 }}>&quot;{q.trim()}&quot; 회원이 없습니다.</span>}
              {matches.map((p) => (
                <button key={p.id} type="button" className="pl-match" onClick={() => choose({ kind: "member", id: p.id, name: p.name })}>
                  {p.name}{p.is_active ? "" : <span className="muted" style={{ fontSize: 12 }}> · 지난 회원</span>}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="ai-list" style={{ gap: 0, padding: "6px 12px 16px" }}>
          {err && <div className="warn">불러오지 못했습니다: {err}</div>}
          {!items && !err && <div className="row muted" style={{ gap: 8, padding: 12 }}><span className="spinner small" aria-hidden />불러오는 중…</div>}
          {items && items.length === 0 && <div className="muted" style={{ padding: 12 }}>{whoLabel}의 다른 수업이 없습니다.</div>}
          {items?.map((it) => {
            const isOpen = openId === it.id;
            return (
              <div key={it.id} className={isOpen ? "pl-item open" : "pl-item"}>
                <button type="button" className="pl-head" aria-expanded={isOpen} onClick={() => toggle(it.id)}>
                  <svg className="acc-caret" viewBox="0 0 24 24" width="14" height="14" aria-hidden><path d="m9 6 6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  <span className="pl-when">
                    <strong>{label(it)}</strong>
                    <span className="muted">{who.kind === "member" && it.session_no ? fmtDate(it.session_date) : it.purpose ?? ""}</span>
                  </span>
                  <span className="pl-eq">{[it.equipment, who.kind === "member" ? it.purpose : null].filter(Boolean).join(" · ")}</span>
                </button>
                {isOpen && (
                  <Detail id={it.id} memo={it.memo} lines={lines[it.id]} equipment={it.equipment}
                    onCopy={editing ? () => { setCopyErr(""); setAskCopy(it); } : undefined} />
                )}
              </div>
            );
          })}
          {items && items.length >= limit && (
            <button type="button" className="btn small" style={{ alignSelf: "center", marginTop: 10 }} onClick={() => setLimit((n) => n + 20)}>더 보기</button>
          )}
        </div>
      </aside>

      {askCopy && (
        <div className="modal-back" role="presentation" onClick={() => !copying && setAskCopy(null)}>
          <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="copy-title" onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => { if (e.key === "Escape" && !copying) setAskCopy(null); }}>
            <h3 id="copy-title">이 수업 전체를 복사할까요?</h3>
            <p>
              <strong>{whoLabel} {label(askCopy)}</strong>의 동작 세트 전체를 지금 수업으로 가져옵니다.<br />
              지금 수업에 있는 동작 세트는 <strong>모두 지워지고</strong> 바로 저장됩니다(저장하지 않은 수정 내용도 사라집니다).
              {kind === "group" ? "날짜·시간·수업 메모·참석 회원은" : "회차·날짜·시간·수업 메모는"} 그대로입니다.
            </p>
            {copyErr && <p className="err">복사하지 못했습니다: {copyErr}</p>}
            <div className="modal-actions">
              <button type="button" className="btn" autoFocus disabled={copying} onClick={() => setAskCopy(null)}>취소</button>
              <button type="button" className="btn primary" disabled={copying} onClick={() => copyAll(askCopy)}>{copying ? "복사하는 중…" : "전체 복사"}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function Detail({ id, memo, lines, equipment, onCopy }: { id: number; memo: string | null; lines?: Line[]; equipment: string | null; onCopy?: () => void }) {
  if (!lines) return <div className="row muted pl-body" style={{ gap: 8 }}><span className="spinner small" aria-hidden />불러오는 중…</div>;
  const groups: { order: string; part: string; eq: string; memo: string; items: Line[] }[] = [];
  for (const l of lines) {
    if (!(l.content ?? "").trim() && !(l.setup ?? "").trim()) continue;
    const order = l.block_order ?? "";
    const last = groups[groups.length - 1];
    if (last && sameSet({ block_order: last.order, body_part: last.part, set_equipment: last.eq, set_note: last.memo }, l)) { last.items.push(l); if (!last.part && l.body_part) last.part = l.body_part; if (!last.eq && l.set_equipment) last.eq = l.set_equipment; if (!last.memo && l.set_note) last.memo = l.set_note; }
    else groups.push({ order, part: l.body_part ?? "", eq: l.set_equipment ?? "", memo: l.set_note ?? "", items: [l] });
  }
  const orders = autoOrders(groups.map((g) => ({ part: g.part, order: g.order })));
  return (
    <div className="pl-body">
      {onCopy && groups.length > 0 && (
        <button type="button" className="btn primary small" style={{ alignSelf: "flex-start", marginBottom: 6 }} onClick={onCopy}>이 수업 전체 복사</button>
      )}
      {memo && <div className="muted" style={{ fontSize: 12, marginBottom: 6 }}>메모: {memo}</div>}
      {groups.length === 0 && <div className="muted" style={{ fontSize: 13 }}>적힌 동작이 없습니다.</div>}
      {groups.map((g, i) => (
        <div key={i} className="pl-block">
          <div className="pl-block-head"><span className="set-no">{orders[i]}</span><SetTitle size="sm" part={g.part} equipment={g.eq || equipment} memo={g.memo} stretch={orders[i] === "*"} /></div>
          {g.items.map((l, j, arr) => (
            <div key={j} className={l.line_type === "동작" ? "pl-line" : "pl-line setup"}>
              {l.line_type === "동작" ? `${seqNumbers(arr)[j]}) ` : "세팅 · "}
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
