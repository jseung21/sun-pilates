import SubmitButton from "@/components/SubmitButton";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { startGroupSession } from "@/lib/actions";
import { fmtDate, todayKST } from "@/lib/util";

export const dynamic = "force-dynamic";

export default async function Group({ searchParams }: { searchParams: Promise<{ ym?: string; review?: string }> }) {
  const { ym, review } = await searchParams;
  const supabase = await createClient();
  const month = ym ?? todayKST().slice(0, 7);
  const [y, m] = month.split("-").map(Number);
  const start = `${month}-01`;
  const end = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  const prev = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
  const next = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);

  let q = supabase.from("sessions").select("id, session_date, date_raw, equipment, purpose, needs_review, status").eq("kind", "group");
  q = review ? q.like("needs_review", "요일 불일치%").order("session_date") : q.gte("session_date", start).lt("session_date", end).order("session_date");
  const { data: days } = await q;
  const ids = (days ?? []).map((d) => d.id);
  const [{ data: att }, { data: lines }] = await Promise.all([
    ids.length ? supabase.from("attendance").select("session_id, attendee").in("session_id", ids).limit(5000) : Promise.resolve({ data: [] }),
    ids.length ? supabase.from("session_lines").select("session_id").eq("line_type", "동작").in("session_id", ids).limit(10000) : Promise.resolve({ data: [] }),
  ]);
  const people = new Map<number, number>(), moves = new Map<number, number>();
  for (const a of att ?? []) if (a.attendee) people.set(a.session_id, (people.get(a.session_id) ?? 0) + 1);
  for (const l of lines ?? []) moves.set(l.session_id, (moves.get(l.session_id) ?? 0) + 1);

  return (
    <>
      <header className="row">
        <h1 style={{ flex: "1 1 200px" }}>그룹수업</h1>
        {!review && (
          <div className="row" style={{ gap: 8 }}>
            <Link className="btn small" href={`/group?ym=${prev}`} aria-label="이전 달">‹</Link>
            <strong>{y}년 {m}월</strong>
            <Link className="btn small" href={`/group?ym=${next}`} aria-label="다음 달">›</Link>
          </div>
        )}
        <form action={startGroupSession}><SubmitButton className="btn primary">오늘 그룹수업 시작</SubmitButton></form>
      </header>
      {review && <div className="warn">가져오기 때 확인이 필요하다고 표시된 수업입니다 (적힌 요일과 실제 요일이 다름 등). <Link href="/group">월별 보기로</Link></div>}
      <section className="card">
        <div className="list">
          {(days ?? []).length === 0 && <div className="li muted">이 달의 그룹수업 기록이 없습니다.</div>}
          {(days ?? []).map((d) => (
            <Link key={d.id} href={`/sessions/${d.id}`}>
              <strong style={{ width: 110 }}>{fmtDate(d.session_date)}</strong>
              <span style={{ flex: "1 1 220px", fontSize: 14 }}>{d.equipment ?? ""}{d.purpose ? ` · ${d.purpose}` : ""}</span>
              <span className="muted">동작 {moves.get(d.id) ?? 0} · 출석 {people.get(d.id) ?? 0}</span>
              {d.needs_review && <span className="chip warn">{d.needs_review}</span>}
            </Link>
          ))}
        </div>
      </section>
    </>
  );
}
