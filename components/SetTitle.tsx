/** 동작 세트 제목 (두 줄): 운동부위를 크게, 아래 줄에 기구 칩과 메모. size: lg = 수업 보기·편집, md = 목록, sm = 서랍·그룹 목록. */
export default function SetTitle({ part, equipment, memo, stretch = false, size = "lg", as = "div" }: {
  part?: string | null; equipment?: string | null; memo?: string | null; stretch?: boolean; size?: "lg" | "md" | "sm"; as?: "div" | "h3";
}) {
  const t = (s?: string | null) => (s ?? "").replace(/\s+/g, " ").trim();
  let main = t(part) || (stretch ? "스트레칭" : "");
  let eq = t(equipment);
  let note = t(memo);
  // no 운동부위: let the next field take the big line
  if (!main) { main = eq || note || "동작 세트"; if (eq) eq = ""; else note = ""; }
  const Main = as;
  return (
    <div className={`st st-${size}`}>
      <Main className="st-main">{main}</Main>
      {(eq || note) && (
        <div className="st-sub">
          {eq && <span className="st-eq">{eq}</span>}
          {note && <span className="st-memo">{note}</span>}
        </div>
      )}
    </div>
  );
}
