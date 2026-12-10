import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { deleteSession } from "@/lib/actions";
import SessionEditor from "@/components/SessionEditor";
import { blockSignature, fmtDate, forbiddenWords } from "@/lib/util";

export const dynamic = "force-dynamic";

export default async function SessionPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string; new?: string }> }) {
  const { id } = await params;
  const { from, new: isNew } = await searchParams;
  const supabase = await createClient();
  const { data: s } = await supabase.from("sessions").select("*").eq("id", Number(id)).maybeSingle();
  if (!s) notFound();
  const [{ data: lines }, { data: member }, { data: names }, { data: att }, { data: prev }] = await Promise.all([
    supabase.from("session_lines").select("block_order, body_part, setup, line_type, step_no, content, note, source_block_id").eq("session_id", s.id).order("line_no").limit(1000),
    s.member_id ? supabase.from("members").select("id, name, cautions, traits, direction").eq("id", s.member_id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("exercise_usage").select("exercise, personal_count, group_count").order("personal_count", { ascending: false }).limit(1000),
    s.kind === "group" ? supabase.from("attendance").select("id, class_time, attendee, tag").eq("session_id", s.id).order("id") : Promise.resolve({ data: [] }),
    s.member_id
      ? supabase.from("sessions").select("id, session_no, session_date").eq("member_id", s.member_id).lt("session_date", s.session_date ?? "9999-12-31").order("session_date", { ascending: false }).limit(1).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const { data: blocks } = await supabase.from("blocks").select("id, name, body_part, kind").order("name").limit(1000);
  const srcIds = [...new Set((lines ?? []).map((l) => l.source_block_id).filter((x): x is number => x != null))];
  const sources: Record<number, { name: string; sig: string }> = {};
  if (srcIds.length) {
    const { data: bl } = await supabase.from("block_lines").select("block_id, line_type, step_no, setup, content, note").in("block_id", srcIds).order("line_no");
    for (const id of srcIds) {
      const b = (blocks ?? []).find((x) => x.id === id);
      if (b) sources[id] = { name: b.name, sig: blockSignature((bl ?? []).filter((l) => l.block_id === id)) };
    }
  }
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
  const title = member ? `${member.name} · ${s.session_no ?? "-"}회차` : s.kind === "group" ? `그룹수업 · ${fmtDate(s.session_date)}${s.class_time ? ` ${s.class_time}` : ""}` : s.title ?? "템플릿";

  return (
    <>
      <header className="row">
        <Link href={back}>← {member ? member.name : s.kind === "group" ? "그룹수업" : "라이브러리"}</Link>
        <h1 style={{ flex: "1 1 280px" }}>{title}</h1>
        {prev && <Link className="btn small" href={`/sessions/${prev.id}`}>이전 회차 ({fmtDate(prev.session_date)})</Link>}
        <form action={deleteSession}>
          <input type="hidden" name="id" value={s.id} /><input type="hidden" name="back" value={back} />
          <button className="btn small">이 기록 삭제</button>
        </form>
      </header>
      {isNew && s.kind === "group" && (
        <div className="warn" style={{ background: "var(--accent-soft)", color: "var(--accent-ink)" }}>
          <strong>신규 그룹수업</strong> — 날짜·시간을 고르고, 참석 회원과 동작 세트를 넣은 뒤 저장하세요.
        </div>
      )}
      {copiedFrom && (
        <div className="warn" style={{ background: "var(--accent-soft)", color: "var(--accent-ink)" }}>
          <strong>새 그룹수업</strong> — <Link href={`/sessions/${copiedFrom.id}`}>{fmtDate(copiedFrom.session_date)} 수업</Link>의 시퀀스를 복사해 오늘 날짜{s.class_time ? ` ${s.class_time} 시간대` : ""} 수업으로 만들었습니다. 날짜·시간·기구·목적과 동작을 확인하고 저장하세요.
        </div>
      )}
      {s.needs_review && <div className="warn">가져오기 확인 필요: {s.needs_review} (원본 표기 {s.date_raw})</div>}
      <div className="cols">
        <div className="col-2" style={{ flex: "3 1 560px" }}>
          <SessionEditor
            session={{ id: s.id, kind: s.kind, session_no: s.session_no, session_date: s.session_date, class_time: s.class_time, equipment: s.equipment, purpose: s.purpose, memo: s.memo, status: s.status }}
            initialLines={lines ?? []}
            forbidden={forbiddenWords(member?.cautions)}
            names={(names ?? []).map((n) => n.exercise)}
            blocks={blocks ?? []}
            sources={sources}
            originLabel={`${title} (${s.session_date ?? ""})`}
            attendance={att ?? []}
            peopleNames={peopleNames}
          />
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
    </>
  );
}
