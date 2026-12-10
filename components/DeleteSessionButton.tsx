"use client";
import { useState } from "react";
import { deleteSession } from "@/lib/actions";

/** 삭제 button for the lesson view, with an in-app confirm dialog. */
export default function DeleteSessionButton({ id, back, label, group, slot }: { id: number; back: string; label: string; group: boolean; slot?: string | null }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function run() {
    setBusy(true);
    const f = new FormData(); f.set("id", String(id)); f.set("back", back); if (slot) f.set("slot", slot);
    try { await deleteSession(f); }
    catch (e) { if (!(e instanceof Error && /NEXT_REDIRECT/.test(e.message))) { setBusy(false); setErr("삭제하지 못했습니다."); } }
  }
  return (
    <>
      <button type="button" className="btn danger" onClick={() => { setErr(""); setOpen(true); }}>삭제</button>
      {open && (
        <div className="modal-back" role="presentation" onClick={() => !busy && setOpen(false)}>
          <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="del-title" onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => { if (e.key === "Escape" && !busy) setOpen(false); }}>
            <h3 id="del-title">이 수업을 삭제할까요?</h3>
            <p><strong>{label}</strong><br />{group ? "이 수업의 동작 시퀀스와 참석 회원 기록이" : "이 수업의 동작 시퀀스가"} 함께 삭제되며, 되돌릴 수 없습니다. 스케줄의 이 일정도 함께 지워집니다(스튜디오메이트에서 다시 받아오면 그쪽 일정이 다시 나타납니다).</p>
            {err && <p className="err">{err}</p>}
            <div className="modal-actions">
              <button type="button" className="btn" autoFocus disabled={busy} onClick={() => setOpen(false)}>취소</button>
              <button type="button" className="btn danger solid" disabled={busy} onClick={run}>{busy ? "삭제 중…" : "삭제"}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
