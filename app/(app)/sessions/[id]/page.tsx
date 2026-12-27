import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import SessionEditor from "@/components/SessionEditor";
import SessionView from "@/components/SessionView";
import LessonMemo from "@/components/LessonMemo";
import PastLessonsDrawer from "@/components/PastLessonsDrawer";
import DeleteSessionButton from "@/components/DeleteSessionButton";
import { blockSignature, fetchAll, fmtDate, forbiddenWords, weekdayOf } from "@/lib/util";
import type { Move } from "@/lib/moves";

export const dynamic = "force-dynamic";

export default async function SessionPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string; new?: string; edit?: string; t?: string; existing?: string; c?: string }> }) {
  const { id } = await params;
  const { from, new: isNew, edit, t, existing, c: copiedAt } = await searchParams;
  const editing = !!edit;
  const supabase = await createClient();
  const { data: s } = await supabase.from("sessions").select("*").eq("id", Number(id)).maybeSingle();
  if (!s) notFound();
  const [{ data: lines }, { data: member }, { data: names }, { data: att }, { data: prev }] = await Promise.all([
    supabase.from("session_lines").select("block_order, body_part, setup, line_type, step_no, content, note, source_block_id, set_equipment, set_note").eq("session_id", s.id).order("line_no").limit(1000),
    s.member_id ? supabase.from("members").select("id, name, cautions, traits, direction").eq("id", s.member_id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("exercise_usage").select("exercise, personal_count, group_count").order("personal_count", { ascending: false }).limit(1000),
    s.kind === "group" ? supabase.from("attendance").select("id, class_time, attendee, tag").eq("session_id", s.id).order("id") : Promise.resolve({ data: [] }),
    s.member_id
      ? supabase.from("sessions").select("id, session_no, session_date").eq("member_id", s.member_id).lt("session_date", s.session_date ?? "9999-12-31").order("session_date", { ascending: false }).limit(1).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const { data: blocks } = await supabase.from("blocks").select("id, name, body_part, kind, equipment, note").order("name").limit(1000);
  // 등록 동작 목록 (수정 화면에서 체크해 고르는 동작)
  const moves = editing ? await fetchAll<Move>((a, b) => supabase.from("moves").select("id, body_part, content, note").order("id").range(a, b)) : [];
  const srcIds = [...new Set((lines ?? []).map((l) => l.source_block_id).filter((x): x is number => x != null))];
  const sources: Record<number, { name: string; sig: string }> = {};
  if (srcIds.length) {
    const { data: bl } = await supabase.from("block_lines").select("block_id, line_type, step_no, setup, content, note").in("block_id", srcIds).order("line_no");
    for (const id of srcIds) {
      const b = (blocks ?? []).find((x) => x.id === id);
      if (b) sources[id] = { name: b.name, sig: blockSignature((bl ?? []).filter((l) => l.block_id === id)) };
    }
  }
  // personal lessons without a saved time: use the member's timetable slot for that weekday
  // group classes shared by all time slots: the group times of that weekday's timetable
  let scheduled: string | null = null;
  if (!s.class_time && s.member_id && s.session_date) {
    const { data: slot } = await supabase.from("weekly_schedule").select("start_time").eq("member_id", s.member_id).eq("weekday", weekdayOf(s.session_date)).order("start_time").limit(1).maybeSingle();
    scheduled = slot?.start_time ?? null;
  } else if (!s.class_time && s.kind === "group" && s.session_date) {
    const { data: gs } = await supabase.from("weekly_schedule").select("start_time, kind, label").eq("weekday", weekdayOf(s.session_date)).order("start_time");
    const times = (gs ?? []).filter((g) => g.kind === "그룹" || g.label === "그룹").map((g) => g.start_time);
    scheduled = times.length ? times.join(" · ") : null;
  }
  // an all-day group class opened from one time slot (?t=10:10): show only that time
  const slot = s.kind === "group" && !s.class_time && t && /^\d{2}:\d{2}$/.test(t) ? t : null;
  const time = s.class_time ?? slot ?? scheduled;
  const setNames: Record<number, string> = Object.fromEntries(Object.entries(sources).map(([k, v]) => [k, v.name]));
  const { data: copiedFrom } = from ? await supabase.from("sessions").select("id, session_date").eq("id", Number(from)).maybeSingle() : { data: null };
  let peopleNames: string[] = [];
  if (s.kind === "group") {
    const [{ data: ms }, { data: past }] = await Promise.all([
      supabase.from("members").select("name").order("name"),
      supabase.from("attendance").select("attendee").not("attendee", "is", null).order("id", { ascending: false }).limit(5000),
    ]);
    peopleNames = [...new Set([...(ms ?? []).map((m) => m.name), ...(past ?? []).map((a) => a.attendee as string)])].filter(Boolean);
  }
  const back = member ? `/members/${member.id}` : s.kind === "group" ? "/group" : "/library";
  const title = member ? `${member.name} · ${s.session_no ?? "-"}회차` : s.kind === "group" ? `그룹수업 · ${fmtDate(s.session_date)}${s.class_time || slot ? ` ${s.class_time || slot}` : ""}` : s.title ?? "템플릿";

  return (
    <>
      <header className="row">
        <Link href={back}>← {member ? member.name : s.kind === "group" ? "그룹수업" : "라이브러리"}</Link>
        <h1 style={{ flex: "1 1 280px" }}>{title}{editing && <span className="muted" style={{ fontSize: 15, fontWeight: 500, marginLeft: 10 }}>수정 중</span>}</h1>
        {prev && <Link className="btn small" href={`/sessions/${prev.id}`}>이전 회차 ({fmtDate(prev.session_date)})</Link>}
        {!editing && <Link className="btn primary" href={`/sessions/${s.id}?edit=1${slot ? `&t=${slot}` : ""}`}>수정</Link>}
        {!editing && (
          <DeleteSessionButton id={s.id} back={back} group={s.kind === "group"} slot={slot}
            label={member ? `${member.name} ${s.session_no ?? ""}회차 · ${fmtDate(s.session_date)}` : `${fmtDate(s.session_date)} 그룹수업${s.class_time ? ` ${s.class_time}` : slot ? " (그날 공통 수업 전체)" : ""}`} />
        )}
      </header>
      {!editing && (
        <section className="card sv-meta">
          <span><span className="sv-k">날짜</span><strong>{fmtDate(s.session_date)}</strong></span>
          <span><span className="sv-k">시간</span><strong>{time ?? "미정"}</strong>{!s.class_time && !slot && scheduled && <span className="muted" style={{ fontSize: 12, marginLeft: 4 }}>(시간표)</span>}</span>
          {s.purpose && <span><span className="sv-k">목적</span>{s.purpose}</span>}
          {s.kind === "group" && (() => {
            const focus = s.class_time ?? slot;
            const people = (att ?? []).filter((x) => x.attendee && (!focus || (x.class_time ?? "") === focus));
            const times = [...new Set(people.map((x) => x.class_time ?? ""))].sort();
            return (
              <span style={{ flexBasis: "100%", display: "flex", flexDirection: "column", gap: 6 }}>
                {people.length === 0 && <span><span className="sv-k">참석 회원</span><span className="muted">기록 없음</span></span>}
                {times.map((t) => (
                  <span key={t} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <span className="sv-k">참석 회원{!focus && t ? ` ${t}` : ""}</span>
                    <span className="sv-people">{people.filter((x) => (x.class_time ?? "") === t).map((x) => <span key={x.id} className={x.tag ? "chip warn" : "chip"}>{x.attendee}{x.tag ? ` · ${x.tag}` : ""}</span>)}</span>
                  </span>
                ))}
              </span>
            );
          })()}
        </section>
      )}
      {editing && existing && (
        <div className="warn" style={{ background: "var(--accent-soft)", color: "var(--accent-ink)" }}>
          <strong>이미 있는 수업을 열었습니다</strong> — 같은 {s.kind === "group" ? "날짜·시간의 그룹수업" : "날 이 회원의 수업"}이 있어서 새로 만들지 않았습니다. 다른 수업이 필요하면 여기서 날짜·시간을 바꿔 저장하세요.
        </div>
      )}
      {editing && isNew && s.kind === "group" && (
        <div className="warn" style={{ background: "var(--accent-soft)", color: "var(--accent-ink)" }}>
          <strong>신규 그룹수업</strong> — 날짜·시간을 고르고, 참석 회원과 동작 세트를 넣은 뒤 저장하세요.
        </div>
      )}
      {editing && copiedFrom && (
        <div className="warn" style={{ background: "var(--accent-soft)", color: "var(--accent-ink)" }}>
          <strong>새 그룹수업</strong> — <Link href={`/sessions/${copiedFrom.id}`}>{fmtDate(copiedFrom.session_date)} 수업</Link>의 시퀀스를 복사해 오늘 날짜{s.class_time ? ` ${s.class_time} 시간대` : ""} 수업으로 만들었습니다. 날짜·시간·기구·목적과 동작을 확인하고 저장하세요.
        </div>
      )}
      {s.needs_review && <div className="warn">가져오기 확인 필요: {s.needs_review} (원본 표기 {s.date_raw})</div>}
      <div className="cols">
        <div className="col-2" style={{ flex: "3 1 560px" }}>
          {editing ? (
          <SessionEditor
              key={copiedAt ?? "base"}
              session={{ id: s.id, kind: s.kind, session_no: s.session_no, session_date: s.session_date, class_time: s.kind === "group" ? s.class_time : time, equipment: s.equipment, purpose: s.purpose, memo: s.memo, status: s.status }}
              initialLines={lines ?? []}
              forbidden={forbiddenWords(member?.cautions)}
              names={(names ?? []).map((n) => n.exercise)}
              blocks={blocks ?? []}
              moves={moves}
              sources={sources}
              originLabel={`${title} (${s.session_date ?? ""})`}
              attendance={att ?? []}
              peopleNames={peopleNames}
              label={member ? `${member.name} ${s.session_no ?? ""}회차` : `${fmtDate(s.session_date)} 그룹수업${s.class_time ? ` ${s.class_time}` : ""}`}
              back={back}
              slotTime={slot}
            />
          ) : (
            <>
              <LessonMemo id={s.id} initial={s.memo} shared={s.kind === "group" && !s.class_time} />
              <SessionView lines={lines ?? []} setNames={setNames} forbidden={forbiddenWords(member?.cautions)} equipment={s.equipment} />
            </>
          )}
        </div>
        {member && (
        <aside className="col-1" style={{ flex: "1 1 260px", maxWidth: 360 }}>
          {(
            <>
              {member.cautions && <div className="warn"><strong>금기 · 주의</strong>{"\n"}{member.cautions}</div>}
              <section className="card"><h2>회원 특징</h2><div style={{ whiteSpace: "pre-line", fontSize: 13, color: "var(--ink-2)" }}>{member.traits || "—"}</div></section>
              <section className="card"><h2>운동 방향</h2><div style={{ whiteSpace: "pre-line", fontSize: 13, color: "var(--ink-2)" }}>{member.direction || "—"}</div></section>
            </>
          )}
        </aside>
        )}
      </div>
      <PastLessonsDrawer kind={s.kind} memberId={s.member_id} memberName={member?.name ?? null} currentId={s.id} editing={editing} editHref={`/sessions/${s.id}?edit=1${slot ? `&t=${slot}` : ""}`} />
    </>
  );
}
