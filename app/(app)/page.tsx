import SubmitButton from "@/components/SubmitButton";
import SyncButton from "@/components/SyncButton";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { createGroupSessionAt, startPersonalSession } from "@/lib/actions";
import { fmtDate, todayKST, weekdayOf } from "@/lib/util";

export const dynamic = "force-dynamic";

const ORDER = ["월", "화", "수", "목", "금", "토", "일"];
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const mondayOf = (iso: string) => addDays(iso, -ORDER.indexOf(weekdayOf(iso)));
/** "김나연B", "정지윤님" → "김나연", "정지윤" for matching app members. */
const norm = (n: string) => n.replace(/\s+/g, "").replace(/님$/, "").replace(/[A-Za-z0-9]+$/, "");

type Ext = { id: number; ext_id: string; lecture_date: string; start_time: string; end_time: string | null; kind: string; title: string | null; room: string | null; max_trainee: number | null; trainee_count: number | null; members: { name: string; status: string }[] };
type Sess = { id: number; kind: string; member_id: number | null; session_no: number | null; session_date: string; class_time: string | null };
type Member = { id: number; name: string; cautions: string | null };

export default async function Schedule({ searchParams }: { searchParams: Promise<{ w?: string }> }) {
  const { w } = await searchParams;
  const supabase = await createClient();
  const today = todayKST();
  const start = mondayOf(w && /^\d{4}-\d{2}-\d{2}$/.test(w) ? w : today);
  const end = addDays(start, 6);
  const days = ORDER.map((_, i) => addDays(start, i));

  const [{ data: ext }, { data: sess }, { data: sched }, { data: members }, { data: lastRows }, { data: settings }, { count: reviewCount }] = await Promise.all([
    supabase.from("external_lectures").select("id, ext_id, lecture_date, start_time, end_time, kind, title, room, max_trainee, trainee_count, members").gte("lecture_date", start).lte("lecture_date", end).order("start_time"),
    supabase.from("sessions").select("id, kind, member_id, session_no, session_date, class_time").gte("session_date", start).lte("session_date", end).in("kind", ["personal", "group"]),
    supabase.from("weekly_schedule").select("weekday, start_time, label, kind, member_id").order("start_time"),
    supabase.from("members").select("id, name, cautions"),
    supabase.from("sessions").select("member_id, session_no").eq("kind", "personal").not("session_no", "is", null).order("session_no", { ascending: false }).limit(3000),
    supabase.from("app_settings").select("sm_last_sync_at").maybeSingle(),
    supabase.from("sessions").select("id", { count: "exact", head: true }).like("needs_review", "요일 불일치%"),
  ]);

  const byNorm = new Map<string, Member>();
  for (const m of (members ?? []) as Member[]) if (!byNorm.has(norm(m.name))) byNorm.set(norm(m.name), m);
  const mById = new Map(((members ?? []) as Member[]).map((m) => [m.id, m]));
  const lastNo = new Map<number, number>();
  for (const r of lastRows ?? []) if (r.member_id && !lastNo.has(r.member_id)) lastNo.set(r.member_id, r.session_no as number);
  const sessions = (sess ?? []) as Sess[];
  const lectures = (ext ?? []) as Ext[];
  const fromStudio = lectures.length > 0;
  const lastSync = settings?.sm_last_sync_at ? new Date(settings.sm_last_sync_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : null;

  const personalSession = (memberId: number, date: string) => sessions.find((s) => s.kind === "personal" && s.member_id === memberId && s.session_date === date);
  const groupSession = (date: string, time: string | null) =>
    sessions.find((s) => s.kind === "group" && s.session_date === date && time && s.class_time === time) ??
    sessions.find((s) => s.kind === "group" && s.session_date === date && !s.class_time);

  // one display row per lecture (from StudioMate), or per timetable slot when this week hasn't been fetched
  type Row = { date: string; time: string; end: string | null; kind: "personal" | "group"; title: string; names: string[]; member: Member | null; count?: string; room?: string | null };
  const rowsFor = (date: string): Row[] => {
    if (fromStudio) {
      return lectures.filter((l) => l.lecture_date === date).map((l) => {
        const names = (l.members ?? []).map((m) => m.name);
        const member = l.kind === "personal" && names[0] ? byNorm.get(norm(names[0])) ?? null : null;
        return {
          date, time: l.start_time, end: l.end_time, kind: l.kind === "personal" ? "personal" : "group",
          title: l.kind === "personal" ? (names.join(", ") || "예약 없음") : (l.title ?? "그룹수업"),
          names, member, room: l.room,
          count: l.kind === "group" ? `${l.trainee_count ?? names.length}${l.max_trainee ? `/${l.max_trainee}` : ""}명` : undefined,
        };
      });
    }
    const wd = weekdayOf(date);
    const slots = (sched ?? []).filter((s) => s.weekday === wd);
    const groups = slots.filter((s) => s.kind === "그룹" || s.label === "그룹");
    const out: Row[] = [];
    if (groups.length) out.push({ date, time: groups[0].start_time, end: null, kind: "group", title: "그룹수업", names: [], member: null });
    for (const s of slots.filter((x) => !(x.kind === "그룹" || x.label === "그룹"))) {
      out.push({ date, time: s.start_time, end: null, kind: "personal", title: s.label, names: [s.label], member: s.member_id ? mById.get(s.member_id) ?? null : null });
    }
    return out.sort((a, b) => a.time.localeCompare(b.time));
  };

  const range = `${Number(start.slice(5, 7))}월 ${Number(start.slice(8, 10))}일 ~ ${start.slice(5, 7) === end.slice(5, 7) ? "" : `${Number(end.slice(5, 7))}월 `}${Number(end.slice(8, 10))}일`;
  const thisWeek = mondayOf(today);

  return (
    <>
      <header className="row" style={{ alignItems: "flex-start" }}>
        <div style={{ flex: "1 1 260px" }}>
          <div className="muted">{start.slice(0, 4)}년</div>
          <h1>스케줄 · {range}</h1>
          <div className="row" style={{ gap: 6, marginTop: 8 }}>
            <Link className="btn small" href={`/?w=${addDays(start, -7)}`} aria-label="지난주">‹ 지난주</Link>
            {start !== thisWeek && <Link className="btn small" href="/">이번 주</Link>}
            <Link className="btn small" href={`/?w=${addDays(start, 7)}`} aria-label="다음 주">다음 주 ›</Link>
          </div>
        </div>
        <SyncButton start={start} last={lastSync} />
      </header>

      {!fromStudio && (
        <div className="muted" style={{ fontSize: 13 }}>이 주는 아직 스튜디오메이트에서 가져오지 않아 앱의 주간 시간표 기준으로 보여 줍니다.</div>
      )}

      {days.map((date) => {
        const rows = rowsFor(date);
        const isToday = date === today;
        return (
          <section key={date} className={isToday ? "sched-day today" : "sched-day"} id={isToday ? "today" : undefined}>
            <h2 className="sched-day-head">
              {fmtDate(date)}{isToday && <span className="chip accent" style={{ marginLeft: 8 }}>오늘</span>}
              <span className="muted" style={{ fontSize: 13, fontWeight: 400, marginLeft: 8 }}>{rows.length ? `개인 ${rows.filter((r) => r.kind === "personal").length} · 그룹 ${rows.filter((r) => r.kind === "group").length}` : "수업 없음"}</span>
            </h2>
            {rows.map((r, i) => {
              if (r.kind === "group") {
                const g = groupSession(r.date, fromStudio ? r.time : null);
                const create = createGroupSessionAt.bind(null, r.date, fromStudio ? r.time : null);
                return (
                  <article key={i} className="card row" style={{ alignItems: "flex-start" }}>
                    <div style={{ width: 60, fontWeight: 700 }}>{r.time}</div>
                    <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8 }}>
                      <div className="row" style={{ gap: 8 }}>
                        <span className="chip accent">그룹</span>
                        {fromStudio && <strong style={{ fontSize: 16 }}>{r.title}</strong>}
                        {r.count && <span className="muted">{r.count}</span>}
                      </div>
                      {r.names.length > 0 && <div className="muted" style={{ fontSize: 13 }}>{r.names.join(", ")}</div>}
                      <div className="row" style={{ gap: 8 }}>
                        {g ? <Link className="btn primary small" href={`/sessions/${g.id}`}>수업 보기</Link>
                          : <form action={create}><SubmitButton className="btn small">수업 생성</SubmitButton></form>}
                      </div>
                    </div>
                  </article>
                );
              }
              const m = r.member;
              const done = m ? personalSession(m.id, r.date) : undefined;
              const startLesson = m ? startPersonalSession.bind(null, m.id, r.date, r.time) : null;
              return (
                <article key={i} className="card row" style={{ alignItems: "flex-start" }}>
                  <div style={{ width: 60, fontWeight: 700 }}>{r.time}</div>
                  <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8 }}>
                    <div className="row" style={{ gap: 8 }}>
                      <span className="chip accent">개인</span>
                      <strong style={{ fontSize: 16 }}>{r.title}</strong>
                      {m && <span className="muted">{done ? `${done.session_no}회차` : `다음 ${(lastNo.get(m.id) ?? 0) + 1}회차`}</span>}
                      {!m && r.names.length > 0 && <span className="muted" style={{ fontSize: 13 }}>앱에 없는 회원</span>}
                    </div>
                    {m?.cautions && <div className="warn"><strong>주의</strong> {m.cautions}</div>}
                    <div className="row" style={{ gap: 8 }}>
                      {done ? <Link className="btn primary small" href={`/sessions/${done.id}`}>수업 보기</Link>
                        : startLesson ? <form action={startLesson}><SubmitButton className="btn primary small">지난 회차 복사해서 수업 생성</SubmitButton></form> : null}
                      {m ? <Link className="btn small" href={`/members/${m.id}`}>회원 카드</Link>
                        : r.names.length > 0 ? <Link className="btn small" href="/members/new">회원 추가</Link> : null}
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        );
      })}

      {(reviewCount ?? 0) > 0 && (
        <section className="card">
          <h2>확인 필요</h2>
          <div className="list">
            <Link href="/group?review=1"><span>적힌 요일과 날짜가 안 맞는 그룹수업 {reviewCount}건</span></Link>
          </div>
        </section>
      )}
    </>
  );
}
