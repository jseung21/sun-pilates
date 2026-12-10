import Link from "next/link";

/** Opens the StudioMate schedule; the instructor then presses the "Sun Pilates로 보내기" bookmark there. */
export default function SyncButton({ subdomain, last }: { subdomain: string; last: string | null }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
      <a className="btn primary" href={`https://${subdomain}.studiomate.kr/schedule`} target="_blank" rel="noopener">스튜디오메이트 열기 ↗</a>
      <span className="muted" style={{ fontSize: 12, maxWidth: 360, textAlign: "right" }}>
        열린 일정 화면에서 즐겨찾기 &quot;Sun Pilates로 보내기&quot;를 누르세요 · <Link href="/settings">버튼 추가</Link>
        {last && <><br />마지막 받기 {last}</>}
      </span>
    </div>
  );
}
