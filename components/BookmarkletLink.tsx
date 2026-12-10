"use client";
import { useEffect, useRef, useState } from "react";

/** Draggable "Sun Pilates로 보내기" link (React won't render javascript: hrefs, so it is set after mount). */
export default function BookmarkletLink({ href }: { href: string }) {
  const a = useRef<HTMLAnchorElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => { a.current?.setAttribute("href", href); }, [href]);
  return (
    <div className="row" style={{ gap: 10, alignItems: "center" }}>
      <a ref={a} className="btn primary" draggable onClick={(e) => { e.preventDefault(); alert("이 버튼은 여기서 누르는 게 아니라, 즐겨찾기 막대로 끌어다 놓아 추가하는 버튼입니다."); }}
        title="즐겨찾기 막대로 끌어다 놓으세요" style={{ cursor: "grab" }}>
        ☀ Sun Pilates로 보내기
      </a>
      <button type="button" className="btn small" onClick={async () => { try { await navigator.clipboard.writeText(href); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* ignore */ } }}>
        {copied ? "복사했습니다" : "주소 복사"}
      </button>
    </div>
  );
}
