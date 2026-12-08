import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { fetchAll, fmtDate } from "@/lib/util";

export const dynamic = "force-dynamic";

export default async function Members({ searchParams }: { searchParams: Promise<{ q?: string; all?: string }> }) {
  const { q = "", all } = await searchParams;
  const supabase = await createClient();
  let mq = supabase.from("members").select("id, name, kind, schedule, is_active").order("name");
  if (q) mq = mq.ilike("name", `%${q}%`);
  if (!all) mq = mq.eq("is_active", true);
  const [{ data: members }, sessions] = await Promise.all([
    mq,
    fetchAll<{ member_id: number; session_date: string | null }>((a, b) =>
      supabase.from("sessions").select("member_id, session_date").eq("kind", "personal").not("session_no", "is", null).range(a, b)),
  ]);
  const stat = new Map<number, { n: number; last: string | null }>();
  for (const s of sessions) {
    const cur = stat.get(s.member_id) ?? { n: 0, last: null };
    cur.n += 1;
    if (s.session_date && (!cur.last || s.session_date > cur.last)) cur.last = s.session_date;
    stat.set(s.member_id, cur);
  }
  const rows = (members ?? []).sort((a, b) => (stat.get(b.id)?.last ?? "").localeCompare(stat.get(a.id)?.last ?? ""));

  return (
    <>
      <header className="row">
        <h1 style={{ flex: "1 1 200px" }}>회원</h1>
        <form className="row" style={{ gap: 8 }}>
          <input className="input" name="q" defaultValue={q} placeholder="이름 검색" aria-label="이름 검색" style={{ width: 200 }} />
          <label className="row muted" style={{ gap: 6 }}><input type="checkbox" name="all" defaultChecked={!!all} /> 지난 회원 포함</label>
          <button className="btn">검색</button>
        </form>
        <Link className="btn primary" href="/members/new">+ 새 회원</Link>
      </header>
      <section className="card">
        <div className="list">
          {rows.length === 0 && <div className="li muted">회원이 없습니다. 지난 회원까지 보려면 "지난 회원 포함"을 체크하세요.</div>}
          {rows.map((m) => {
            const st = stat.get(m.id);
            return (
              <Link key={m.id} href={`/members/${m.id}`}>
                <strong style={{ minWidth: 90 }}>{m.name}</strong>
                <span className="chip">{m.kind}</span>
                <span className="muted" style={{ flex: 1 }}>{m.schedule?.replace(/\n/g, " / ")}</span>
                <span className="muted">{st ? `${st.n}회 · 최근 ${fmtDate(st.last)}` : "기록 없음"}</span>
              </Link>
            );
          })}
        </div>
      </section>
    </>
  );
}
