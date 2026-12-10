"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

/** "수업 메모" on the lesson view: write how the class went right after it, saved without opening the editor. */
export default function LessonMemo({ id, initial, shared }: { id: number; initial: string | null; shared?: boolean }) {
  const router = useRouter();
  const [text, setText] = useState(initial ?? "");
  const [saved, setSaved] = useState(initial ?? "");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [err, setErr] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const changed = text.trim() !== saved.trim();

  // grow with the text
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(el.scrollHeight, 72)}px`;
  }, [text]);

  // warn before leaving with an unsaved memo
  useEffect(() => {
    if (!changed) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [changed]);

  async function save() {
    if (!changed || state === "saving") return;
    setState("saving"); setErr("");
    const value = text.trim() || null;
    const { error } = await createClient().from("sessions").update({ memo: value }).eq("id", id);
    if (error) { setState("error"); setErr(error.message); return; }
    setSaved(value ?? ""); setText(value ?? ""); setState("saved");
    router.refresh();
  }

  return (
    <section className="card lesson-memo">
      <div className="row" style={{ alignItems: "baseline", gap: 8 }}>
        <h2 style={{ margin: 0, flex: 1 }}>수업 메모{shared && <span className="muted" style={{ fontSize: 12, fontWeight: 400, marginLeft: 6 }}>그날 공통 수업에 함께 저장</span>}</h2>
        <span className="muted" style={{ fontSize: 12 }} role="status">
          {state === "saving" ? "저장 중…" : state === "error" ? "" : changed ? "저장하지 않은 메모가 있습니다" : state === "saved" ? "저장됨" : ""}
        </span>
      </div>
      <textarea ref={box} className="input" value={text} rows={3}
        onChange={(e) => { setText(e.target.value); if (state !== "saving") setState("idle"); }}
        onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); save(); } }}
        placeholder="수업 후 메모 — 회원 컨디션, 잘된 동작·힘들어한 동작, 다음 수업에 할 것 등"
        aria-label="수업 메모" />
      {state === "error" && <div className="err" style={{ fontSize: 13 }}>저장하지 못했습니다: {err}</div>}
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn primary small" disabled={!changed || state === "saving"} onClick={save}>{state === "saving" ? "저장 중…" : "메모 저장"}</button>
        {changed && <button type="button" className="btn small" onClick={() => { setText(saved); setState("idle"); }}>되돌리기</button>}
        <span className="muted" style={{ fontSize: 12 }}>Ctrl+Enter로도 저장</span>
      </div>
    </section>
  );
}
