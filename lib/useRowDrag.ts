"use client";
import { useEffect, useRef, useState } from "react";

const GAP = 6; // globals.css .mv-list gap
type Drag = { key: number; from: number; to: number; dy: number; size: number };

/**
 * 동작 줄을 끌어 순서 바꾸기 (.mv-list 안의 .mv-row).
 * 마우스는 입력칸·버튼을 뺀 줄 어디나, 터치는 손잡이([data-grip])만 — 줄을 밀면 화면이 스크롤되도록.
 */
export function useRowDrag(keys: number[], onReorder: (keys: number[]) => void) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const stopRef = useRef<(() => void) | null>(null);
  useEffect(() => () => { stopRef.current?.(); }, []);

  const place = (key: number, to: number) => {
    const next = keys.filter((k) => k !== key);
    next.splice(to, 0, key);
    onReorder(next);
  };

  function grab(e: React.PointerEvent<HTMLLIElement>, key: number) {
    const target = e.target as HTMLElement;
    if (e.button > 0 || target.closest("input, button:not([data-grip])")) return;
    if (e.pointerType === "touch" && !target.closest("[data-grip]")) return;
    const from = keys.indexOf(key);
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
      if (ev.type === "pointerup" && to !== from) place(key, to);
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

  /** 손잡이에서 위·아래 화살표 키 */
  function onGripKey(e: React.KeyboardEvent, key: number) {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const to = keys.indexOf(key) + (e.key === "ArrowUp" ? -1 : 1);
    if (to >= 0 && to < keys.length) place(key, to);
  }

  const rowStyle = (key: number): React.CSSProperties | undefined => {
    if (!drag) return undefined;
    if (drag.key === key) return { transform: `translateY(${drag.dy}px)` };
    const i = keys.indexOf(key);
    const shift = i > drag.from && i <= drag.to ? -drag.size : i < drag.from && i >= drag.to ? drag.size : 0;
    return { transform: `translateY(${shift}px)` };
  };

  return { listRef, dragging: !!drag, held: (key: number) => drag?.key === key, rowStyle, grab, onGripKey };
}
