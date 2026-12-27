"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { cleanPart, hitForbidden, seqNumbers } from "@/lib/util";
import { moveKey, prettyMove, type Move } from "@/lib/moves";

export type PickedLine = { key: number; line_type: string; setup: string; content: string; note: string };
type Draft = { id: number; content: string; note: string; busy?: boolean; err?: string };
type Drag = { key: number; from: number; to: number; dy: number; size: number };

const GAP = 6; // .mv-list gap
let draftSeq = 1;

/**
 * 동작 세트 수정 중 화면의 동작 고르기.
 * 위: 세트에 넣은 동작(체크됨, 끌어서 순서 변경) / 아래: 등록된 나머지 동작(가나다순, 체크하면 위로) + 신규 동작 개별 저장.
 */
export default function MovePicker({ part, items, moves, forbidden, onCheck, onUncheck, onReorder, onPatch, onAdd, onPending }: {
  part: string; items: PickedLine[]; moves: Move[]; forbidden: string[];
  onCheck: (m: Move) => void; onUncheck: (key: number) => void; onReorder: (keys: number[]) => void;
  onPatch: (key: number, patch: { content?: string; note?: string }) => void;
  /** 신규 동작 저장. 이미 있으면 false. */
  onAdd: (content: string, note: string) => Promise<boolean>;
  /** 저장하지 않은 신규 동작 수가 바뀔 때 */
  onPending: (n: number) => void;
}) {
  const [writing, setWriting] = useState<number | null>(null);
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [savedKeys, setSavedKeys] = useState<string[]>([]);
  const [fresh, setFresh] = useState("");
  const [say, setSay] = useState("");
  const [drag, setDrag] = useState<Drag | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const newRef = useRef<number | null>(null);

  const home = cleanPart(part);
  const text = (l: PickedLine) => l.content.trim() || l.setup.trim();
  const picked = items.filter((l) => text(l) || l.note.trim() || l.key === writing);
  const nums = seqNumbers(picked);

  const pickedKeys = picked.map((l) => moveKey(l.content)).join("\n");
  const rest = useMemo(() => {
    const seen = new Set(pickedKeys.split("\n"));
    const out: Move[] = [];
    for (const m of moves) {
      const k = moveKey(m.content);
      if (!k || seen.has(k) || (!all && home && m.body_part !== home)) continue;
      seen.add(k);
      out.push(m);
    }
    return out.sort((a, b) => prettyMove(a.content).localeCompare(prettyMove(b.content), "ko", { numeric: true }));
  }, [moves, pickedKeys, all, home]);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = words.length ? rest.filter((m) => words.every((w) => m.content.toLowerCase().includes(w))) : rest;

  const pending = drafts.filter((d) => d.content.trim()).length;
  const pendingRef = useRef(onPending);
  useEffect(() => { pendingRef.current = onPending; });
  useEffect(() => { pendingRef.current(pending); }, [pending]);
  useEffect(() => () => { stopRef.current?.(); }, []);

  // ── 신규 동작 ──
  const patchDraft = (id: number, p: Partial<Draft>) => setDrafts((ds) => ds.map((d) => (d.id === id ? { ...d, ...p } : d)));
  const addDraft = () => { const id = draftSeq++; newRef.current = id; setSay(""); setDrafts((ds) => [...ds, { id, content: "", note: "" }]); };
  /** put the cursor in the row just opened, and keep it clear of the bar at the bottom */
  const focusNew = (id: number) => (el: HTMLInputElement | null) => {
    if (!el || newRef.current !== id) return;
    newRef.current = null;
    el.focus();
    const under = el.getBoundingClientRect().bottom + 140 - window.innerHeight;
    if (under > 0) window.scrollBy(0, under);
  };
  async function saveDraft(d: Draft) {
    const content = d.content.trim();
    if (!content || d.busy) return;
    if (!home) { patchDraft(d.id, { err: "위의 운동부위를 먼저 입력하세요." }); return; }
    const k = moveKey(content);
    const dup = "이미 등록된 동작입니다. 내용을 다르게 적어 주세요.";
    if (moves.some((m) => m.body_part === home && moveKey(m.content) === k) || picked.some((l) => moveKey(l.content) === k)) { patchDraft(d.id, { err: dup }); return; }
    patchDraft(d.id, { busy: true, err: undefined });
    try {
      if (!(await onAdd(content, d.note))) { patchDraft(d.id, { busy: false, err: dup }); return; }
      setDrafts((ds) => ds.filter((x) => x.id !== d.id));
      setSavedKeys((s) => [...s, k]);
      setQ("");
      setSay(`'${prettyMove(content)}' 동작을 저장했습니다`);
    } catch (e) {
      patchDraft(d.id, { busy: false, err: `저장하지 못했습니다: ${e instanceof Error ? e.message : String(e)}` });
    }
  }

  const reorder = (key: number, to: number) => {
    const keys = picked.map((l) => l.key).filter((k) => k !== key);
    keys.splice(to, 0, key);
    setFresh("");
    onReorder(keys);
  };

  // ── 끌어서 순서 변경 ── (마우스는 줄 어디나, 터치는 손잡이만 — 줄을 밀면 화면이 스크롤되도록)
  function grab(e: React.PointerEvent<HTMLLIElement>, key: number, from: number) {
    const target = e.target as HTMLElement;
    if (e.button > 0 || target.closest("input, button:not([data-grip])")) return;
    if (e.pointerType === "touch" && !target.closest("[data-grip]")) return;
    const rows = [...(listRef.current?.children ?? [])] as HTMLElement[];
    const box = rows.map((r) => ({ top: r.offsetTop, h: r.offsetHeight }));
    if (!box[from]) return;
    const y0 = e.clientY + window.scrollY;
    const id = e.pointerId;
    let on = false, to = from;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      const dy = ev.clientY + window.scrollY - y0;
      if (!on && Math.abs(dy) < 4) return;
      on = true;
      ev.preventDefault();
      const top = box[from].top + dy, bottom = top + box[from].h;
      to = from;
      while (to > 0 && top < box[to - 1].top + box[to - 1].h / 2) to--;
      if (to === from) while (to < box.length - 1 && bottom > box[to + 1].top + box[to + 1].h / 2) to++;
      setDrag({ key, from, to, dy, size: box[from].h + GAP });
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      stop();
      if (!on) return;
      setDrag(null);
      if (ev.type === "pointerup" && to !== from) reorder(key, to);
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      stopRef.current = null;
    };
    stopRef.current?.();
    stopRef.current = stop;
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }
  const rowStyle = (i: number, key: number): React.CSSProperties | undefined => {
    if (!drag) return undefined;
    if (drag.key === key) return { transform: `translateY(${drag.dy}px)` };
    const shift = i > drag.from && i <= drag.to ? -drag.size : i < drag.from && i >= drag.to ? drag.size : 0;
    return { transform: shift ? `translateY(${shift}px)` : "translateY(0)" };
  };
  const onGripKey = (e: React.KeyboardEvent, key: number, i: number) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const to = i + (e.key === "ArrowUp" ? -1 : 1);
    if (to >= 0 && to < picked.length) reorder(key, to);
  };

  return (
    <>
      {picked.length > 1 && <p className="mv-hint">줄을 끌어다 놓으면 순서가 바뀝니다</p>}
      <ul ref={listRef} className={drag ? "mv-list dragging" : "mv-list"} aria-label="이 세트에 넣은 동작">
        {picked.map((l, i) => {
          const hit = hitForbidden(l.content, forbidden);
          const open = writing === l.key;
          const cls = ["mv-row", hit ? "flag" : "", drag?.key === l.key ? "held" : "", fresh && fresh === moveKey(l.content) ? "fresh" : ""].filter(Boolean).join(" ");
          return (
            <li key={l.key} className={cls} style={rowStyle(i, l.key)} onPointerDown={(e) => grab(e, l.key, i)}>
              <button type="button" data-grip className="mv-grip" aria-label={`${prettyMove(text(l))} 순서 바꾸기 (위·아래 화살표 키)`} onKeyDown={(e) => onGripKey(e, l.key, i)}>
                <svg aria-hidden width="14" height="20" viewBox="0 0 14 20" fill="currentColor"><circle cx="4" cy="4" r="1.6" /><circle cx="10" cy="4" r="1.6" /><circle cx="4" cy="10" r="1.6" /><circle cx="10" cy="10" r="1.6" /><circle cx="4" cy="16" r="1.6" /><circle cx="10" cy="16" r="1.6" /></svg>
              </button>
              <input type="checkbox" className="mv-check" checked aria-label={`${prettyMove(text(l))} 체크 풀기`} onChange={() => { if (open) setWriting(null); setFresh(""); onUncheck(l.key); }} />
              {nums[i] != null ? <span className="mv-no">{nums[i]}</span> : <span className="sv-tag">{l.line_type === "메모" ? "메모" : "세팅"}</span>}
              {open ? (
                <span className="mv-write">
                  <input className="input" list="ex-names" autoFocus aria-label="동작 내용" value={l.content} placeholder="동작 (자동완성)" onChange={(e) => onPatch(l.key, { content: e.target.value })}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); setWriting(null); } }} />
                  <input className="input mv-note-in" aria-label="비고" value={l.note} placeholder="비고·링크" onChange={(e) => onPatch(l.key, { note: e.target.value })}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); setWriting(null); } }} />
                </span>
              ) : (
                <span className="mv-text">
                  {prettyMove(text(l))}
                  {l.note.trim() && <span className="mv-note">{l.note}</span>}
                  {hit && <span className="chip warn mv-hit">금기·주의: {hit}</span>}
                </span>
              )}
              <button type="button" className="btn small" onClick={() => setWriting(open ? null : l.key)}>{open ? "확인" : "내용 수정"}</button>
            </li>
          );
        })}
      </ul>
      {picked.length === 0 && <p className="mv-empty">아래 목록에서 동작을 체크하면 여기로 올라옵니다.</p>}

      <div className="pool">
        <div className="pool-tools">
          <label className="pool-all"><input type="checkbox" className="mv-check" checked={all} onChange={() => setAll(!all)} />다른 운동부위도 보기</label>
          <input className="input pool-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="동작 이름 검색" aria-label="동작 이름 검색" />
          <button type="button" className="btn pool-new" onClick={addDraft}>+ 신규 동작 추가</button>
        </div>
        <p role="status" className="pool-say">{say}</p>
        {drafts.map((d) => {
          const key = (e: React.KeyboardEvent) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); saveDraft(d); } };
          return (
            <div key={d.id} className={d.err ? "draft bad" : "draft"}>
              <div className="draft-row">
                <input ref={focusNew(d.id)} className="input draft-in" list="ex-names" aria-label="신규 동작 내용" value={d.content} disabled={d.busy} placeholder="신규 동작 (예: 네발기기> 캣카우)" onChange={(e) => patchDraft(d.id, { content: e.target.value, err: undefined })} onKeyDown={key} />
                <input className="input draft-note" aria-label="신규 동작 비고" value={d.note} disabled={d.busy} placeholder="비고·링크" onChange={(e) => patchDraft(d.id, { note: e.target.value })} onKeyDown={key} />
                <button type="button" className="btn" disabled={d.busy} onClick={() => setDrafts((ds) => ds.filter((x) => x.id !== d.id))}>취소</button>
                <button type="button" className="btn primary" disabled={d.busy || !d.content.trim()} onClick={() => saveDraft(d)}>{d.busy ? "저장 중…" : "저장"}</button>
              </div>
              <p className={d.err ? "draft-help err" : "draft-help"}>{d.err ?? (home ? `저장하면 ${home} 동작 목록에 추가됩니다` : "운동부위를 입력해야 저장할 수 있습니다")}</p>
            </div>
          );
        })}
        <ul className="pool-list" aria-label="고를 수 있는 동작">
          {shown.map((m) => {
            const k = moveKey(m.content);
            const isNew = savedKeys.includes(k);
            return (
              <li key={k}>
                <label className={isNew ? "pool-row saved" : "pool-row"}>
                  <input type="checkbox" className="mv-check" checked={false} onChange={() => { setFresh(k); onCheck(m); }} />
                  <span className="mv-text">{prettyMove(m.content)}{m.note && <span className="mv-note">{m.note}</span>}</span>
                  {isNew && <span className="pool-saved">저장됨</span>}
                </label>
              </li>
            );
          })}
        </ul>
        {shown.length === 0 && (
          <p className="pool-none">
            {words.length ? "맞는 동작이 없습니다." : home ? `${home}에 더 고를 동작이 없습니다.` : "더 고를 동작이 없습니다."}
            {!all && home && " \"다른 운동부위도 보기\"를 켜거나 \"+ 신규 동작 추가\"로 넣을 수 있습니다."}
          </p>
        )}
      </div>
    </>
  );
}
