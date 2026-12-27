"use client";
import { useEffect, useRef, useState } from "react";

/** 끄는 동안 접힌 세트 한 줄의 높이·간격 (globals.css .block.set.packed 와 같아야 함) */
const ROW = 78;
const GAP = 8;
type Drag = { id: number; from: number; to: number; dy: number; height: number; pad: number };

/**
 * 동작 세트를 제목 줄로 끌어 순서 바꾸기.
 * 끄는 동안 모든 세트를 제목 한 줄로 접어 잡은 자리 둘레로 모으고(목록 높이는 그대로 두어 화면이 튀지 않음), 놓으면 다시 펼침.
 * 마우스는 제목 줄 어디나, 터치는 손잡이([data-grip])만 — 줄을 밀면 화면이 스크롤되도록.
 */
export function useSetDrag(ids: number[], onMove: (id: number, to: number) => void) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const stopRef = useRef<(() => void) | null>(null);
  useEffect(() => () => { stopRef.current?.(); }, []);

  // looked up by ref, not by an id in the HTML: set ids are counted separately on the server and in the browser
  const cards = useRef(new Map<number, HTMLElement>());
  const cardRef = (id: number) => (el: HTMLElement | null) => { if (el) cards.current.set(id, el); else cards.current.delete(id); };
  const cardOf = (id: number) => cards.current.get(id) ?? null;

  function grab(e: React.PointerEvent, id: number) {
    const target = e.target as HTMLElement;
    if (e.button > 0 || target.closest("button:not([data-grip]), a, input")) return;
    if (e.pointerType === "touch" && !target.closest("[data-grip]")) return;
    const list = listRef.current, card = cardOf(id), from = ids.indexOf(id), last = ids.length - 1;
    if (!list || !card || from < 0 || last < 1) return;
    const box = card.getBoundingClientRect();
    const top = box.top - list.getBoundingClientRect().top;
    const hold = e.clientY - box.top, y0 = e.clientY + window.scrollY, height = list.offsetHeight, pointer = e.pointerId;
    let on = false, to = from, y = e.clientY, raf = 0;
    const draw = () => {
      const dy = y + window.scrollY - y0;
      to = Math.max(0, Math.min(last, from + Math.round(dy / (ROW + GAP))));
      setDrag({ id, from, to, dy, height, pad: Math.max(0, top - from * (ROW + GAP)) });
    };
    // near the top or bottom of the window the page scrolls along
    const edge = () => {
      const by = y < 60 ? -10 : y > window.innerHeight - 60 ? 10 : 0, was = window.scrollY;
      if (by) { window.scrollBy(0, by); if (window.scrollY !== was) draw(); }
      raf = requestAnimationFrame(edge);
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      y = ev.clientY;
      if (!on && Math.abs(y + window.scrollY - y0) < 5) return;
      if (!on) { on = true; raf = requestAnimationFrame(edge); }
      ev.preventDefault();
      draw();
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      stop();
      if (!on) return;
      setDrag(null);
      if (ev.type === "pointerup" && to !== from) onMove(id, to);
      // the sets open again: keep the one just dropped under the pointer
      requestAnimationFrame(() => {
        const el = cardOf(id);
        if (el) window.scrollBy(0, el.getBoundingClientRect().top - (y - hold));
      });
    };
    const stop = () => {
      cancelAnimationFrame(raf);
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

  /** 손잡이에서 위·아래 화살표 키 */
  function onGripKey(e: React.KeyboardEvent, id: number) {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const to = ids.indexOf(id) + (e.key === "ArrowUp" ? -1 : 1);
    if (to < 0 || to >= ids.length) return;
    onMove(id, to);
    requestAnimationFrame(() => cardOf(id)?.querySelector<HTMLElement>("[data-grip]")?.focus());
  }

  const held = (id: number) => drag?.id === id;
  const shift = (i: number) => (!drag || i === drag.from ? 0 : i > drag.from && i <= drag.to ? -1 : i < drag.from && i >= drag.to ? 1 : 0);
  return {
    listRef,
    cardRef,
    dragging: !!drag,
    listStyle: drag ? { height: drag.height, paddingTop: drag.pad, gap: GAP } : undefined,
    /** 보일 번호: 끄는 동안은 놓일 자리 기준 */
    number: (id: number, i: number) => (held(id) ? drag!.to : i + shift(i)) + 1,
    cardClass: (id: number) => (!drag ? "" : held(id) ? " packed held" : " packed"),
    cardStyle: (id: number, i: number): React.CSSProperties | undefined =>
      (!drag ? undefined : { transform: held(id) ? `translateY(${drag.dy}px)` : `translateY(${shift(i) * (ROW + GAP)}px)` }),
    grab,
    onGripKey,
  };
}
