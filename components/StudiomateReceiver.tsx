"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { importStudiomate, type ImportResult } from "@/app/(app)/studiomate/actions";
import { fmtDate } from "@/lib/util";

const FROM = /^https:\/\/([a-z0-9-]+\.)?studiomate\.kr$/;
type State = { step: "wait" } | { step: "none" } | { step: "saving" } | { step: "done"; result: ImportResult };

/** Receives the lessons the bookmarklet read on the StudioMate screen (window.postMessage) and saves them once. */
export default function StudiomateReceiver() {
  const [state, setState] = useState<State>({ step: "wait" });
  const got = useRef(false);

  useEffect(() => {
    const opener = window.opener as Window | null;
    if (!opener) { setState({ step: "none" }); return; }
    const onMsg = async (e: MessageEvent) => {
      if (got.current || !FROM.test(e.origin) || e.data?.type !== "sunpilates-studiomate") return;
      got.current = true;
      setState({ step: "saving" });
      try {
        setState({ step: "done", result: await importStudiomate(e.data.payload) });
      } catch {
        setState({ step: "done", result: { ok: false, message: "저장하지 못했습니다. 다시 시도해 주세요." } });
      }
    };
    window.addEventListener("message", onMsg);
    // tell the StudioMate tab we're ready (no data in this message); repeat briefly in case it isn't listening yet
    let n = 0;
    const ping = () => { if (!got.current && n++ < 20) { try { opener.postMessage({ type: "sunpilates-ready" }, "*"); } catch { /* opener gone */ } } };
    ping();
    const t = window.setInterval(ping, 500);
    const stop = window.setTimeout(() => { if (!got.current) setState({ step: "none" }); }, 10000);
    return () => { window.removeEventListener("message", onMsg); window.clearInterval(t); window.clearTimeout(stop); };
  }, []);

  if (state.step === "wait" || state.step === "saving") {
    return (
      <div className="card row" style={{ gap: 10 }}>
        <span className="spinner small" aria-hidden />
        <span>{state.step === "wait" ? "스튜디오메이트 화면에서 일정을 받는 중…" : "스케줄에 저장하는 중…"}</span>
      </div>
    );
  }
  if (state.step === "none") {
    return (
      <div className="card" style={{ lineHeight: 1.7 }}>
        <p style={{ marginTop: 0 }}>받은 일정이 없습니다. 이 화면은 스튜디오메이트에서 보내야 열립니다.</p>
        <ol style={{ margin: 0, paddingLeft: 20 }}>
          <li>PC 크롬에서 스튜디오메이트에 로그인하고 [일정] 주간 화면을 엽니다.</li>
          <li>수업이 다 보이면 즐겨찾기 막대의 <strong>Sun Pilates로 보내기</strong>를 누릅니다.</li>
        </ol>
        <p className="muted" style={{ fontSize: 13, marginBottom: 0 }}>즐겨찾기가 없으면 <Link href="/settings">설정</Link>에서 추가하세요.</p>
      </div>
    );
  }
  const r = state.result;
  if (!r.ok) {
    return (
      <div className="card">
        <p className="err" style={{ marginTop: 0 }}>가져오지 못했습니다: {r.message}</p>
        <Link className="btn" href="/">스케줄로</Link>
      </div>
    );
  }
  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div><strong>가져왔습니다.</strong> <span className="muted">{r.message}</span></div>
      {r.lectures.length > 0 && (
        <ul className="list" style={{ margin: 0, padding: 0, listStyle: "none" }}>
          {r.lectures.map((l, i) => (
            <li key={i} style={{ padding: "6px 0", borderBottom: "1px solid var(--line)", fontSize: 14 }}>
              <strong>{fmtDate(l.date)} {l.time}</strong> <span className="chip">{l.kind === "group" ? "그룹" : "개인"}</span> {l.kind === "group" ? l.title : l.members.join(", ") || l.title}
              {l.kind === "group" && l.members.length > 0 && <div className="muted" style={{ fontSize: 13 }}>{l.members.join(", ")}</div>}
            </li>
          ))}
        </ul>
      )}
      <div><Link className="btn primary" href={`/?w=${r.start}`}>스케줄에서 보기</Link></div>
    </div>
  );
}
