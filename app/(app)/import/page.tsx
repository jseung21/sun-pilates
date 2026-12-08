import Importer from "@/components/Importer";

export default function ImportPage() {
  return (
    <>
      <div>
        <h1>엑셀 가져오기</h1>
        <div className="muted">정리한 엑셀 두 개를 고르면 이 브라우저에서 읽어 바로 DB에 넣습니다. 파일은 서버나 GitHub에 올라가지 않습니다.</div>
      </div>
      <Importer />
    </>
  );
}
