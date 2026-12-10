"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { fmtDate } from "@/lib/util";

type Move = { id: number; label: string; date: string; time: string; whole: boolean; keepShared: boolean; movedFrom: string | null };

/** Drag a lesson card onto another day/hour cell of the weekly grid to reschedule it (minutes are kept: 12:10 → 14:10). */
export default function ScheduleDnD() {
  const router = useRouter();
  const [move, setMove] = useState<Move | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    let drag: { id: number; time: string; whole: boolean; label: string; moved: string; el: HTMLElement } | null = null;
    let over: HTMLElement | null = null;
    const cellOf = (t: EventTarget | null) => (t instanceof Element ? (t.closest("[data-date][data-hour]") as HTMLElement | null) : null);
    const clearOver = () => { over?.classList.remove("drop-over"); over = null; };

    const onStart = (e: DragEvent) => {
      const card = e.target instanceof Element ? (e.target.closest("[data-session]") as HTMLElement | null) : null;
      if (!card) return;
      drag = { id: Number(card.dataset.session), time: card.dataset.time ?? "", whole: card.dataset.whole === "1", label: card.dataset.label ?? "", moved: card.dataset.moved ?? "", el: card };
      card.classList.add("dragging");
      e.dataTransfer?.setData("text/plain", String(drag.id));
      if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
    };
    const onOver = (e: DragEvent) => {
      if (!drag) return;
      const cell = cellOf(e.target);
      if (!cell) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      if (over !== cell) { clearOver(); over = cell; cell.classList.add("drop-over"); }
    };
    const onDrop = (e: DragEvent) => {
      const cell = cellOf(e.target);
      if (!drag || !cell) return;
      e.preventDefault();
      const hour = String(cell.dataset.hour).padStart(2, "0");
      const min = drag.time.slice(3, 5) || "00";
      const time = `${hour}:${min}`;
      const date = cell.dataset.date as string;
      const sameHour = hour === drag.time.slice(0, 2);
      const srcCell = cellOf(drag.el);
      if (srcCell && srcCell.dataset.date === date && sameHour) { clearOver(); return; }
      // a shared all-day group class dragged to another day at the same hour stays shared
      const keepShared = drag.whole && sameHour;
      // remember the lesson's original planned slot (first move only) so the schedule stops showing it as an empty slot;
      // moving it back there clears the mark
      const origin = drag.moved || (srcCell ? `${srcCell.dataset.date} ${drag.time}` : "");
      const dest = `${date} ${keepShared ? drag.time : time}`;
      setMove({ id: drag.id, label: drag.label, date, time, whole: drag.whole, keepShared, movedFrom: origin && origin !== dest ? origin : null });
      setErr("");
      clearOver();
    };
    const onEnd = () => { drag?.el.classList.remove("dragging"); drag = null; clearOver(); };

    document.addEventListener("dragstart", onStart);
    document.addEventListener("dragover", onOver);
    document.addEventListener("drop", onDrop);
    document.addEventListener("dragend", onEnd);
    return () => {
      document.removeEventListener("dragstart", onStart);
      document.removeEventListener("dragover", onOver);
      document.removeEventListener("drop", onDrop);
      document.removeEventListener("dragend", onEnd);
    };
  }, []);

  async function apply() {
    if (!move) return;
    setBusy(true);
    const [, m, d] = move.date.split("-").map(Number);
    const patch: Record<string, unknown> = { session_date: move.date, date_raw: `${m}/${d}`, moved_from: move.movedFrom };
    if (!move.keepShared) patch.class_time = move.time;
    const { error } = await createClient().from("sessions").update(patch).eq("id", move.id);
    setBusy(false);
    if (error) { setErr(error.message); return; }
    setMove(null);
    router.refresh();
  }

  if (!move) return null;
  return (
    <div className="modal-back" role="presentation" onClick={() => !busy && setMove(null)}>
      <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="mv-title" onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => { if (e.key === "Escape" && !busy) setMove(null); }}>
        <h3 id="mv-title">일정을 옮길까요?</h3>
        <p>
          <strong>{move.label}</strong><br />→ <strong>{fmtDate(move.date)} {move.keepShared ? "(그날 모든 시간대)" : move.time}</strong>
          <br /><span className="muted" style={{ fontSize: 13 }}>원래 자리의 일정은 스케줄에서 지워집니다.</span>
          {move.whole && !move.keepShared && <><br /><span className="muted" style={{ fontSize: 13 }}>그날 공통 그룹수업이었다면 이제 {move.time} 수업 하나로 바뀝니다.</span></>}
        </p>
        {err && <p className="err">옮기지 못했습니다: {err}</p>}
        <div className="modal-actions">
          <button type="button" className="btn" autoFocus disabled={busy} onClick={() => setMove(null)}>취소</button>
          <button type="button" className="btn primary" disabled={busy} onClick={apply}>{busy ? "옮기는 중…" : "옮기기"}</button>
        </div>
      </div>
    </div>
  );
}
