"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { importStudiomate, previewStudiomate, type PreviewResult } from "@/app/(app)/studiomate/actions";
import { fmtDate } from "@/lib/util";

const FROM = /^https:\/\/([a-z0-9-]+\.)?studiomate\.kr$/;
type State =
  | { step: "wait" } | { step: "none" } | { step: "checking" }
  | { step: "preview"; preview: Extract<PreviewResult, { ok: true }>; saving?: boolean; err?: string }
  | { step: "error"; message: string };

/** Receives the lessons the bookmarklet read on the StudioMate screen (window.postMessage), shows them,
 *  and saves them into the schedule only when "스케줄 반영" is pressed. */
export default function StudiomateReceiver() {
  const router = useRouter();
  const [state, setState] = useState<State>({ step: "wait" });
  const got = useRef(false);
  const payload = useRef<unknown>(null);

  useEffect(() => {
    const opener = window.opener as Window | null;
    if (!opener) { setState({ step: "none" }); return; }
    const onMsg = async (e: MessageEvent) => {
      if (got.current || !FROM.test(e.origin) || e.data?.type !== "sunpilates-studiomate") return;
      got.current = true;
      payload.current = e.data.payload;
      setState({ step: "checking" });
      try {
        const p = await previewStudiomate(e.data.payload);
        setState(p.ok ? { step: "preview", preview: p } : { step: "error", message: p.message });
      } catch {
        setState({ step: "error", message: "받은 일정을 읽지 못했습니다. 다시 시도해 주세요." });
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

  async function apply() {
    if (state.step !== "preview") return;
    setState({ ...state, saving: true, err: undefined });
    try {
      const r = await importStudiomate(payload.current);
      if (!r.ok) { setState({ ...state, saving: false, err: r.message }); return; }
      router.push(`/?w=${r.start}`);
    } catch {
      setState({ ...state, saving: false, err: "반영하지 못했습니다. 다시 시도해 주세요." });
    }
  }

  if (state.step === "wait" || state.step === "checking") {
    return (
      <div className="card row" style={{ gap: 10 }}>
        <span className="spinner small" aria-hidden />
        <span>스튜디오메이트 화면에서 일정을 받는 중…</span>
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
  if (state.step === "error") {
    return (
      <div className="card">
        <p className="err" style={{ marginTop: 0 }}>받은 일정을 쓸 수 없습니다: {state.message}</p>
        <Link className="btn" href="/">스케줄로</Link>
      </div>
    );
  }
  const p = state.preview;
  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div>
        <strong>받은 일정</strong> <span className="muted">{p.message}</span>
        <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
          아직 저장되지 않았습니다. 아래 <strong>스케줄 반영</strong>을 누르면 이 기간의 스튜디오메이트 일정이 이 목록으로 바뀌고, 그룹 참석 회원도 반영됩니다.
        </div>
      </div>
      {p.lectures.length > 0 ? (
        <ul className="list" style={{ margin: 0, padding: 0, listStyle: "none" }}>
          {p.lectures.map((l, i) => (
            <li key={i} style={{ padding: "6px 0", borderBottom: "1px solid var(--line)", fontSize: 14 }}>
              <strong>{fmtDate(l.date)} {l.time}</strong> <span className="chip">{l.kind === "group" ? "그룹" : "개인"}</span> {l.kind === "group" ? l.title : l.members.join(", ") || l.title}
              {l.kind === "group" && l.members.length > 0 && <div className="muted" style={{ fontSize: 13 }}>{l.members.join(", ")}</div>}
            </li>
          ))}
        </ul>
      ) : <div className="muted">이 기간에 {p.staff} 강사 수업이 없습니다.</div>}
      <div className="row" style={{ gap: 10, alignItems: "center" }}>
        <button type="button" className="btn primary" disabled={state.saving} onClick={apply}>{state.saving ? "반영하는 중…" : "스케줄 반영"}</button>
        <Link className="btn" href={`/?w=${p.start}`}>반영하지 않고 스케줄 보기</Link>
        {state.err && <span className="err">반영하지 못했습니다: {state.err}</span>}
      </div>
    </div>
  );
}
