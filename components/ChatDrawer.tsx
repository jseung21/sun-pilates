"use client";
import { Fragment, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

type Msg = { role: "user" | "assistant"; content: string; label?: string; model?: string };
type ModelInfo = { id: string; label: string; group: string; note: string; available: boolean; keyEnv: string };
const MODEL_KEY = "sp-ai-model";

function suggestionsFor(path: string): string[] {
  if (path.startsWith("/sessions/")) return ["이 수업 시퀀스 검토해 줘", "금기·주의와 부딪히는 동작이 있어?", "지난 수업 흐름을 보고 다음 회차 시퀀스 제안해 줘", "이 동작 세트 대신 쓸 만한 동작 세트 추천해 줘"];
  if (/^\/members\/\d+/.test(path)) return ["최근 수업 흐름 요약해 줘", "운동 방향 대비 부족한 부위가 있어?", "다음 4회 수업 계획 짜 줘"];
  if (path.startsWith("/members")) return ["현재 회원별 주의사항 정리해 줘"];
  if (/^\/blocks\/\d+/.test(path)) return ["이 동작 세트 난이도 낮춘 버전 만들어 줘", "이 동작 세트 큐잉 포인트 정리해 줘"];
  if (path.startsWith("/blocks")) return ["코어 동작 세트 중 초보자용 골라 줘", "비슷한 동작 세트끼리 묶어 줘"];
  if (path.startsWith("/group")) return ["최근 그룹수업에서 덜 다룬 부위는?", "다음 그룹수업 시퀀스 제안해 줘"];
  if (path.startsWith("/stats")) return ["최근 수업 추세를 해석해 줘", "수업이 줄어든 회원이 있어?"];
  if (path.startsWith("/library")) return ["자주 쓰는 동작으로 코어 동작 세트 만들어 줘"];
  if (path === "/") return ["오늘 수업 준비할 것 정리해 줘", "오늘 회원별 주의사항 알려 줘"];
  return ["이 화면 사용법 알려 줘"];
}

/** Tiny markdown: **bold**, "- " bullets, keeps line breaks. */
function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split("\n").map((line, i) => {
        const bullet = /^\s*[-•]\s+/.test(line);
        const body = line.replace(/^\s*[-•]\s+/, "").replace(/^#{1,4}\s+/, "");
        const parts = body.split(/(\*\*[^*]+\*\*)/g).map((p, j) =>
          p.startsWith("**") && p.endsWith("**") ? <strong key={j}>{p.slice(2, -2)}</strong> : <Fragment key={j}>{p}</Fragment>);
        return (
          <div key={i} style={{ paddingLeft: bullet ? 14 : 0, position: "relative", minHeight: line.trim() ? undefined : 8, fontWeight: /^#{1,4}\s/.test(line) ? 700 : undefined }}>
            {bullet && <span style={{ position: "absolute", left: 2 }}>·</span>}
            {parts}
          </div>
        );
      })}
    </>
  );
}

export default function ChatDrawer() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [label, setLabel] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [model, setModel] = useState("");

  useEffect(() => {
    if (!open || models.length) return;
    fetch("/api/chat").then((r) => (r.ok ? r.json() : [])).then((list: ModelInfo[]) => {
      setModels(list);
      let saved = "";
      try { saved = localStorage.getItem(MODEL_KEY) ?? ""; } catch { /* storage unavailable */ }
      const ok = list.find((m) => m.id === saved && m.available) ?? list.find((m) => m.available);
      if (ok) setModel(ok.id);
    }).catch(() => {});
  }, [open, models.length]);

  function pickModel(id: string) {
    setModel(id);
    try { localStorage.setItem(MODEL_KEY, id); } catch { /* ignore */ }
  }
  const current = models.find((m) => m.id === model);

  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight }); }, [msgs, open]);
  useEffect(() => { if (open) setTimeout(() => inputRef.current?.focus(), 250); }, [open]);

  async function send(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    const history: Msg[] = [...msgs, { role: "user", content: q }];
    setMsgs([...history, { role: "assistant", content: "" }]);
    setInput("");
    setBusy(true);
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path, model, messages: history.map(({ role, content }) => ({ role, content })) }),
        signal: ac.signal,
      });
      const lbl = decodeURIComponent(res.headers.get("X-Context-Label") ?? "");
      if (lbl) setLabel(lbl);
      const used = decodeURIComponent(res.headers.get("X-Model-Label") ?? "");
      if (!res.ok || !res.body) {
        const t = await res.text();
        setMsgs((m) => [...m.slice(0, -1), { role: "assistant", content: t || `오류 (${res.status})` }]);
        return;
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let acc = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        acc += dec.decode(value, { stream: true });
        setMsgs((m) => [...m.slice(0, -1), { role: "assistant", content: acc, label: lbl, model: used }]);
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") setMsgs((m) => [...m.slice(0, -1), { role: "assistant", content: "응답을 받지 못했습니다. 다시 시도해 주세요." }]);
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  }

  return (
    <>
      {!open && (
        <button type="button" className="ai-fab" onClick={() => setOpen(true)} aria-label="AI 도우미 열기">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" /></svg>
          AI 도우미
        </button>
      )}
      <aside className={open ? "ai-drawer open" : "ai-drawer"} role="dialog" aria-label="AI 도우미" aria-hidden={!open}
        onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}>
        <header className="ai-head">
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700 }}>AI 도우미</div>
            <div className="muted" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>지금 화면: {label || "이 화면"} · 저장된 내용 기준</div>
          </div>
          <button type="button" className="btn small" onClick={() => { abortRef.current?.abort(); setMsgs([]); }} disabled={!msgs.length}>새 대화</button>
          <button type="button" className="btn small" aria-label="닫기" onClick={() => setOpen(false)}>✕</button>
        </header>

        {models.length > 0 && (
          <div className="ai-model">
            <label className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
              <span className="muted" style={{ whiteSpace: "nowrap" }}>AI 모델</span>
              <select className="input" value={model} onChange={(e) => pickModel(e.target.value)} disabled={busy} aria-label="AI 모델 선택" style={{ flex: 1, minWidth: 0 }}>
                {[...new Set(models.map((m) => m.group))].map((g) => (
                  <optgroup key={g} label={g}>
                    {models.filter((m) => m.group === g).map((m) => (
                      <option key={m.id} value={m.id} disabled={!m.available}>{m.label}{m.available ? "" : " — 키 미등록"}</option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            {current && <div className="muted" style={{ fontSize: 12 }}>{current.note}</div>}
            {models.some((m) => !m.available) && (
              <details style={{ fontSize: 12 }} className="muted">
                <summary style={{ cursor: "pointer" }}>다른 모델을 켜려면</summary>
                Vercel 환경변수에 키를 넣고 다시 배포하면 선택할 수 있습니다:{" "}
                {[...new Set(models.filter((m) => !m.available).map((m) => m.keyEnv))].join(", ")}
              </details>
            )}
          </div>
        )}

        <div className="ai-list" ref={listRef}>
          {msgs.length === 0 && (
            <div className="muted" style={{ padding: "8px 2px 4px" }}>
              지금 보고 있는 화면의 수업·회원·동작 세트 정보를 바탕으로 답합니다. 예를 들어 볼까요?
            </div>
          )}
          {msgs.map((m, i) => (
            <div key={i} className={m.role === "user" ? "ai-msg me" : "ai-msg bot"}>
              {m.role === "assistant" && !m.content ? <span className="muted">생각하는 중…</span> : m.role === "assistant" ? <Rich text={m.content} /> : m.content}
              {m.role === "assistant" && m.content && !(busy && i === msgs.length - 1) && (
                <div className="row" style={{ gap: 8, marginTop: 6 }}>
                  {m.model && <span className="muted" style={{ fontSize: 11, flex: 1 }}>{m.model}</span>}
                  <button type="button" className="ai-copy" style={{ marginTop: 0 }} onClick={() => navigator.clipboard?.writeText(m.content)}>복사</button>
                </div>
              )}
            </div>
          ))}
        </div>

        {!busy && (
          <div className="ai-sugs">
            {suggestionsFor(path).map((s) => <button key={s} type="button" className="chip" onClick={() => send(s)}>{s}</button>)}
          </div>
        )}

        <form className="ai-input" onSubmit={(e) => { e.preventDefault(); send(input); }}>
          <textarea ref={inputRef} className="textarea" rows={2} value={input} placeholder="질문을 입력하세요 (Enter 전송, Shift+Enter 줄바꿈)" aria-label="AI 도우미에게 질문"
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(input); } }} />
          {busy
            ? <button type="button" className="btn" onClick={() => abortRef.current?.abort()}>중지</button>
            : <button className="btn primary" disabled={!input.trim()}>보내기</button>}
        </form>
      </aside>
    </>
  );
}
