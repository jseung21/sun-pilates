import { saveMember } from "@/lib/actions";

type M = { id?: number; name?: string; kind?: string; schedule?: string | null; cautions?: string | null; traits?: string | null; direction?: string | null; notes?: string | null; is_active?: boolean };

export default function MemberForm({ m }: { m?: M }) {
  return (
    <form action={saveMember} className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <input type="hidden" name="id" value={m?.id ?? ""} />
      <div className="row">
        <label className="field" style={{ flex: "2 1 200px" }}>이름<input className="input" name="name" defaultValue={m?.name ?? ""} required /></label>
        <label className="field" style={{ flex: "1 1 120px" }}>구분
          <select className="select" name="kind" defaultValue={m?.kind ?? "개인"}>
            {["개인", "듀엣", "산전", "산후", "임산부", "산모"].map((k) => <option key={k}>{k}</option>)}
          </select>
        </label>
        <label className="field" style={{ flex: "2 1 200px" }}>스케줄<input className="input" name="schedule" defaultValue={m?.schedule ?? ""} placeholder="예: 월 11:10 / 목 13:10" /></label>
      </div>
      <label className="field">금기 · 주의 <span>한 줄에 하나씩. "스완, 척추신전 금지"처럼 쓰면 수업 기록에서 해당 동작을 넣을 때 경고합니다.</span>
        <textarea className="textarea" name="cautions" defaultValue={m?.cautions ?? ""} style={{ minHeight: 70 }} />
      </label>
      <label className="field">회원 특징<textarea className="textarea" name="traits" defaultValue={m?.traits ?? ""} /></label>
      <label className="field">운동 방향<textarea className="textarea" name="direction" defaultValue={m?.direction ?? ""} /></label>
      <label className="field">참고<textarea className="textarea" name="notes" defaultValue={m?.notes ?? ""} style={{ minHeight: 60 }} /></label>
      <label className="row" style={{ gap: 8, fontSize: 14 }}><input type="checkbox" name="is_active" defaultChecked={m?.is_active ?? true} /> 현재 수업 중인 회원</label>
      <div><button className="btn primary">저장</button></div>
    </form>
  );
}
