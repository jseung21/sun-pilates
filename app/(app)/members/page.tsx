import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { fetchAll, fmtDate } from "@/lib/util";

export const dynamic = "force-dynamic";

export default async function Members({ searchParams }: { searchParams: Promise<{ q?: string; all?: string; show?: string }> }) {
  const sp = await searchParams;
  const q = sp.q ?? "";
  const show = sp.show === "all" || sp.all ? "all" : sp.show === "past" ? "past" : "active";
  const supabase = await createClient();
  let mq = supabase.from("members").select("id, name, kind, schedule, is_active").order("name");
  if (q) mq = mq.ilike("name", `%${q}%`);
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
  const counts = {
    active: (members ?? []).filter((m) => m.is_active).length,
    past: (members ?? []).filter((m) => !m.is_active).length,
    all: (members ?? []).length,
  };
  const rows = (members ?? []).filter((m) => (show === "all" ? true : show === "active" ? m.is_active : !m.is_active)).sort((a, b) => (stat.get(b.id)?.last ?? "").localeCompare(stat.get(a.id)?.last ?? ""));

  return (
    <>
      <header className="row">
        <h1 style={{ flex: "1 1 200px" }}>회원</h1>
        <form className="row" style={{ gap: 8 }}>
          <input type="hidden" name="show" value={show} />
          <input className="input" name="q" defaultValue={q} placeholder="이름 검색" aria-label="이름 검색" style={{ width: 200 }} />
          <button className="btn">검색</button>
        </form>
        <Link className="btn primary" href="/members/new">+ 새 회원</Link>
      </header>
      <div className="row" style={{ gap: 6 }} role="group" aria-label="회원 구분">
        {([["active", "현재 회원"], ["past", "지난 회원"], ["all", "전체"]] as const).map(([k, lbl]) => (
          <Link key={k} href={`/members?show=${k}${q ? `&q=${encodeURIComponent(q)}` : ""}`} className={show === k ? "chip accent" : "chip"} style={{ padding: "6px 12px" }} aria-current={show === k ? "true" : undefined}>
            {lbl} {counts[k]}
          </Link>
        ))}
        <span className="muted" style={{ fontSize: 13 }}>현재 회원 = 회원 정보에서 '현재 수업 중인 회원'에 체크한 사람</span>
      </div>
      <section className="card">
        <div className="list">
          {rows.length === 0 && <div className="li muted">{show === "active" ? "현재 회원이 없습니다. '지난 회원'이나 '전체'를 눌러 보세요." : "회원이 없습니다."}</div>}
          {rows.map((m) => {
            const st = stat.get(m.id);
            return (
              <Link key={m.id} href={`/members/${m.id}`}>
                <strong style={{ minWidth: 90 }}>{m.name}</strong>
                {show === "all" && !m.is_active && <span className="chip">지난 회원</span>}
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
