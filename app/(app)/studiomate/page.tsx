import StudiomateReceiver from "@/components/StudiomateReceiver";

export const dynamic = "force-dynamic";

/** Opened by the "Sun Pilates로 보내기" bookmarklet on the StudioMate schedule screen. */
export default function StudiomateImport() {
  return (
    <>
      <header>
        <h1>스튜디오메이트 일정 받기</h1>
        <div className="muted">스튜디오메이트 일정 화면에서 즐겨찾기의 &quot;Sun Pilates로 보내기&quot;를 누르면 이 창으로 일정이 들어옵니다.</div>
      </header>
      <StudiomateReceiver />
    </>
  );
}
