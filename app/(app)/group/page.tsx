import SubmitButton from "@/components/SubmitButton";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { startGroupSession } from "@/lib/actions";
import { fmtDate, todayKST, weekdayOf } from "@/lib/util";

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
  const [{ data: att }, { data: lines }, { data: sched }] = await Promise.all([
    ids.length ? supabase.from("attendance").select("id, session_id, class_time, attendee, tag").in("session_id", ids).order("id").limit(5000) : Promise.resolve({ data: [] }),
    ids.length ? supabase.from("session_lines").select("session_id").eq("line_type", "동작").in("session_id", ids).limit(10000) : Promise.resolve({ data: [] }),
    supabase.from("weekly_schedule").select("weekday, start_time, kind, label"),
  ]);
  // group time slots from the weekly timetable, used for days without attendance records
  const groupTimes = new Map<string, string[]>();
  for (const w of sched ?? []) {
    if (w.kind !== "그룹" && w.label !== "그룹") continue;
    groupTimes.set(w.weekday, [...(groupTimes.get(w.weekday) ?? []), w.start_time].sort());
  }
  const people = new Map<number, number>(), moves = new Map<number, number>();
  // session -> time slot -> attendees / tags
  const slots = new Map<number, Map<string, { names: string[]; tags: string[] }>>();
  for (const a of att ?? []) {
    if (a.attendee) people.set(a.session_id, (people.get(a.session_id) ?? 0) + 1);
    const t = a.class_time?.trim() || "시간 미정";
    if (!slots.has(a.session_id)) slots.set(a.session_id, new Map());
    const day = slots.get(a.session_id)!;
    if (!day.has(t)) day.set(t, { names: [], tags: [] });
    const slot = day.get(t)!;
    if (a.attendee) slot.names.push(a.tag ? `${a.attendee}(${a.tag})` : a.attendee);
    else if (a.tag) slot.tags.push(a.tag);
  }
  const slotList = (id: number) => [...(slots.get(id) ?? new Map<string, { names: string[]; tags: string[] }>()).entries()].sort(([a], [b]) => (a === "시간 미정" ? 1 : b === "시간 미정" ? -1 : a.localeCompare(b)));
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
          {(days ?? []).map((d) => {
            const recorded = slotList(d.id);
            const planned = recorded.length === 0 && d.session_date ? groupTimes.get(weekdayOf(d.session_date)) ?? [] : [];
            return (
              <Link key={d.id} href={`/sessions/${d.id}`} className="gday">
                <div className="row" style={{ gap: "6px 14px", width: "100%" }}>
                  <strong style={{ width: 110 }}>{fmtDate(d.session_date)}</strong>
                  <span style={{ flex: "1 1 220px", fontSize: 14 }}>{d.equipment ?? ""}{d.purpose ? ` · ${d.purpose}` : ""}</span>
                  <span className="muted">동작 {moves.get(d.id) ?? 0} · 출석 {people.get(d.id) ?? 0}</span>
                  {d.needs_review && <span className="chip warn">{d.needs_review}</span>}
                </div>
                <div className="gslots">
                  {recorded.length === 0 && planned.length === 0 && <div className="muted" style={{ fontSize: 13 }}>시간대 정보 없음</div>}
                  {planned.map((t) => (
                    <div key={t} className="gslot">
                      <span className="gtime">{t}</span>
                      <span className="gcount">–</span>
                      <span className="gnames muted" style={{ fontSize: 13 }}>출석 미기록 (시간표 기준)</span>
                    </div>
                  ))}
                  {recorded.map(([t, v]) => (
                    <div key={t} className="gslot">
                      <span className="gtime">{t}</span>
                      <span className="gcount">{v.names.length}명</span>
                      <span className="gnames">
                        {v.names.join(", ")}
                        {v.tags.map((tag) => <span key={tag} className="chip warn" style={{ marginLeft: 6 }}>{tag}</span>)}
                      </span>
                    </div>
                  ))}
                </div>
              </Link>
            );
          })}
        </div>
      </section>
    </>
  );
}
