import SubmitButton from "@/components/SubmitButton";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { startGroupSession, startPersonalSession } from "@/lib/actions";
import { fmtDate, todayKST, weekdayOf, WEEKDAYS } from "@/lib/util";

export const dynamic = "force-dynamic";

export default async function Today() {
  const supabase = await createClient();
  const today = todayKST();
  const wd = weekdayOf(today);
  const since = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);

  const [{ data: sched }, { data: todays }, { data: recent }, { count: reviewCount }] = await Promise.all([
    supabase.from("weekly_schedule").select("weekday, start_time, label, kind, member_id").order("start_time"),
    supabase.from("sessions").select("id, kind, member_id, session_no, status, class_time").eq("session_date", today),
    supabase.from("sessions").select("id, member_id, session_no, session_date").eq("kind", "personal").gte("session_date", since),
    supabase.from("sessions").select("id", { count: "exact", head: true }).like("needs_review", "요일 불일치%"),
  ]);

  const memberIds = [...new Set((sched ?? []).map((s) => s.member_id).filter(Boolean))] as number[];
  const { data: members } = memberIds.length
    ? await supabase.from("members").select("id, name, cautions").in("id", memberIds)
    : { data: [] as { id: number; name: string; cautions: string | null }[] };
  const mById = new Map((members ?? []).map((m) => [m.id, m]));

  // latest session number per member (for the "N회차" label)
  const lastNo = new Map<number, number>();
  for (const s of recent ?? []) if (s.member_id && s.session_no) lastNo.set(s.member_id, Math.max(lastNo.get(s.member_id) ?? 0, s.session_no));

  // same member + same 회차 recorded twice recently
  const seen = new Map<string, number>();
  const dups: { member_id: number; session_no: number; date: string }[] = [];
  for (const s of recent ?? []) {
    if (!s.member_id || !s.session_no) continue;
    const k = `${s.member_id}:${s.session_no}`;
    seen.set(k, (seen.get(k) ?? 0) + 1);
    if (seen.get(k) === 2) dups.push({ member_id: s.member_id, session_no: s.session_no, date: s.session_date });
  }
  const dupMembers = dups.length
    ? (await supabase.from("members").select("id, name").in("id", dups.map((d) => d.member_id))).data ?? []
    : [];
  const dupName = new Map(dupMembers.map((m) => [m.id, m.name]));

  const todaySlots = (sched ?? []).filter((s) => s.weekday === wd);
  const groupSlots = todaySlots.filter((s) => s.kind === "그룹" || s.label === "그룹");
  const personalSlots = todaySlots.filter((s) => !(s.kind === "그룹" || s.label === "그룹"));
  const groupToday = (todays ?? []).find((s) => s.kind === "group" && !s.class_time) ?? null;
  const groupBySlot = new Map((todays ?? []).filter((s) => s.kind === "group" && s.class_time).map((s) => [s.class_time as string, s]));
  const order = ["월", "화", "수", "목", "금", "토", "일"];
  const restOfWeek = (sched ?? [])
    .filter((s) => s.kind !== "그룹" && s.label !== "그룹" && order.indexOf(s.weekday) > order.indexOf(wd))
    .sort((a, b) => order.indexOf(a.weekday) - order.indexOf(b.weekday) || a.start_time.localeCompare(b.start_time));

  return (
    <>
      <header className="row">
        <div style={{ flex: "1 1 260px" }}>
          <div className="muted">{today.slice(0, 4)}년</div>
          <h1>{fmtDate(today).replace(/\((.)\)/, "$1요일")}</h1>
        </div>
        <Link className="btn" href="/members">회원 찾기</Link>
      </header>

      <div className="cols">
        <section className="col-2" aria-label="오늘 수업">
          <h2 style={{ margin: 0 }}>오늘 수업 <span className="muted">그룹 {groupSlots.length} · 개인 {personalSlots.length}</span></h2>
          {todaySlots.length === 0 && <div className="card muted">오늘({WEEKDAYS.includes(wd) ? wd : ""}) 시간표에 등록된 수업이 없습니다.</div>}

          {groupSlots.length > 0 && (
            <article className="card row" style={{ alignItems: "flex-start" }}>
              <div style={{ width: 60, fontWeight: 700 }}>{groupSlots[0].start_time}</div>
              <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8 }}>
                <div className="row" style={{ gap: 8 }}>
                  <span className="chip">그룹 {groupSlots.length}타임</span>
                  {groupToday || groupBySlot.size ? <span className="chip accent">시퀀스 있음</span> : <span className="chip warn">시퀀스 미작성</span>}
                </div>
                <div className="row" style={{ gap: 6 }}>
                  {groupSlots.map((g) => {
                    const own = groupBySlot.get(g.start_time);
                    const target = own ?? groupToday;
                    return target
                      ? <Link key={g.start_time} className={own ? "chip accent" : "chip"} href={`/sessions/${target.id}`} title={own ? "이 시간 전용 수업" : "그날 공통 수업"}>{g.start_time}{own ? " 전용" : ""}</Link>
                      : <span key={g.start_time} className="muted">{g.start_time}</span>;
                  })}
                </div>
                <div className="row" style={{ gap: 8 }}>
                  {groupToday || groupBySlot.size ? (
                    <Link className="btn primary small" href={`/sessions/${(groupToday ?? [...groupBySlot.values()][0]).id}`}>시퀀스·출석 열기</Link>
                  ) : (
                    <form action={startGroupSession}><SubmitButton className="btn small">지난 그룹 시퀀스 복사해서 시작</SubmitButton></form>
                  )}
                </div>
              </div>
            </article>
          )}

          {personalSlots.map((s) => {
            const m = s.member_id ? mById.get(s.member_id) : null;
            const done = (todays ?? []).find((t) => t.kind === "personal" && t.member_id === s.member_id);
            const start = m ? startPersonalSession.bind(null, m.id) : null;
            return (
              <article key={s.start_time + s.label} className="card row" style={{ alignItems: "flex-start" }}>
                <div style={{ width: 60, fontWeight: 700 }}>{s.start_time}</div>
                <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8 }}>
                  <div className="row" style={{ gap: 8 }}>
                    <span className="chip accent">개인</span>
                    <strong style={{ fontSize: 16 }}>{s.label}</strong>
                    {m && <span className="muted">{done ? `${done.session_no}회차 · ${done.status === "done" ? "완료" : done.status === "cancelled" ? "취소" : "준비 중"}` : `다음 ${(lastNo.get(m.id) ?? 0) + 1}회차`}</span>}
                  </div>
                  {m?.cautions && <div className="warn"><strong>주의</strong> {m.cautions}</div>}
                  <div className="row" style={{ gap: 8 }}>
                    {done ? (
                      <Link className="btn primary small" href={`/sessions/${done.id}`}>오늘 수업 보기</Link>
                    ) : start ? (
                      <form action={start}><SubmitButton className="btn primary small">지난 회차 복사해서 시작</SubmitButton></form>
                    ) : null}
                    {m && <Link className="btn small" href={`/members/${m.id}`}>회원 카드</Link>}
                  </div>
                </div>
              </article>
            );
          })}
        </section>

        <aside className="col-1">
          <section className="card">
            <h2>이번 주 남은 개인수업</h2>
            <div className="list">
              {restOfWeek.length === 0 && <div className="li muted">없음</div>}
              {restOfWeek.map((s) => (
                <Link key={s.weekday + s.start_time} href={s.member_id ? `/members/${s.member_id}` : "/members"}>
                  <span style={{ width: 22 }} className="muted">{s.weekday}</span>
                  <span style={{ flex: 1 }}>{s.start_time} {s.label}</span>
                  {s.member_id && lastNo.get(s.member_id) && <span className="muted">{(lastNo.get(s.member_id) ?? 0) + 1}회차</span>}
                </Link>
              ))}
            </div>
          </section>

          {(dups.length > 0 || (reviewCount ?? 0) > 0) && (
            <section className="card">
              <h2>확인 필요</h2>
              <div className="list">
                {dups.map((d) => (
                  <Link key={`${d.member_id}-${d.session_no}`} href={`/members/${d.member_id}`}>
                    <span><strong>{dupName.get(d.member_id)}</strong> {d.session_no}회차가 두 번 기록됨</span>
                  </Link>
                ))}
                {(reviewCount ?? 0) > 0 && (
                  <Link href="/group?review=1"><span>적힌 요일과 날짜가 안 맞는 그룹수업 {reviewCount}건</span></Link>
                )}
              </div>
            </section>
          )}
        </aside>
      </div>
    </>
  );
}
