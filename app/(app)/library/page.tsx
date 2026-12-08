import { createClient } from "@/lib/supabase/server";
import { fmtDate } from "@/lib/util";

export const dynamic = "force-dynamic";

export default async function Library({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const supabase = await createClient();
  let query = supabase.from("exercise_usage").select("exercise, personal_count, group_count, member_count, last_used").order("personal_count", { ascending: false }).limit(200);
  if (q) query = query.ilike("exercise", `%${q}%`);
  const { data } = await query;
  return (
    <>
      <header className="row">
        <div style={{ flex: "1 1 260px" }}>
          <h1>동작 라이브러리</h1>
          <div className="muted">개인·그룹 기록에 나온 동작을 자동으로 모은 목록 (같은 표기끼리 집계)</div>
        </div>
        <form className="row" style={{ gap: 8 }}>
          <input className="input" name="q" defaultValue={q} placeholder="동작 이름 검색" aria-label="동작 검색" style={{ width: 240 }} />
          <button className="btn">검색</button>
        </form>
      </header>
      <section className="card scroll-x" style={{ padding: 0 }}>
        <table className="tbl">
          <thead><tr><th>동작</th><th>개인수업</th><th>그룹수업</th><th>회원 수</th><th>최근 사용</th></tr></thead>
          <tbody>
            {(data ?? []).map((r) => (
              <tr key={r.exercise}><td>{r.exercise}</td><td>{r.personal_count}</td><td>{r.group_count}</td><td>{r.member_count}</td><td className="muted">{fmtDate(r.last_used)}</td></tr>
            ))}
            {(data ?? []).length === 0 && <tr><td colSpan={5} className="muted">결과가 없습니다.</td></tr>}
          </tbody>
        </table>
      </section>
    </>
  );
}
