"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { deleteSession } from "@/lib/actions";
import { blockSignature, hitForbidden } from "@/lib/util";
import { blockKind, blockName, createBlock, fetchBlockLines, type BlockMeta } from "@/lib/blocks";

type Line = { key: number; block_order: string; body_part: string; setup: string; line_type: string; step_no: number | null; content: string; note: string; src: number | null };
type Session = { id: number; kind: string; session_no: number | null; session_date: string | null; class_time?: string | null; equipment: string | null; purpose: string | null; memo: string | null; status: string };
type Raw = { block_order: string | null; body_part: string | null; setup: string | null; line_type: string; step_no: number | null; content: string | null; note: string | null; source_block_id?: number | null };
export type SourceInfo = Record<number, { name: string; sig: string }>;

let seq = 1;
const toLine = (r: Partial<Raw>): Line => ({
  key: seq++, block_order: r.block_order ?? "", body_part: r.body_part ?? "", setup: r.setup ?? "",
  line_type: r.line_type ?? "동작", step_no: r.step_no ?? null, content: r.content ?? "", note: r.note ?? "", src: r.source_block_id ?? null,
});

type Att = { id: number; class_time: string | null; attendee: string | null; tag: string | null };
/** 을/를 by the last syllable (digits read in Korean). */
function eulReul(word: string) {
  const c = word.trim().slice(-1);
  if (/[0-9]/.test(c)) return "013678".includes(c) ? "을" : "를";
  const code = c.charCodeAt(0) - 0xac00;
  if (code < 0 || code > 11171) return "을(를)";
  return code % 28 ? "을" : "를";
}
const GROUP_TIMES = ["09:10", "10:10", "11:10", "12:10", "13:10", "14:10", "15:10"];

export default function SessionEditor({ session, initialLines, forbidden, names, blocks: initialBlocks, sources: initialSources, originLabel, attendance = [], peopleNames = [], label = "이 수업", back = "/", slotTime = null }: {
  session: Session; initialLines: Raw[]; forbidden: string[]; names: string[]; blocks: BlockMeta[]; sources: SourceInfo; originLabel: string;
  attendance?: Att[]; peopleNames?: string[]; label?: string; back?: string; slotTime?: string | null;
}) {
  const router = useRouter();
  const [head, setHead] = useState({
    session_no: session.session_no?.toString() ?? "", session_date: session.session_date ?? "", class_time: session.class_time ?? "",
    equipment: session.equipment ?? "", purpose: session.purpose ?? "", memo: session.memo ?? "",
  });
  const [lines, setLines] = useState<Line[]>(() => initialLines.map(toLine));
  // group class: attendees for this class's time (rows recorded under other times are kept as they are)
  // attendance time this screen edits: the class time, or the chosen slot of an all-day group class
  const attTime = session.class_time ?? slotTime ?? null;
  const sameTime = (a: Att) => (a.class_time ?? "") === (attTime ?? "");
  const [attendees, setAttendees] = useState<string[]>(() => attendance.filter((a) => sameTime(a) && a.attendee).map((a) => a.attendee as string));
  const [personDraft, setPersonDraft] = useState("");
  const otherTimes = [...attendance.filter((a) => !sameTime(a) && a.attendee).reduce((m, a) => {
    const t = a.class_time ?? "시간 미정"; m.set(t, [...(m.get(t) ?? []), a.attendee as string]); return m;
  }, new Map<string, string[]>()).entries()].sort(([a], [b]) => a.localeCompare(b));
  const addPeople = (text: string) => {
    const names = text.split(/[,，、/]+/).map((x) => x.trim()).filter(Boolean);
    if (!names.length) return;
    setAttendees((cur) => [...cur, ...names.filter((n) => !cur.includes(n))]);
    setPersonDraft("");
    dirty();
  };
  const [blocks, setBlocks] = useState<BlockMeta[]>(initialBlocks);
  const [sources, setSources] = useState<SourceInfo>(initialSources);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [err, setErr] = useState("");
  const [pick, setPick] = useState("");
  const [picking, setPicking] = useState(false);
  const [saveAs, setSaveAs] = useState<{ order: string; first: number; part: string; equipment: string; note: string } | null>(null);
  const [blockMsg, setBlockMsg] = useState("");
  const [changed, setChanged] = useState(false);
  const dirty = () => { setStatus("idle"); setChanged(true); };
  // in-app confirm dialog for 저장 / 취소 / 삭제
  const [ask, setAsk] = useState<null | "save" | "cancel" | "delete">(null);
  const [toast, setToast] = useState("");
  const [deleting, setDeleting] = useState(false);
  const view = `/sessions/${session.id}${slotTime ? `?t=${slotTime}` : ""}`;
  async function confirmSave() {
    setAsk(null);
    if (await save()) { setToast("저장했습니다."); setTimeout(() => router.push(view), 700); }
  }
  function confirmCancel() { setAsk(null); router.push(view); }
  async function confirmDelete() {
    setDeleting(true);
    const f = new FormData(); f.set("id", String(session.id)); f.set("back", back);
    try { await deleteSession(f); } catch (e) { if (!(e instanceof Error && /NEXT_REDIRECT/.test(e.message))) { setDeleting(false); setAsk(null); setErr("삭제하지 못했습니다."); } }
  }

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
  const addAfter = (key: number) => {
    setLines((ls) => {
      const i = ls.findIndex((l) => l.key === key);
      const base = ls[i];
      const nl = toLine({ block_order: base.block_order, body_part: base.body_part, line_type: "동작", step_no: base.step_no != null ? base.step_no + 1 : 1, source_block_id: base.src });
      const c = [...ls]; c.splice(i + 1, 0, nl); return c;
    });
    dirty();
  };
  const nextOrder = (kind: string) => {
    if (kind === "stretch") return "*";
    const nums = lines.map((l) => Number(l.block_order)).filter((n) => !Number.isNaN(n) && n > 0);
    return String((nums.length ? Math.max(...nums) : 0) + 1);
  };

  /** Add a block from the library (exact name match), or start an empty block named after what was typed. */
  async function addBlock(kind?: "stretch" | "main") {
    const name = pick.trim();
    const found = kind ? undefined : blocks.find((b) => b.name === name);
    setBlockMsg("");
    if (found) {
      setPicking(true);
      try {
        const bl = await fetchBlockLines(found.id);
        const order = nextOrder(found.kind);
        const add = bl.map((l) => toLine({ ...l, block_order: order, body_part: found.body_part, source_block_id: found.id }));
        setLines((ls) => [...ls, ...(add.length ? add : [toLine({ block_order: order, body_part: found.body_part, step_no: 1, source_block_id: found.id })])]);
        setSources((s) => ({ ...s, [found.id]: { name: found.name, sig: blockSignature(bl) } }));
        setPick("");
        dirty();
      } catch (e) {
        setBlockMsg(e instanceof Error ? e.message : "동작 세트를 불러오지 못했습니다.");
      } finally {
        setPicking(false);
      }
      return;
    }
    const order = nextOrder(kind ?? "main");
    setLines((ls) => [...ls, toLine({ block_order: order, body_part: kind ? "" : name, step_no: 1 })]);
    if (!kind && name) setBlockMsg(`"${name}" 동작 세트가 라이브러리에 없어 빈 동작 세트로 시작합니다. 다 쓴 뒤 "동작 세트로 저장"을 누르면 라이브러리에 추가됩니다.`);
    setPick("");
    dirty();
  }

  // consecutive lines that share a block marker form one block, as on paper / in the excel layout
  const groups = useMemo(() => {
    const out: { order: string; part: string; items: Line[]; src: number | null }[] = [];
    for (const l of lines) {
      const last = out[out.length - 1];
      if (last && last.order === l.block_order) last.items.push(l);
      else out.push({ order: l.block_order, part: l.body_part, items: [l], src: null });
    }
    for (const g of out) {
      const s = g.items[0]?.src ?? null;
      g.src = s != null && g.items.every((l) => l.src === s) ? s : null;
    }
    return out;
  }, [lines]);

  // whole-block operations: split lines into consecutive blocks, act, then renumber numbered blocks 1..n
  const splitBlocks = (ls: Line[]) => {
    const out: Line[][] = [];
    for (const l of ls) {
      const last = out[out.length - 1];
      if (last && last[0].block_order === l.block_order) last.push(l); else out.push([l]);
    }
    return out;
  };
  const renumber = (blocks: Line[][]) => {
    let n = 0;
    return blocks.flatMap((b) => {
      const o = b[0].block_order.trim();
      if (o === "*" || (o !== "" && Number.isNaN(Number(o)))) return b;
      n += 1;
      return b.map((l) => ({ ...l, block_order: String(n) }));
    });
  };
  const moveBlock = (i: number, d: -1 | 1) => {
    setLines((ls) => {
      const b = splitBlocks(ls);
      const j = i + d;
      if (j < 0 || j >= b.length) return ls;
      [b[i], b[j]] = [b[j], b[i]];
      return renumber(b);
    });
    dirty();
  };
  const [askBlock, setAskBlock] = useState<number | null>(null);
  const removeBlock = (i: number) => {
    setLines((ls) => renumber(splitBlocks(ls).filter((_, k) => k !== i)));
    setAskBlock(null);
    dirty();
  };

  async function save(_unused?: boolean, current = lines): Promise<boolean> {
    setStatus("saving"); setErr("");
    const supabase = createClient();
    const upd = await supabase.from("sessions").update({
      session_no: head.session_no ? Number(head.session_no) : null,
      session_date: head.session_date || null,
      equipment: head.equipment || null, purpose: head.purpose || null, memo: head.memo || null,
      class_time: head.class_time || null,
    }).eq("id", session.id);
    if (upd.error) { setStatus("error"); setErr(upd.error.message); return false; }
    const del = await supabase.from("session_lines").delete().eq("session_id", session.id);
    if (del.error) { setStatus("error"); setErr(del.error.message); return false; }
    const rows = current
      .filter((l) => l.content.trim() || l.note.trim() || l.setup.trim() || l.body_part.trim())
      .map((l, i) => ({
        session_id: session.id, line_no: i + 1, block_order: l.block_order || null, body_part: l.body_part || null,
        setup: l.setup || null, line_type: l.line_type, step_no: l.step_no, content: l.content || null, note: l.note || null,
        source_block_id: l.src,
      }));
    if (rows.length) {
      const ins = await supabase.from("session_lines").insert(rows);
      if (ins.error) { setStatus("error"); setErr(ins.error.message); return false; }
    }
    if (session.kind === "group") {
      const tagOf = new Map(attendance.filter(sameTime).map((a) => [a.attendee ?? "", a.tag]));
      let delq = supabase.from("attendance").delete().eq("session_id", session.id);
      delq = attTime ? delq.eq("class_time", attTime) : delq.is("class_time", null);
      const da = await delq;
      if (da.error) { setStatus("error"); setErr(da.error.message); return false; }
      if (attendees.length) {
        const ia = await supabase.from("attendance").insert(attendees.map((n) => ({ session_id: session.id, class_time: head.class_time || slotTime || null, attendee: n, tag: tagOf.get(n) ?? null })));
        if (ia.error) { setStatus("error"); setErr(ia.error.message); return false; }
      }
    }
    setStatus("saved");
    setChanged(false);
    router.refresh();
    return true;
  }

  /** Save one block of this lesson to the library as a new block, then link the lesson's lines to it. */
  async function saveGroupAsBlock() {
    if (!saveAs) return;
    const name = blockName(saveAs.part, saveAs.equipment, saveAs.note);
    if (!saveAs.part.trim()) { setBlockMsg("운동부위를 입력하세요."); return; }
    const g = groups.find((x) => x.items[0]?.key === saveAs.first);
    if (!g) return;
    setBlockMsg("");
    try {
      const kind = blockKind(saveAs.part);
      const id = await createBlock(
        { name, body_part: saveAs.part.trim(), kind, equipment: saveAs.equipment.trim() || null, note: saveAs.note.trim() || null, source: "수업에서 저장", origin: originLabel },
        g.items,
      );
      const keys = new Set(g.items.map((l) => l.key));
      const next = lines.map((l) => (keys.has(l.key) ? { ...l, src: id } : l));
      setLines(next);
      setSources((s) => ({ ...s, [id]: { name, sig: blockSignature(g.items) } }));
      setBlocks((b) => [...b, { id, name, body_part: saveAs.part.trim(), kind }]);
      setBlockMsg(`"${name}" 동작 세트를 라이브러리에 추가했습니다.`);
      setSaveAs(null);
      await save(false, next);
    } catch (e) {
      setBlockMsg(e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e));
    }
  }

  const flagged = lines.filter((l) => hitForbidden(l.content, forbidden)).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <datalist id="ex-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
      <datalist id="block-names">{blocks.map((b) => <option key={b.id} value={b.name}>{b.kind === "stretch" ? "스트레칭" : b.body_part ?? ""}</option>)}</datalist>

      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div className="row">
          {session.kind === "personal" && (
            <label className="field" style={{ width: 90 }}>회차<input className="input" inputMode="numeric" value={head.session_no} onChange={(e) => { setHead({ ...head, session_no: e.target.value }); dirty(); }} /></label>
          )}
          <label className="field" style={{ width: 170 }}>날짜<input className="input" type="date" value={head.session_date} onChange={(e) => { setHead({ ...head, session_date: e.target.value }); dirty(); }} /></label>
          {session.kind !== "group" && (
            <label className="field" style={{ width: 140 }}>시간
              <input className="input" type="time" step={600} value={head.class_time} onChange={(e) => { setHead({ ...head, class_time: e.target.value }); dirty(); }} />
            </label>
          )}
          {session.kind === "group" && (
            <label className="field" style={{ width: 140 }} >시간
              <select className="select" value={head.class_time} onChange={(e) => { setHead({ ...head, class_time: e.target.value }); dirty(); }}>
                {!head.class_time && <option value="" disabled>시간 선택</option>}
                {[...new Set([...GROUP_TIMES, ...(head.class_time ? [head.class_time] : [])])].sort().map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
          )}
          <label className="field" style={{ flex: "1 1 220px" }}>기구<input className="input" value={head.equipment} onChange={(e) => { setHead({ ...head, equipment: e.target.value }); dirty(); }} placeholder="예: 캐딜락 / 리포머" /></label>
        </div>
        <div className="row">
          <label className="field" style={{ flex: "2 1 260px" }}>목적<input className="input" value={head.purpose} onChange={(e) => { setHead({ ...head, purpose: e.target.value }); dirty(); }} /></label>
          <label className="field" style={{ flex: "1 1 100%" }}>수업 메모<textarea className="input" rows={2} value={head.memo} onChange={(e) => { setHead({ ...head, memo: e.target.value }); dirty(); }} placeholder="수업 후 메모 — 컨디션, 잘된·힘들어한 동작, 다음 수업에 할 것 등" /></label>
        </div>
        {session.kind === "group" && (
          <div className="field">
            <span>참석 회원 <span className="muted" style={{ fontWeight: 400 }}>{attendees.length}명{head.class_time || slotTime ? ` · ${head.class_time || slotTime}` : ""}</span></span>
            <datalist id="people-names">{peopleNames.map((n) => <option key={n} value={n} />)}</datalist>
            <div className="people-box">
              {attendees.map((n) => (
                <span key={n} className="chip accent">
                  {n}
                  <button type="button" className="chip-x" aria-label={`${n} 빼기`} onClick={() => { setAttendees((cur) => cur.filter((x) => x !== n)); dirty(); }}>✕</button>
                </span>
              ))}
              <input className="people-input" list="people-names" value={personDraft} placeholder={attendees.length ? "이름 추가" : "회원 이름 입력 (Enter로 추가, 여러 명은 쉼표)"} aria-label="참석 회원 추가"
                onChange={(e) => setPersonDraft(e.target.value)}
                onKeyDown={(e) => { if ((e.key === "Enter" || e.key === ",") && !e.nativeEvent.isComposing) { e.preventDefault(); addPeople(personDraft); } }}
                onBlur={() => personDraft.trim() && addPeople(personDraft)} />
            </div>
            {!slotTime && otherTimes.length > 0 && (
              <div className="muted" style={{ fontSize: 12 }}>
                다른 시간대 기존 출석(그대로 유지): {otherTimes.map(([t, ns]) => `${t} ${ns.join(", ")}`).join(" · ")}
              </div>
            )}
          </div>
        )}
      </section>

      {flagged > 0 && <div className="warn">이 회원의 금기·주의에 걸리는 동작이 {flagged}개 있습니다. 주황색 칸을 확인하세요.</div>}

      {groups.map((g, gi) => {
        const srcInfo = g.src != null ? sources[g.src] : undefined;
        const modified = srcInfo ? blockSignature(g.items) !== srcInfo.sig : false;
        const hasContent = g.items.some((l) => l.content.trim());
        const first = g.items[0].key;
        return (
          <section key={first} className="block">
            <div className="row" style={{ gap: 8, padding: "2px 4px 8px" }}>
              <input className="input" aria-label="동작 세트 순서" value={g.order} onChange={(e) => g.items.forEach((l) => set(l.key, { block_order: e.target.value }))} style={{ width: 54, fontWeight: 700, textAlign: "center" }} />
              <input className="input" aria-label="운동부위" value={g.part} placeholder="운동부위 (예: 코어)" onChange={(e) => g.items.forEach((l) => set(l.key, { body_part: e.target.value }))} style={{ maxWidth: 240, fontWeight: 700 }} />
              {srcInfo && <span className="chip accent" title="라이브러리에서 불러온 동작 세트">동작 세트: {srcInfo.name}</span>}
              {modified && <span className="chip warn">수정됨</span>}
              <span style={{ flex: 1 }} />
              <span className="row block-tools" style={{ gap: 4 }}>
                <button type="button" className="btn small icon" title="동작 세트를 위로" aria-label="동작 세트를 위로" disabled={gi === 0} onClick={() => moveBlock(gi, -1)}>▲</button>
                <button type="button" className="btn small icon" title="동작 세트를 아래로" aria-label="동작 세트를 아래로" disabled={gi === groups.length - 1} onClick={() => moveBlock(gi, 1)}>▼</button>
                <button type="button" className="btn small danger" title="이 동작 세트 통째로 삭제" onClick={() => setAskBlock(gi)}>세트 삭제</button>
              </span>
              {hasContent && (!srcInfo || modified) && (
                <button type="button" className="btn small" onClick={() => { setBlockMsg(""); setSaveAs({
                  order: g.order, first,
                  part: g.part || (g.order === "*" ? "스트레칭" : ""), equipment: head.equipment ?? "", note: modified ? "수정" : "",
                }); }}>{modified ? "새 동작 세트로 저장" : "동작 세트로 저장"}</button>
              )}
            </div>
            {saveAs?.first === first && (
              <form className="saveas" onSubmit={(e) => { e.preventDefault(); saveGroupAsBlock(); }}>
                <label className="field">운동부위<input className="input" autoFocus value={saveAs.part} onChange={(e) => setSaveAs({ ...saveAs, part: e.target.value })} placeholder="예: 코어" /></label>
                <label className="field">기구<input className="input" value={saveAs.equipment} onChange={(e) => setSaveAs({ ...saveAs, equipment: e.target.value })} placeholder="예: 리포머" /></label>
                <label className="field" style={{ flex: "2 1 200px" }}>메모<input className="input" value={saveAs.note} onChange={(e) => setSaveAs({ ...saveAs, note: e.target.value })} placeholder="예: 초급, 데드버그 시리즈" /></label>
                <div className="saveas-foot">
                  <span className="muted" style={{ fontSize: 13 }}>이름: <strong style={{ color: "var(--ink)" }}>{blockName(saveAs.part, saveAs.equipment, saveAs.note) || "—"}</strong></span>
                  <button className="btn primary small">라이브러리에 추가</button>
                  <button type="button" className="btn small" onClick={() => setSaveAs(null)}>취소</button>
                </div>
              </form>
            )}
            {g.items.map((l) => {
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
            <button type="button" className="btn ghost small" style={{ marginTop: 8 }} onClick={() => addAfter(g.items[g.items.length - 1].key)}>+ 이 동작 세트에 줄 추가</button>
          </section>
        );
      })}

      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <form className="row" style={{ gap: 8, flexWrap: "nowrap" }} onSubmit={(e) => { e.preventDefault(); addBlock(); }}>
          <input className="input" list="block-names" aria-label="동작 세트 이름" value={pick} onChange={(e) => setPick(e.target.value)} placeholder="동작 세트 이름 입력 — 라이브러리 동작 세트가 자동완성됩니다" />
          <button className="btn primary" disabled={picking || !pick.trim()}>{picking ? "불러오는 중…" : "동작 세트 추가"}</button>
        </form>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn ghost small" onClick={() => addBlock("stretch")}>+ 빈 스트레칭 동작 세트</button>
          <button type="button" className="btn ghost small" onClick={() => addBlock("main")}>+ 빈 메인 동작 세트</button>
          {blockMsg && <span className="muted">{blockMsg}</span>}
        </div>
      </section>

      <div className="row" style={{ position: "sticky", bottom: 0, background: "var(--bg)", padding: "12px 0", gap: 10, borderTop: "1px solid var(--line)", zIndex: 5 }}>
        <button type="button" className="btn primary" disabled={status === "saving"} onClick={() => setAsk("save")}>{status === "saving" ? "저장 중…" : "저장"}</button>
        <button type="button" className="btn" onClick={() => (changed ? setAsk("cancel") : router.push(view))}>취소</button>
        <span className="muted" style={{ marginLeft: 8 }}>{toast || (status === "saved" ? "저장됨" : changed ? "저장하지 않은 변경이 있습니다" : "")}</span>
        {err && <span className="err">{err}</span>}
      </div>

      {askBlock !== null && groups[askBlock] && (
        <div className="modal-back" role="presentation" onClick={() => setAskBlock(null)}>
          <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="askb-title" onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => { if (e.key === "Escape") setAskBlock(null); }}>
            <h3 id="askb-title">이 동작 세트를 삭제할까요?</h3>
            <p>
              <strong>{(() => { const g = groups[askBlock]; if (g.order === "*") return /스트레칭|쿨다운/.test(g.part) ? g.part : ["스트레칭", g.part].filter(Boolean).join(" · "); return [`${g.order}번`, g.part].filter(Boolean).join(" · "); })()}</strong>의 줄 {groups[askBlock].items.length}개를 이 수업에서 뺍니다.
              동작 세트 라이브러리에는 영향이 없고, "저장"을 누르기 전까지는 "취소"로 되돌릴 수 있습니다.
            </p>
            <div className="modal-actions">
              <button type="button" className="btn" autoFocus onClick={() => setAskBlock(null)}>취소</button>
              <button type="button" className="btn danger solid" onClick={() => removeBlock(askBlock)}>세트 삭제</button>
            </div>
          </div>
        </div>
      )}

      {ask && (
        <div className="modal-back" role="presentation" onClick={() => !deleting && setAsk(null)}>
          <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="ask-title" onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => { if (e.key === "Escape" && !deleting) setAsk(null); }}>
            {ask === "save" && (<>
              <h3 id="ask-title">저장할까요?</h3>
              <p>{label}의 날짜·시간·내용{session.kind === "group" ? "·참석 회원" : ""}{session.kind === "group" ? "을" : "을"} 지금 입력한 대로 저장합니다.</p>
              <div className="modal-actions">
                <button type="button" className="btn" onClick={() => setAsk(null)}>계속 수정</button>
                <button type="button" className="btn primary" autoFocus onClick={confirmSave}>저장</button>
              </div>
            </>)}
            {ask === "cancel" && (<>
              <h3 id="ask-title">수정을 취소할까요?</h3>
              <p>저장하지 않은 변경 내용은 사라지고 수업 보기 화면으로 돌아갑니다.</p>
              <div className="modal-actions">
                <button type="button" className="btn" autoFocus onClick={() => setAsk(null)}>계속 수정</button>
                <button type="button" className="btn primary" onClick={confirmCancel}>변경 버리고 나가기</button>
              </div>
            </>)}
            {ask === "delete" && (<>
              <h3 id="ask-title">{label}{eulReul(label)} 삭제할까요?</h3>
              <p>{session.kind === "group" ? "이 수업의 동작 시퀀스와 참석 회원 기록이" : "이 수업의 동작 시퀀스가"} 함께 삭제되며, 되돌릴 수 없습니다.</p>
              <div className="modal-actions">
                <button type="button" className="btn" autoFocus disabled={deleting} onClick={() => setAsk(null)}>취소</button>
                <button type="button" className="btn danger solid" disabled={deleting} onClick={confirmDelete}>{deleting ? "삭제 중…" : "삭제"}</button>
              </div>
            </>)}
          </div>
        </div>
      )}
    </div>
  );
}
