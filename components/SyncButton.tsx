"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

/** "가져오기": pulls this week's lectures from StudioMate once, then refreshes the schedule. */
export default function SyncButton({ start, last }: { start: string; last: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function run() {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/studiomate/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ start }) });
      const j = await r.json().catch(() => ({ ok: false, message: `오류 (${r.status})` }));
      setMsg({ ok: !!j.ok, text: j.ok ? `가져왔습니다 — ${j.message}` : j.message });
      if (j.ok) router.refresh();
    } catch {
      setMsg({ ok: false, text: "가져오지 못했습니다. 다시 시도해 주세요." });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
      <button type="button" className="btn primary" onClick={run} disabled={busy} aria-busy={busy}>
        {busy ? <><span className="spinner small" aria-hidden style={{ marginRight: 6, verticalAlign: "-2px" }} />가져오는 중…</> : "스튜디오메이트에서 가져오기"}
      </button>
      {msg ? (
        <span className={msg.ok ? "muted" : "err"} style={{ fontSize: 12, maxWidth: 360, textAlign: "right" }}>
          {msg.text}{!msg.ok && /설정/.test(msg.text) && <> · <Link href="/settings">설정으로</Link></>}
        </span>
      ) : last ? <span className="muted" style={{ fontSize: 12 }}>마지막 가져오기 {last}</span> : null}
    </div>
  );
}
