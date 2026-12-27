"use client";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { cleanPart, hitForbidden, lessonSetName, sameSet, seqNumbers } from "@/lib/util";
import { addMove, moveKey, prettyMove, registerMoves, type Move } from "@/lib/moves";
import { useSetDrag } from "@/lib/useSetDrag";
import MovePicker from "@/components/MovePicker";
import { startNavProgress } from "@/components/NavProgress";
import SetTitle from "@/components/SetTitle";
import { blockKind, createBlock, fetchBlockLines, replaceBlockLines, type BlockMeta } from "@/lib/blocks";

/** One line of the lesson. bid = which 동작 세트 (block) it belongs to, stable while editing. */
type Line = { key: number; bid: number; block_order: string; body_part: string; set_equipment: string; set_note: string; setup: string; line_type: string; step_no: number | null; content: string; note: string; src: number | null };
type Session = { id: number; kind: string; session_no: number | null; session_date: string | null; class_time?: string | null; equipment: string | null; purpose: string | null; memo: string | null; status: string };
type Raw = { block_order: string | null; body_part: string | null; set_equipment?: string | null; set_note?: string | null; setup: string | null; line_type: string; step_no: number | null; content: string | null; note: string | null; source_block_id?: number | null };
export type SourceInfo = Record<number, { name: string; sig: string }>;

let seq = 1;
let bseq = 1;
const toLine = (r: Partial<Raw>, bid: number): Line => ({
  key: seq++, bid, block_order: r.block_order ?? "", body_part: r.body_part ?? "", set_equipment: r.set_equipment ?? "", set_note: r.set_note ?? "", setup: r.setup ?? "",
  line_type: r.line_type ?? "동작", step_no: r.step_no ?? null, content: r.content ?? "", note: r.note ?? "", src: r.source_block_id ?? null,
});
/** 세트의 운동부위. 비어 있어도 원래 "*" 세트면 스트레칭. */
const partOf = (g: { part: string; order: string }) => cleanPart(g.part) || (g.order === "*" ? "스트레칭" : "");
const hasText = (l: Line) => !!(l.content.trim() || l.note.trim() || l.setup.trim());
/** What gets compared to decide whether a 동작 세트 changed since it was last saved. */
const sigOf = (ls: Line[]) => JSON.stringify(ls.filter((l) => hasText(l) || l.body_part.trim()).map((l) => [
  l.body_part.trim(), l.set_equipment.trim(), l.set_note.trim(), l.line_type, l.setup.trim(), l.content.trim(), l.note.trim(),
]));

type Att = { id: number; class_time: string | null; attendee: string | null; tag: string | null };
const GROUP_TIMES = ["09:10", "10:10", "11:10", "12:10", "13:10", "14:10", "15:10"];

export default function SessionEditor({ session, initialLines, forbidden, names, blocks: initialBlocks, moves: initialMoves, originLabel, attendance = [], peopleNames = [], slotTime = null }: {
  session: Session; initialLines: Raw[]; forbidden: string[]; names: string[]; blocks: BlockMeta[]; moves: Move[]; sources?: SourceInfo; originLabel: string;
  attendance?: Att[]; peopleNames?: string[]; label?: string; back?: string; slotTime?: string | null;
}) {
  const router = useRouter();
  const view = `/sessions/${session.id}${slotTime ? `?t=${slotTime}` : ""}`;
  // 수정 마치기: 보기 화면이 뜰 때까지 상단 진행 바와 버튼의 "불러오는 중…"을 보여 줌
  const [leaving, startLeaving] = useTransition();
  const leave = () => { startNavProgress(); startLeaving(() => router.push(view)); };
  const leavingLabel = <><span className="spinner small" aria-hidden />불러오는 중…</>;

  // ── 수업 정보 (회차·날짜·시간·목적·메모·참석 회원) ──
  const initHead = {
    session_no: session.session_no?.toString() ?? "", session_date: session.session_date ?? "", class_time: session.class_time ?? "",
    purpose: session.purpose ?? "", memo: session.memo ?? "",
  };
  const [head, setHead] = useState(initHead);
  const [headSaved, setHeadSaved] = useState(initHead);
  const attTime = session.class_time ?? slotTime ?? null;
  const sameTime = (a: Att) => (a.class_time ?? "") === (attTime ?? "");
  const initAtt = attendance.filter((a) => sameTime(a) && a.attendee).map((a) => a.attendee as string);
  const [attendees, setAttendees] = useState<string[]>(initAtt);
  const [attSaved, setAttSaved] = useState<string[]>(initAtt);
  const [personDraft, setPersonDraft] = useState("");
  const otherTimes = [...attendance.filter((a) => !sameTime(a) && a.attendee).reduce((m, a) => {
    const t = a.class_time ?? "시간 미정"; m.set(t, [...(m.get(t) ?? []), a.attendee as string]); return m;
  }, new Map<string, string[]>()).entries()].sort(([a], [b]) => a.localeCompare(b));
  const addPeople = (text: string) => {
    const ns = text.split(/[,，、/]+/).map((x) => x.trim()).filter(Boolean);
    if (!ns.length) return;
    setAttendees((cur) => [...cur, ...ns.filter((n) => !cur.includes(n))]);
    setPersonDraft("");
  };
  const headDirty = JSON.stringify(head) !== JSON.stringify(headSaved) || JSON.stringify(attendees) !== JSON.stringify(attSaved);
  const [headState, setHeadState] = useState<{ busy?: boolean; msg?: string; err?: string }>({});

  // ── 동작 세트들 ──
  // the old lesson-wide 기구 is copied into each set that has none, so every set carries its own 기구
  const [lines, setLines] = useState<Line[]>(() => {
    const out: Line[] = [];
    let bid = 0;
    let key: Raw | undefined;
    for (const r of initialLines) {
      const k: Raw | undefined = key;
      if (!k || !sameSet(k, r)) { bid = bseq++; key = { ...r }; }
      else key = { ...k, body_part: k.body_part || r.body_part, set_equipment: k.set_equipment || r.set_equipment, set_note: k.set_note || r.set_note, source_block_id: k.source_block_id ?? r.source_block_id };
      out.push(toLine({ ...r, set_equipment: r.set_equipment || session.equipment || "" }, bid));
    }
    return out;
  });
  // last saved copy of each set (what the lesson holds in the database)
  const [saved, setSaved] = useState<Record<number, Line[]>>(() => {
    const m: Record<number, Line[]> = {};
    for (const l of lines) (m[l.bid] ??= []).push({ ...l });
    return m;
  });
  const [blocks, setBlocks] = useState<BlockMeta[]>(initialBlocks);
  // 수정 중인 세트(bid), 등록 동작 목록, 이번 수정에서 체크를 푼 동작(목록에 없던 것), 저장 안 한 신규 동작 수
  const [editing, setEditing] = useState<number[]>([]);
  const [moves, setMoves] = useState<Move[]>(initialMoves);
  const [dropped, setDropped] = useState<Record<number, Move[]>>({});
  const [pending, setPending] = useState<Record<number, number>>({});
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pick, setPick] = useState("");
  const [pickPart, setPickPart] = useState("");
  const [pickOpenId, setPickOpenId] = useState<number | null>(null);
  const [pickLines, setPickLines] = useState<Record<number, { line_type: string; content: string | null; setup: string | null; note: string | null }[] | "err">>({});
  async function togglePick(id: number) {
    if (pickOpenId === id) { setPickOpenId(null); return; }
    setPickOpenId(id);
    if (pickLines[id]) return;
    try { const bl = await fetchBlockLines(id); setPickLines((m) => ({ ...m, [id]: bl })); }
    catch { setPickLines((m) => ({ ...m, [id]: "err" })); }
  }
  const [picking, setPicking] = useState(false);
  const [blockMsg, setBlockMsg] = useState("");
  const [setState, setSetState] = useState<Record<number, { busy?: boolean; msg?: string; err?: string }>>({});
  const [askBlock, setAskBlock] = useState<number | null>(null);
  const [askLeave, setAskLeave] = useState(false);

  const groups = useMemo(() => {
    const out: { bid: number; order: string; part: string; eq: string; memo: string; items: Line[] }[] = [];
    for (const l of lines) {
      const last = out[out.length - 1];
      if (last && last.bid === l.bid) last.items.push(l);
      else out.push({ bid: l.bid, order: l.block_order, part: l.body_part, eq: l.set_equipment, memo: l.set_note, items: [l] });
    }
    return out;
  }, [lines]);
  const isDirty = (bid: number, items: Line[]) => (saved[bid] ? sigOf(items) !== sigOf(saved[bid]) : items.some(hasText));
  const anyDirty = headDirty || groups.some((g) => isDirty(g.bid, g.items) || (pending[g.bid] ?? 0) > 0);

  useEffect(() => {
    if (!anyDirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [anyDirty]);

  const set = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const setGroup = (bid: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.bid === bid ? { ...l, ...patch } : l)));
  const metaOf = (l: Line): Partial<Raw> => ({ block_order: l.block_order, body_part: l.body_part, set_equipment: l.set_equipment, set_note: l.set_note, source_block_id: l.src });
  /** Swap the lines of one set, keeping its place. A set always keeps at least one (blank) line, or it would disappear. */
  const withSet = (ls: Line[], bid: number, change: (items: Line[]) => Line[]) => {
    const i = ls.findIndex((l) => l.bid === bid);
    if (i < 0) return ls;
    const items = ls.filter((l) => l.bid === bid);
    const next = change(items);
    const others = ls.filter((l) => l.bid !== bid);
    return [...others.slice(0, i), ...(next.length ? next : [toLine({ ...metaOf(items[0]), step_no: 1 }, bid)]), ...others.slice(i)];
  };
  const check = (bid: number, m: Move) => setLines((ls) => withSet(ls, bid, (items) => [
    ...items.filter(hasText), toLine({ ...metaOf(items[0]), content: m.content, note: m.note }, bid),
  ]));
  const uncheck = (bid: number, key: number) => {
    const l = lines.find((x) => x.key === key);
    const k = moveKey(l?.content);
    // the lesson's own move, or one that is in no list yet, stays on offer below and 수정 완료 registers it;
    // one just picked from another 운동부위 and taken off again does not
    const own = (saved[bid] ?? []).some((x) => moveKey(x.content) === k) || !moves.some((m) => moveKey(m.content) === k);
    if (l && k && own) setDropped((d) => ({ ...d, [bid]: [...(d[bid] ?? []), { id: -l.key, body_part: "", content: l.content.trim(), note: l.note.trim() || null }] }));
    setLines((ls) => withSet(ls, bid, (items) => items.filter((x) => x.key !== key)));
  };
  const reorder = (bid: number, keys: number[]) => setLines((ls) => withSet(ls, bid, (items) => [
    ...keys.flatMap((k) => items.filter((l) => l.key === k)), ...items.filter((l) => !keys.includes(l.key)),
  ]));

  const openSet = (bid: number) => { setEditing((e) => [...e, bid]); setMoved((m) => (m?.bid === bid ? null : m)); setSetState((s) => ({ ...s, [bid]: {} })); };
  const closeSet = (bid: number) => {
    setEditing((e) => e.filter((x) => x !== bid));
    setDropped((d) => ({ ...d, [bid]: [] }));
    setPending((p) => ({ ...p, [bid]: 0 }));
  };
  /** 취소: back to what the lesson holds; a set that was never saved goes away. */
  const cancelSet = (bid: number) => {
    const was = saved[bid];
    setLines((ls) => (was ? withSet(ls, bid, () => was.map((l) => ({ ...l }))) : ls.filter((l) => l.bid !== bid)));
    setSetState((s) => ({ ...s, [bid]: {} }));
    closeSet(bid);
  };
  const nextOrder = (kind: string) => {
    if (kind === "stretch") return "*";
    const nums = lines.map((l) => Number(l.block_order)).filter((n) => !Number.isNaN(n) && n > 0);
    return String((nums.length ? Math.max(...nums) : 0) + 1);
  };

  /** Add a set from the library (exact name), or an empty set, opened for editing. It is kept in the lesson once its 수정 완료 is pressed. */
  async function addBlock(kind?: "stretch" | "main", chosen?: BlockMeta) {
    const found = chosen;
    setBlockMsg("");
    const bid = bseq++;
    if (found) {
      setPicking(true);
      try {
        const bl = await fetchBlockLines(found.id);
        const meta = { block_order: nextOrder(found.kind), body_part: found.body_part, set_equipment: found.equipment ?? "", set_note: found.note ?? "", source_block_id: found.id };
        const add = bl.map((l) => toLine({ ...l, ...meta }, bid));
        setLines((ls) => [...ls, ...(add.length ? add : [toLine({ ...meta, step_no: 1 }, bid)])]);
        openSet(bid);
        setPickerOpen(false);
        setBlockMsg(`"${found.name}" 동작 세트를 넣었습니다. 그 세트의 "수정 완료"를 눌러야 수업에 저장됩니다.`);
      } catch (e) {
        setBlockMsg(e instanceof Error ? e.message : "동작 세트를 불러오지 못했습니다.");
      } finally {
        setPicking(false);
      }
      return;
    }
    setLines((ls) => [...ls, toLine({ block_order: nextOrder(kind ?? "main"), body_part: kind === "stretch" ? "스트레칭" : "", set_equipment: session.equipment ?? "", step_no: 1 }, bid)]);
    openSet(bid);
  }

  /** Write the lesson's lines: the given set as it is now, every other set as last saved (unsaved edits stay on screen). */
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  function persist(current: Line[], savedMap: Record<number, Line[]>, target: number | null) {
    // one at a time: writing replaces all lines of the lesson, so two at once could leave some twice
    const run = queue.current.then(() => writeLines(current, savedMap, target));
    queue.current = run.catch(() => undefined);
    return run;
  }
  async function writeLines(current: Line[], savedMap: Record<number, Line[]>, target: number | null) {
    const order: number[] = [];
    for (const l of current) if (!order.includes(l.bid)) order.push(l.bid);
    const perSet = order.map((bid) => (bid === target ? current.filter((l) => l.bid === bid) : savedMap[bid] ?? [])).filter((ls) => ls.length);
    // 순서는 위에서부터 1, 2, 3…; a set known only by the old "*" mark gets its 운동부위 written out
    const rowsSrc = perSet.flatMap((ls, k) => {
      const part = !ls.some((l) => l.body_part.trim()) && ls[0].block_order === "*" ? "스트레칭" : "";
      return ls.map((l) => ({ ...l, block_order: String(k + 1), body_part: l.body_part || part }));
    });
    const supabase = createClient();
    const del = await supabase.from("session_lines").delete().eq("session_id", session.id);
    if (del.error) throw new Error(del.error.message);
    const kept = rowsSrc.filter((l) => hasText(l) || l.body_part.trim());
    const count = new Map<number, number>();
    const rows = kept.map((l, i) => ({
      session_id: session.id, line_no: i + 1, block_order: l.block_order || null, body_part: l.body_part || null,
      set_equipment: l.set_equipment.trim() || null, set_note: l.set_note.trim() || null,
      setup: l.setup || null, line_type: l.line_type,
      step_no: l.line_type === "동작" ? (count.set(l.bid, (count.get(l.bid) ?? 0) + 1), count.get(l.bid)!) : null,
      content: l.content || null, note: l.note || null, source_block_id: l.src,
    }));
    if (rows.length) {
      const ins = await supabase.from("session_lines").insert(rows);
      if (ins.error) throw new Error(ins.error.message);
    }
  }

  /** 수정 완료: 바뀐 것이 있으면 체크한 동작만 수업과 동작 세트 라이브러리에 저장하고(같은 이름이 있으면 고치고 없으면 새로), 체크한 동작만 보이게 접음. */
  async function finishSet(bid: number) {
    const g = groups.find((x) => x.bid === bid);
    if (!g) return;
    if (saved[bid] && !isDirty(bid, g.items)) { closeSet(bid); return; }
    const part = partOf(g);
    if (!part) { setSetState((s) => ({ ...s, [bid]: { err: "운동부위를 입력하세요." } })); return; }
    const kept = g.items.filter(hasText);
    if (!kept.length && !saved[bid]) { setSetState((s) => ({ ...s, [bid]: { err: "동작을 하나 이상 체크하세요." } })); return; }
    const name = lessonSetName(part, g.order, g.eq, g.memo);
    setSetState((s) => ({ ...s, [bid]: { busy: true } }));
    try {
      const supabase = createClient();
      const body = { body_part: part, kind: blockKind(part), equipment: g.eq.trim() || null, note: g.memo.trim() || null };
      // first of all, so that a move whose check was taken off is still on offer next time
      const added = await registerMoves(part, [...kept, ...(dropped[bid] ?? [])], moves);
      if (added.length) setMoves((m) => [...m, ...added]);
      let id = g.items[0].src;
      let how = "넣은 동작이 없어 동작 세트 메뉴는 그대로 두었습니다";
      // a set left without moves only changes this lesson: it must not empty the library set of the same name
      if (kept.length) {
        const { data: same, error: qe } = await supabase.from("blocks").select("id").eq("name", name).limit(1);
        if (qe) throw new Error(qe.message);
        if (same?.length) {
          id = same[0].id;
          const up = await supabase.from("blocks").update(body).eq("id", id);
          if (up.error) throw new Error(up.error.message);
          await replaceBlockLines(same[0].id, kept);
          how = "동작 세트를 업데이트했습니다";
        } else {
          id = await createBlock({ name, ...body, source: "수업에서 저장", origin: originLabel }, kept);
          how = "새 동작 세트로 추가했습니다";
        }
      }
      const src = id;
      const next = withSet(lines, bid, () => kept).map((l) => (l.bid === bid ? { ...l, src, body_part: part } : l));
      await persist(next, saved, bid);
      setLines(next);
      setSaved((m) => ({ ...m, [bid]: next.filter((l) => l.bid === bid).map((l) => ({ ...l })) }));
      if (kept.length && src != null) setBlocks((b) => (b.some((x) => x.id === src) ? b.map((x) => (x.id === src ? { ...x, name, ...body } : x)) : [...b, { id: src, name, ...body }]));
      closeSet(bid);
      setSetState((s) => ({ ...s, [bid]: { msg: `저장했습니다 · ${how}` } }));
      router.refresh();
    } catch (e) {
      setSetState((s) => ({ ...s, [bid]: { err: e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e) } }));
    }
  }

  // 세트 끌어 옮기기 · 세트 삭제: the set list changes right away and is saved to the lesson at once
  const renumber = (ls: Line[]) => {
    const order: number[] = [];
    for (const l of ls) if (!order.includes(l.bid)) order.push(l.bid);
    let n = 0;
    const map = new Map<number, string>();
    for (const bid of order) {
      const o = (ls.find((l) => l.bid === bid)?.block_order ?? "").trim();
      if (o === "*" || (o !== "" && Number.isNaN(Number(o)))) map.set(bid, o); else map.set(bid, String(++n));
    }
    return { lines: ls.map((l) => ({ ...l, block_order: map.get(l.bid) ?? l.block_order })), map };
  };
  const [moved, setMoved] = useState<{ bid: number; msg?: string; err?: string } | null>(null);
  async function restructure(nextRaw: Line[], done: (err?: string) => void, dropped?: number) {
    const { lines: next, map } = renumber(nextRaw);
    const nextSaved: Record<number, Line[]> = {};
    for (const [k, v] of Object.entries(saved)) {
      const bid = Number(k);
      if (bid === dropped) continue;
      nextSaved[bid] = v.map((l) => ({ ...l, block_order: map.get(bid) ?? l.block_order }));
    }
    setLines(next);
    setSaved(nextSaved);
    try { await persist(next, nextSaved, null); done(); router.refresh(); }
    catch (e) { done(`저장하지 못했습니다: ${e instanceof Error ? e.message : String(e)}`); }
  }
  const placeSet = (bid: number, to: number) => {
    const gs = groups.filter((g) => g.bid !== bid).map((g) => g.items);
    gs.splice(to, 0, groups.find((g) => g.bid === bid)!.items);
    setMoved({ bid, msg: "세트 순서를 저장하는 중…" });
    restructure(gs.flat(), (err) => setMoved(err ? { bid, err } : { bid, msg: "세트 순서를 저장했습니다" }));
  };
  const dnd = useSetDrag(groups.map((g) => g.bid), placeSet);
  const removeBlock = (i: number) => {
    const bid = groups[i].bid;
    setAskBlock(null);
    restructure(lines.filter((l) => l.bid !== bid), (err) => setBlockMsg(err ?? "동작 세트를 삭제했습니다."), bid);
  };

  async function saveHead() {
    setHeadState({ busy: true });
    const supabase = createClient();
    const upd = await supabase.from("sessions").update({
      session_no: head.session_no ? Number(head.session_no) : null,
      session_date: head.session_date || null,
      purpose: head.purpose || null, memo: head.memo || null,
      class_time: head.class_time || null,
    }).eq("id", session.id);
    if (upd.error) { setHeadState({ err: upd.error.message }); return; }
    if (session.kind === "group") {
      const tagOf = new Map(attendance.filter(sameTime).map((a) => [a.attendee ?? "", a.tag]));
      let delq = supabase.from("attendance").delete().eq("session_id", session.id);
      delq = attTime ? delq.eq("class_time", attTime) : delq.is("class_time", null);
      const da = await delq;
      if (da.error) { setHeadState({ err: da.error.message }); return; }
      if (attendees.length) {
        const ia = await supabase.from("attendance").insert(attendees.map((n) => ({ session_id: session.id, class_time: head.class_time || slotTime || null, attendee: n, tag: tagOf.get(n) ?? null })));
        if (ia.error) { setHeadState({ err: ia.error.message }); return; }
      }
    }
    setHeadSaved(head);
    setAttSaved(attendees);
    setHeadState({ msg: "저장했습니다" });
    router.refresh();
  }

  /** 신규 동작 하나만 바로 등록 (세트 저장과 따로). */
  async function registerOne(part: string, content: string, note: string) {
    const m = await addMove(part, content, note);
    if (m) setMoves((ms) => [...ms, m]);
    return !!m;
  }

  const flagged = lines.filter((l) => hitForbidden(l.content, forbidden)).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <datalist id="ex-names">{names.map((n) => <option key={n} value={n} />)}</datalist>

      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div className="row">
          {session.kind === "personal" && (
            <label className="field" style={{ width: 90 }}>회차<input className="input" inputMode="numeric" value={head.session_no} onChange={(e) => setHead({ ...head, session_no: e.target.value })} /></label>
          )}
          <label className="field" style={{ width: 170 }}>날짜<input className="input" type="date" value={head.session_date} onChange={(e) => setHead({ ...head, session_date: e.target.value })} /></label>
          {session.kind !== "group" && (
            <label className="field" style={{ width: 140 }}>시간
              <input className="input" type="time" step={600} value={head.class_time} onChange={(e) => setHead({ ...head, class_time: e.target.value })} />
            </label>
          )}
          {session.kind === "group" && (
            <label className="field" style={{ width: 140 }}>시간
              <select className="select" value={head.class_time} onChange={(e) => setHead({ ...head, class_time: e.target.value })}>
                {!head.class_time && <option value="" disabled>시간 선택</option>}
                {[...new Set([...GROUP_TIMES, ...(head.class_time ? [head.class_time] : [])])].sort().map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
          )}
          <label className="field" style={{ flex: "2 1 260px" }}>목적<input className="input" value={head.purpose} onChange={(e) => setHead({ ...head, purpose: e.target.value })} /></label>
        </div>
        <label className="field">수업 메모<textarea className="input" rows={2} value={head.memo} onChange={(e) => setHead({ ...head, memo: e.target.value })} placeholder="수업 후 메모 — 컨디션, 잘된·힘들어한 동작, 다음 수업에 할 것 등" /></label>
        {session.kind === "group" && (
          <div className="field">
            <span>참석 회원 <span className="muted" style={{ fontWeight: 400 }}>{attendees.length}명{head.class_time || slotTime ? ` · ${head.class_time || slotTime}` : ""}</span></span>
            <datalist id="people-names">{peopleNames.map((n) => <option key={n} value={n} />)}</datalist>
            <div className="people-box">
              {attendees.map((n) => (
                <span key={n} className="chip accent">
                  {n}
                  <button type="button" className="chip-x" aria-label={`${n} 빼기`} onClick={() => setAttendees((cur) => cur.filter((x) => x !== n))}>✕</button>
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
        <div className="save-row">
          <button type="button" className="btn primary small" disabled={!headDirty || headState.busy} onClick={saveHead}>{headState.busy ? "저장 중…" : "저장"}</button>
          <span className={headState.err ? "err" : "muted"} style={{ fontSize: 13 }}>{headState.err ? `저장하지 못했습니다: ${headState.err}` : headDirty ? "저장하지 않은 변경이 있습니다" : headState.msg ?? ""}</span>
        </div>
      </section>

      {flagged > 0 && <div className="warn">이 회원의 금기·주의에 걸리는 동작이 {flagged}개 있습니다. 주황색 칸을 확인하세요.</div>}

      {groups.length > 0 && (
      <div>
      {groups.length > 1 && <p className="set-hint">동작 세트의 제목 줄을 끌어다 놓으면 세트 순서가 바뀝니다</p>}
      <div ref={dnd.listRef} className={dnd.dragging ? "set-list dragging" : "set-list"} style={dnd.listStyle}>
      {groups.map((g, gi) => {
        const st = setState[g.bid] ?? {};
        const no = dnd.number(g.bid, gi);
        const badge = <span className="set-order auto" aria-label={`동작 세트 ${no}`}>{no}</span>;
        const title = <SetTitle size="lg" part={g.part} equipment={g.eq} memo={g.memo} stretch={g.order === "*"} />;
        if (editing.includes(g.bid)) {
          const wait = pending[g.bid] ?? 0;
          const part = partOf(g);
          const offer = [...moves, ...(dropped[g.bid] ?? []).map((m) => ({ ...m, body_part: part }))];
          return (
            <section key={g.bid} ref={dnd.cardRef(g.bid)} className={`block set editing${dnd.cardClass(g.bid)}`} style={dnd.cardStyle(g.bid, gi)}>
              {dnd.dragging && <div className="set-view">{badge}{title}</div>}
              <div className="set-head">
                {badge}
                <div className="set-fields">
                  <label className="field">운동부위<input className="input" value={g.part} placeholder="예: 코어" onChange={(e) => setGroup(g.bid, { body_part: e.target.value })} /></label>
                  <label className="field">기구<input className="input" value={g.eq} placeholder="예: 리포머" onChange={(e) => setGroup(g.bid, { set_equipment: e.target.value })} /></label>
                  <label className="field set-memo">메모<input className="input" value={g.memo} placeholder="이름 뒤에 붙습니다 — 예: 초급, 데드버그 시리즈" onChange={(e) => setGroup(g.bid, { set_note: e.target.value })} /></label>
                </div>
              </div>
              <MovePicker part={part} items={g.items} moves={offer} forbidden={forbidden}
                onCheck={(m) => check(g.bid, m)} onUncheck={(key) => uncheck(g.bid, key)} onReorder={(keys) => reorder(g.bid, keys)} onPatch={set}
                onAdd={(content, note) => registerOne(part, content, note)}
                onPending={(n) => setPending((p) => ({ ...p, [g.bid]: n }))} />
              <div className="set-foot">
                <span className={st.err ? "err" : wait ? "set-wait" : "muted"}>{st.err ?? (wait ? `저장하지 않은 신규 동작 ${wait}개는 완료하면 사라집니다` : "")}</span>
                <button type="button" className="btn" disabled={st.busy} onClick={() => cancelSet(g.bid)}>취소</button>
                <button type="button" className="btn primary" disabled={st.busy} title="체크한 동작을 수업에 저장하고, 같은 이름의 동작 세트가 있으면 업데이트·없으면 새로 추가" onClick={() => finishSet(g.bid)}>{st.busy ? "저장 중…" : "수정 완료"}</button>
              </div>
            </section>
          );
        }
        const items = g.items.filter(hasText);
        const nums = seqNumbers(items);
        return (
          <section key={g.bid} ref={dnd.cardRef(g.bid)} className={`block set${dnd.cardClass(g.bid)}`} style={dnd.cardStyle(g.bid, gi)}>
            <div className={groups.length > 1 ? "set-view movable" : "set-view"} onPointerDown={(e) => dnd.grab(e, g.bid)}>
              {groups.length > 1 && (
                <button type="button" data-grip className="mv-grip" aria-label={`${no}번 세트 ${g.part} 순서 바꾸기 (위·아래 화살표 키)`} onKeyDown={(e) => dnd.onGripKey(e, g.bid)}>
                  <svg aria-hidden width="14" height="20" viewBox="0 0 14 20" fill="currentColor"><circle cx="4" cy="4" r="1.6" /><circle cx="10" cy="4" r="1.6" /><circle cx="4" cy="10" r="1.6" /><circle cx="10" cy="10" r="1.6" /><circle cx="4" cy="16" r="1.6" /><circle cx="10" cy="16" r="1.6" /></svg>
                </button>
              )}
              {badge}
              {title}
              <span className="set-tools">
                <button type="button" className="btn primary" onClick={() => openSet(g.bid)}>동작 수정</button>
                <button type="button" className="btn danger" title="이 동작 세트 통째로 삭제" onClick={() => setAskBlock(gi)}>세트 삭제</button>
              </span>
            </div>
            {items.length ? (
              <ol className="sv-lines">
                {items.map((l, li) => {
                  const hit = hitForbidden(l.content, forbidden);
                  return (
                    <li key={l.key} className={hit ? "sv-move hit" : "sv-move"}>
                      <span className="sv-step">{nums[li] ?? ""}</span>
                      <span>
                        {prettyMove(l.content.trim() || l.setup)}
                        {l.note.trim() && <span className="sv-note">{l.note}</span>}
                        {hit && <span className="chip warn mv-hit">금기·주의: {hit}</span>}
                      </span>
                    </li>
                  );
                })}
              </ol>
            ) : <p className="muted" style={{ margin: "4px 6px" }}>넣은 동작이 없습니다. &quot;동작 수정&quot;을 눌러 골라 주세요.</p>}
            {(moved?.bid === g.bid || st.msg) && (
              <p role="status" className={moved?.bid === g.bid && moved.err ? "err" : "muted"} style={{ margin: "8px 6px 2px" }}>{moved?.bid === g.bid ? moved.err ?? moved.msg : st.msg}</p>
            )}
          </section>
        );
      })}
      </div>
      </div>
      )}

      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn primary" onClick={() => { setPick(""); setPickPart(""); setPickOpenId(null); setPickerOpen(true); }}>+ 동작 세트 추가</button>
          <span className="muted" style={{ fontSize: 13 }}>동작 세트 라이브러리에서 검색해 골라 넣습니다.</span>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn ghost small" onClick={() => addBlock("stretch")}>+ 빈 스트레칭 동작 세트</button>
          <button type="button" className="btn ghost small" onClick={() => addBlock("main")}>+ 빈 메인 동작 세트</button>
          {blockMsg && <span className="muted">{blockMsg}</span>}
        </div>
      </section>

      <div className="row" style={{ gap: 10 }}>
        <button type="button" className="btn" disabled={leaving} aria-busy={leaving} onClick={() => (anyDirty ? setAskLeave(true) : leave())}>{leaving ? leavingLabel : "수정 마치기"}</button>
        {anyDirty && <span className="muted" style={{ fontSize: 13 }}>저장하지 않은 변경이 있습니다 — 각 칸의 &quot;저장&quot;이나 &quot;수정 완료&quot;를 누르세요.</span>}
      </div>

      {pickerOpen && (
        <div className="modal-back" role="presentation" onClick={() => !picking && setPickerOpen(false)}>
          <div className="modal picker" role="dialog" aria-modal="true" aria-labelledby="pick-title" onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => { if (e.key === "Escape" && !picking) setPickerOpen(false); }}>
            <div className="row" style={{ alignItems: "center" }}>
              <h3 id="pick-title" style={{ margin: 0, flex: 1 }}>동작 세트 추가</h3>
              <button type="button" className="btn small" aria-label="닫기" onClick={() => setPickerOpen(false)}>✕</button>
            </div>
            <input className="input" autoFocus value={pick} onChange={(e) => setPick(e.target.value)} placeholder="운동부위·기구·메모로 검색 (예: 코어, 리포머)" aria-label="동작 세트 검색" />
            <div className="picker-parts">
              <button type="button" className={!pickPart ? "chip accent" : "chip"} onClick={() => setPickPart("")}>전체</button>
              {[...new Set(blocks.map((b) => (b.body_part ?? "").trim()).filter(Boolean))].sort((x, y) => x.localeCompare(y, "ko")).map((p) => (
                <button key={p} type="button" className={pickPart === p ? "chip accent" : "chip"} onClick={() => setPickPart(pickPart === p ? "" : p)}>{p}</button>
              ))}
            </div>
            <div className="picker-list">
              {(() => {
                const words = pick.trim().toLowerCase().split(/\s+/).filter(Boolean);
                const list = blocks
                  .filter((b) => !pickPart || (b.body_part ?? "").trim() === pickPart)
                  .filter((b) => words.every((w) => b.name.toLowerCase().includes(w)))
                  .sort((x, y) => x.name.localeCompare(y.name, "ko"));
                if (!list.length) return <div className="muted" style={{ padding: 12 }}>맞는 동작 세트가 없습니다. 아래 &quot;빈 동작 세트&quot;로 새로 만들 수 있습니다.</div>;
                return list.map((b) => {
                  const isOpen = pickOpenId === b.id;
                  const pl = pickLines[b.id];
                  return (
                    <div key={b.id} className={isOpen ? "picker-row open" : "picker-row"}>
                      <div className="picker-item">
                        <button type="button" className="picker-toggle" aria-expanded={isOpen} onClick={() => togglePick(b.id)}>
                          <svg className="acc-caret" viewBox="0 0 24 24" width="14" height="14" aria-hidden><path d="m9 6 6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                          <SetTitle size="md" part={b.body_part} equipment={b.equipment} memo={b.note} />
                        </button>
                        <button type="button" className="picker-add" disabled={picking} onClick={() => addBlock(undefined, b)}>{picking ? "넣는 중…" : "추가"}</button>
                      </div>
                      {isOpen && (
                        <div className="picker-detail">
                          {!pl ? <span className="muted">불러오는 중…</span>
                            : pl === "err" ? <span className="err">불러오지 못했습니다.</span>
                            : pl.length === 0 ? <span className="muted">적힌 동작이 없습니다.</span>
                            : (() => {
                              const nums = seqNumbers(pl);
                              return pl.map((l, k) => (
                                <div key={k} className={l.line_type === "동작" ? "pl-line" : "pl-line setup"}>
                                  {nums[k] != null ? `${nums[k]}) ` : "세팅 · "}
                                  {(l.content || l.setup || "").replace(/\s*>\s*/g, " › ")}
                                  {l.note && <span className="muted"> ({l.note})</span>}
                                </div>
                              ));
                            })()}
                        </div>
                      )}
                    </div>
                  );
                });
              })()}
            </div>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn ghost small" onClick={() => { setPickerOpen(false); addBlock("stretch"); }}>+ 빈 스트레칭 동작 세트</button>
              <button type="button" className="btn ghost small" onClick={() => { setPickerOpen(false); addBlock("main"); }}>+ 빈 메인 동작 세트</button>
            </div>
          </div>
        </div>
      )}

      {askBlock !== null && groups[askBlock] && (
        <div className="modal-back" role="presentation" onClick={() => setAskBlock(null)}>
          <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="askb-title" onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => { if (e.key === "Escape") setAskBlock(null); }}>
            <h3 id="askb-title">이 동작 세트를 삭제할까요?</h3>
            <p>
              <strong>{lessonSetName(groups[askBlock].part, groups[askBlock].order, groups[askBlock].eq, groups[askBlock].memo)}</strong>의 줄 {groups[askBlock].items.length}개를 이 수업에서 빼고 바로 저장합니다.
              동작 세트 라이브러리에는 영향이 없습니다.
            </p>
            <div className="modal-actions">
              <button type="button" className="btn" autoFocus onClick={() => setAskBlock(null)}>취소</button>
              <button type="button" className="btn danger solid" onClick={() => removeBlock(askBlock)}>세트 삭제</button>
            </div>
          </div>
        </div>
      )}

      {askLeave && (
        <div className="modal-back" role="presentation" onClick={() => setAskLeave(false)}>
          <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="leave-title" onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => { if (e.key === "Escape") setAskLeave(false); }}>
            <h3 id="leave-title">저장하지 않은 변경이 있습니다</h3>
            <p>&quot;저장&quot;이나 &quot;수정 완료&quot;를 누르지 않은 칸의 변경 내용은 사라집니다. 이미 저장한 칸은 그대로 남습니다.</p>
            <div className="modal-actions">
              <button type="button" className="btn" autoFocus disabled={leaving} onClick={() => setAskLeave(false)}>계속 수정</button>
              <button type="button" className="btn primary" disabled={leaving} aria-busy={leaving} onClick={leave}>{leaving ? leavingLabel : "변경 버리고 나가기"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
