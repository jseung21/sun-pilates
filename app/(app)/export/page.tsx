import Exporter from "@/components/Exporter";

export default function ExportPage() {
  return (
    <>
      <header>
        <h1>엑셀 내보내기</h1>
        <div className="muted">앱에 저장된 데이터 전체를 엑셀 파일 하나로 받습니다. 종류별로 시트가 나뉩니다.</div>
      </header>
      <Exporter />
    </>
  );
}
