"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

type A = { id: number; class_time: string | null; attendee: string | null; tag: string | null };

export default function Attendance({ sessionId, initial, fixedTime }: { sessionId: number; initial: A[]; fixedTime?: string | null }) {
  const [rows, setRows] = useState<A[]>(initial);
  const times = [...new Set([...rows.map((r) => r.class_time ?? ""), ...(fixedTime ? [fixedTime] : ["09:10", "10:10", "11:10"])])].filter(Boolean).sort();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [err, setErr] = useState("");

  async function add(time: string) {
    const names = (draft[time] ?? "").split(/[,/\s]+/).map((s) => s.trim()).filter(Boolean);
    if (!names.length) return;
    const supabase = createClient();
    const { data, error } = await supabase.from("attendance")
      .insert(names.map((n) => ({ session_id: sessionId, class_time: time, attendee: n })))
      .select("id, class_time, attendee, tag");
    if (error) return setErr(error.message);
    setRows([...rows, ...(data ?? [])]);
    setDraft({ ...draft, [time]: "" });
  }
  async function del(id: number) {
    const supabase = createClient();
    const { error } = await supabase.from("attendance").delete().eq("id", id);
    if (error) return setErr(error.message);
    setRows(rows.filter((r) => r.id !== id));
  }

  return (
    <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <h2 style={{ margin: 0 }}>출석</h2>
      {times.map((t) => (
        <div key={t}>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>{t} <span className="muted">{rows.filter((r) => r.class_time === t && r.attendee).length}명</span></div>
          <div className="row" style={{ gap: 6, marginBottom: 6 }}>
            {rows.filter((r) => r.class_time === t).map((r) => (
              <button key={r.id} type="button" className="btn small" onClick={() => del(r.id)} title="눌러서 삭제">
                {r.attendee || r.tag}{r.tag && r.attendee ? ` ${r.tag}` : ""} ✕
              </button>
            ))}
          </div>
          <form className="row" style={{ gap: 6, flexWrap: "nowrap" }} onSubmit={(e) => { e.preventDefault(); add(t); }}>
            <input className="input" value={draft[t] ?? ""} onChange={(e) => setDraft({ ...draft, [t]: e.target.value })} placeholder="이름 (여러 명은 쉼표로)" aria-label={`${t} 출석 추가`} />
            <button className="btn small">추가</button>
          </form>
        </div>
      ))}
      {err && <div className="err">{err}</div>}
    </section>
  );
}
