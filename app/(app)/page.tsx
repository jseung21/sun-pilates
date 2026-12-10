import SubmitButton from "@/components/SubmitButton";
import SyncButton from "@/components/SyncButton";
import ScheduleDnD from "@/components/ScheduleDnD";
import HideSlotButton from "@/components/HideSlotButton";
import Link from "next/link";
import { Fragment } from "react";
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
type Sess = { id: number; kind: string; member_id: number | null; session_no: number | null; session_date: string; class_time: string | null; moved_from: string | null };
type Member = { id: number; name: string; cautions: string | null };

export default async function Schedule({ searchParams }: { searchParams: Promise<{ w?: string }> }) {
  const { w } = await searchParams;
  const supabase = await createClient();
  const today = todayKST();
  const start = mondayOf(w && /^\d{4}-\d{2}-\d{2}$/.test(w) ? w : today);
  const end = addDays(start, 6);
  const days = [0, 1, 2, 3, 4].map((i) => addDays(start, i)); // 월~금
  const fri = addDays(start, 4);
  const HOURS = [9, 10, 11, 12, 13, 14, 15, 16];

  const [{ data: ext }, { data: sess }, { data: sched }, { data: members }, { data: lastRows }, { data: settings }, { count: reviewCount }, { data: movedRows }, { data: hiddenRows }] = await Promise.all([
    supabase.from("external_lectures").select("id, ext_id, lecture_date, start_time, end_time, kind, title, room, max_trainee, trainee_count, members").gte("lecture_date", start).lte("lecture_date", end).order("start_time"),
    supabase.from("sessions").select("id, kind, member_id, session_no, session_date, class_time, moved_from").gte("session_date", start).lte("session_date", end).in("kind", ["personal", "group"]),
    supabase.from("weekly_schedule").select("weekday, start_time, label, kind, member_id").order("start_time"),
    supabase.from("members").select("id, name, cautions"),
    supabase.from("sessions").select("member_id, session_no").eq("kind", "personal").not("session_no", "is", null).order("session_no", { ascending: false }).limit(3000),
    supabase.from("app_settings").select("sm_last_sync_at, sm_subdomain").maybeSingle(),
    supabase.from("sessions").select("id", { count: "exact", head: true }).like("needs_review", "요일 불일치%"),
    // lessons dragged away from a planned slot of this week (they may now sit in another week)
    supabase.from("sessions").select("kind, member_id, moved_from").gte("moved_from", start).lte("moved_from", `${end} 99`),
    // planned slots whose lesson was deleted
    supabase.from("schedule_hidden").select("slot_date, slot_time, kind, member_id").gte("slot_date", start).lte("slot_date", end),
  ]);
  const hidden = (hiddenRows ?? []) as { slot_date: string; slot_time: string | null; kind: string; member_id: number | null }[];
  const movedAway = new Set((movedRows ?? []).map((x) => `${x.kind === "group" ? "g" : `p${x.member_id}`}|${x.moved_from}`));

  const byNorm = new Map<string, Member>();
  for (const m of (members ?? []) as Member[]) if (!byNorm.has(norm(m.name))) byNorm.set(norm(m.name), m);
  const mById = new Map(((members ?? []) as Member[]).map((m) => [m.id, m]));
  const lastNo = new Map<number, number>();
  for (const r of lastRows ?? []) if (r.member_id && !lastNo.has(r.member_id)) lastNo.set(r.member_id, r.session_no as number);
  const sessions = (sess ?? []) as Sess[];
  const lectures = (ext ?? []) as Ext[];
  const fromStudio = lectures.length > 0;
  const lastSync = settings?.sm_last_sync_at ? new Date(settings.sm_last_sync_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : null;


  // one display row per lecture (from StudioMate), or per timetable slot when this week hasn't been fetched
  type Row = { date: string; time: string; end: string | null; kind: "personal" | "group"; title: string; names: string[]; member: Member | null; count?: string; room?: string | null; session?: Sess };
  const baseRows = (date: string): Row[] => {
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
  // put the app's actual lessons on the grid: match them to the planned rows, and add any lesson that was moved or added elsewhere
  const groupTimesOf = (date: string) => (sched ?? []).filter((x) => x.weekday === weekdayOf(date) && (x.kind === "그룹" || x.label === "그룹")).map((x) => x.start_time).sort();
  const memberTimeOf = (memberId: number | null, date: string) => (sched ?? []).find((x) => x.member_id === memberId && x.weekday === weekdayOf(date))?.start_time;
  const rowsFor = (date: string): Row[] => {
    const pool = sessions.filter((x) => x.session_date === date);
    const used = new Set<number>();
    const out = baseRows(date).map((r) => {
      const m = r.member;
      const hit = r.kind === "personal"
        ? (m ? pool.find((x) => !used.has(x.id) && x.kind === "personal" && x.member_id === m.id) : undefined)
        : pool.find((x) => !used.has(x.id) && x.kind === "group" && x.class_time === r.time) ?? pool.find((x) => !used.has(x.id) && x.kind === "group" && !x.class_time);
      if (!hit) return r;
      used.add(hit.id);
      return { ...r, session: hit, time: hit.class_time ?? r.time };
    }).filter((r) => r.session || !movedAway.has(`${r.kind === "group" ? "g" : `p${r.member?.id}`}|${date} ${r.time}`)) // planned slot whose lesson was moved elsewhere
      .filter((r) => r.session || !hidden.some((h) => h.slot_date === date && h.kind === r.kind && (r.kind === "group" ? h.slot_time === r.time : h.member_id != null && h.member_id === r.member?.id)));
    // a deleted whole-day group class took the day's first open group slot
    for (const h of hidden.filter((h) => h.slot_date === date && h.kind === "group" && !h.slot_time)) {
      const i = out.findIndex((r) => r.kind === "group" && !r.session);
      if (i >= 0) out.splice(i, 1);
    }
    for (const x of pool) {
      if (used.has(x.id)) continue;
      const m = x.member_id ? mById.get(x.member_id) ?? null : null;
      out.push({
        date, end: null, session: x, member: m, names: m ? [m.name] : [],
        kind: x.kind === "group" ? "group" : "personal",
        title: x.kind === "group" ? "그룹수업" : m?.name ?? "회원",
        time: x.class_time ?? (x.kind === "group" ? groupTimesOf(date)[0] : memberTimeOf(x.member_id, date)) ?? "09:00",
      });
    }
    return out.sort((a, b) => a.time.localeCompare(b.time));
  };

  const range = `${Number(start.slice(5, 7))}월 ${Number(start.slice(8, 10))}일 ~ ${start.slice(5, 7) === fri.slice(5, 7) ? "" : `${Number(fri.slice(5, 7))}월 `}${Number(fri.slice(8, 10))}일`;
  const hourOf = (t: string) => Math.min(16, Math.max(9, Number(t.slice(0, 2)) || 9));
  const byDay = new Map(days.map((d) => [d, rowsFor(d)]));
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
        <SyncButton subdomain={settings?.sm_subdomain || "haum-pdc"} last={lastSync} />
      </header>

      {!fromStudio && (
        <div className="muted" style={{ fontSize: 13 }}>이 주는 아직 스튜디오메이트에서 받지 않아 앱의 주간 시간표 기준으로 보여 줍니다.</div>
      )}

      <div className="sg-wrap">
        <div className="sg" role="grid" aria-label="주간 스케줄">
          <div className="sg-corner" />
          {days.map((date) => (
            <div key={date} className={date === today ? "sg-day today" : "sg-day"} role="columnheader">
              <strong>{weekdayOf(date)}</strong> <span>{Number(date.slice(5, 7))}/{Number(date.slice(8, 10))}</span>
              {date === today && <span className="chip accent" style={{ marginLeft: 6 }}>오늘</span>}
            </div>
          ))}
          {HOURS.map((h) => (
            <Fragment key={h}>
              <div className="sg-hour" role="rowheader">{String(h).padStart(2, "0")}:00</div>
              {days.map((date) => {
                const cell = (byDay.get(date) ?? []).filter((r) => hourOf(r.time) === h);
                return (
                  <div key={date + h} className={date === today ? "sg-cell today" : "sg-cell"} role="gridcell" data-date={date} data-hour={h}>
                    {cell.map((r, i) => {
                      if (r.kind === "group") {
                        const g = r.session;
                        const create = createGroupSessionAt.bind(null, r.date, fromStudio ? r.time : null);
                        return (
                          <div key={i} className={g ? "sg-card group clickable" : "sg-card group"} title={r.names.join(", ") || undefined}
                            {...(g ? { draggable: true, "data-session": g.id, "data-time": r.time, "data-whole": g.class_time ? "0" : "1", "data-moved": g.moved_from ?? "", "data-label": `${fmtDate(r.date)} ${r.time} 그룹수업` } : {})}>
                            {g && <Link className="sg-cover" href={`/sessions/${g.id}${!g.class_time && fromStudio ? `?t=${r.time}` : ""}`} aria-label={`${r.time} 그룹수업 보기`} />}
                            <div className="sg-top"><span className="sg-time">{r.time}</span><span className="sg-kind">그룹</span>{r.count && <span className="sg-sub">{r.count}</span>}</div>
                            <div className="sg-name">{fromStudio ? r.title : "그룹수업"}</div>
                            {r.names.length > 0 && <div className="sg-sub sg-names">{r.names.join(", ")}</div>}
                            {!g && (
                              <div className="sg-actions">
                                <form action={create}><SubmitButton className="btn small" pendingText="만드는 중…">수업 생성</SubmitButton></form>
                                <HideSlotButton date={r.date} time={r.time} kind="group" memberId={null} label={`${fmtDate(r.date)} ${r.time} 그룹수업`} />
                              </div>
                            )}
                          </div>
                        );
                      }
                      const m = r.member;
                      const done = r.session;
                      const startLesson = m ? startPersonalSession.bind(null, m.id, r.date, r.time) : null;
                      return (
                        <div key={i} className={done ? "sg-card personal clickable" : "sg-card personal"}
                          {...(done ? { draggable: true, "data-session": done.id, "data-time": r.time, "data-whole": "0", "data-moved": done.moved_from ?? "", "data-label": `${fmtDate(r.date)} ${r.time} ${r.title}` } : {})}>
                          {done && <Link className="sg-cover" href={`/sessions/${done.id}`} aria-label={`${r.time} ${r.title} 수업 보기`} />}
                          <div className="sg-top">
                            <span className="sg-time">{r.time}</span><span className="sg-kind">개인</span>
                            {m?.cautions && <span className="chip warn" title={m.cautions} style={{ padding: "1px 6px", fontSize: 11 }}>주의</span>}
                          </div>
                          <div className="sg-name">{m ? <Link href={`/members/${m.id}`}>{r.title}</Link> : r.title}</div>
                          <div className="sg-sub">{m ? (done ? `${done.session_no}회차` : `다음 ${(lastNo.get(m.id) ?? 0) + 1}회차`) : r.names.length ? "앱에 없는 회원" : ""}</div>
                          {!done && (
                            <div className="sg-actions">
                              {startLesson ? <form action={startLesson}><SubmitButton className="btn small" pendingText="만드는 중…">수업 생성</SubmitButton></form>
                                : r.names.length ? <Link className="btn small" href="/members/new">회원 추가</Link> : null}
                              {m && <HideSlotButton date={r.date} time={r.time} kind="personal" memberId={m.id} label={`${fmtDate(r.date)} ${r.time} ${r.title}`} />}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </Fragment>
          ))}
        </div>
      </div>
      <ScheduleDnD />
      <div className="muted" style={{ fontSize: 12 }}>
        <span className="sg-legend personal" /> 개인 <span className="sg-legend group" style={{ marginLeft: 10 }} /> 그룹 · "수업 생성"은 지난 회차(그룹은 빈 수업)로 그 날짜·시간 수업을 만듭니다. "주의"에 마우스를 올리면 금기·주의 내용이 보입니다. 만들어진 수업은 박스를 끌어 다른 날짜·시간 칸에 놓으면 일정이 바뀝니다.
      </div>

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
