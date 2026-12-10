"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { hideScheduleSlot } from "@/lib/actions";

/** "지우기" on an empty planned slot of the schedule, with an in-app confirm. */
export default function HideSlotButton({ date, time, kind, memberId, label }: { date: string; time: string; kind: "personal" | "group"; memberId: number | null; label: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function run() {
    setBusy(true); setErr("");
    try { await hideScheduleSlot(date, time, kind, memberId); setOpen(false); router.refresh(); }
    catch { setErr("지우지 못했습니다. 다시 시도해 주세요."); }
    finally { setBusy(false); }
  }
  return (
    <>
      <button type="button" className="btn small sg-hide" onClick={() => setOpen(true)}>지우기</button>
      {open && (
        <div className="modal-back" role="presentation" onClick={() => !busy && setOpen(false)}>
          <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="hide-title" onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => { if (e.key === "Escape" && !busy) setOpen(false); }}>
            <h3 id="hide-title">이 일정을 스케줄에서 지울까요?</h3>
            <p><strong>{label}</strong><br /><span className="muted" style={{ fontSize: 13 }}>앱의 스케줄에서만 지워집니다. 스튜디오메이트에서 일정을 다시 받아오면 그쪽에 있는 일정은 다시 나타납니다.</span></p>
            {err && <p className="err">{err}</p>}
            <div className="modal-actions">
              <button type="button" className="btn" autoFocus disabled={busy} onClick={() => setOpen(false)}>취소</button>
              <button type="button" className="btn danger solid" disabled={busy} onClick={run}>{busy ? "지우는 중…" : "지우기"}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
