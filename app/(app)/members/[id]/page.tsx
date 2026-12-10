import SubmitButton from "@/components/SubmitButton";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { startPersonalSession } from "@/lib/actions";
import MemberForm from "@/components/MemberForm";
import { fetchAll, fmtDate } from "@/lib/util";

export const dynamic = "force-dynamic";

export default async function MemberPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string; all?: string }> }) {
  const { id } = await params;
  const { edit, all } = await searchParams;
  const memberId = Number(id);
  const supabase = await createClient();
  const { data: m } = await supabase.from("members").select("*").eq("id", memberId).maybeSingle();
  if (!m) notFound();

  if (edit) {
    return (
      <>
        <header className="row"><Link href={`/members/${m.id}`}>← {m.name}</Link><h1 style={{ flex: 1 }}>회원 정보 수정</h1></header>
        <MemberForm m={m} />
      </>
    );
  }

  const sessions = await fetchAll<{ id: number; session_no: number | null; cycle_no: number | null; session_date: string | null; date_raw: string | null; equipment: string | null; purpose: string | null; status: string }>((a, b) =>
    supabase.from("sessions").select("id, session_no, cycle_no, session_date, date_raw, equipment, purpose, status")
      .eq("kind", "personal").eq("member_id", memberId)
      .order("session_date", { ascending: false, nullsFirst: false }).order("id", { ascending: false }).range(a, b));
  const ids = sessions.map((s) => s.id);
  const lines = ids.length
    ? await fetchAll<{ session_id: number; body_part: string | null; line_type: string }>((a, b) =>
        supabase.from("session_lines").select("session_id, body_part, line_type").in("session_id", ids.slice(0, 400)).range(a, b))
    : [];

  // parts per session, and how many sessions touched each part
  const partsBySession = new Map<number, Set<string>>();
  for (const l of lines) {
    for (const p of (l.body_part ?? "").split("/")) {
      const t = p.trim();
      if (!t || /스트레칭|쿨다운/.test(t)) continue;
      if (!partsBySession.has(l.session_id)) partsBySession.set(l.session_id, new Set());
      partsBySession.get(l.session_id)!.add(t);
    }
  }
  const freq = new Map<string, number>();
  for (const set of partsBySession.values()) for (const p of set) freq.set(p, (freq.get(p) ?? 0) + 1);
  const top = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const max = top[0]?.[1] ?? 1;
  const numbered = sessions.filter((s) => s.session_no != null);
  const shown = all ? sessions : sessions.slice(0, 12);
  const start = startPersonalSession.bind(null, m.id, undefined, undefined);
  const first = numbered.length ? numbered[numbered.length - 1].session_date : null;

  return (
    <>
      <header className="row">
        <div style={{ flex: "1 1 280px" }}>
          <h1>{m.name}</h1>
          <div className="muted">{m.kind} · {(m.schedule ?? "스케줄 미등록").replace(/\n/g, " / ")} · {numbered.length}회 기록{first ? ` · ${first} 시작` : ""}</div>
        </div>
        <form action={start}><SubmitButton className="btn primary">{(numbered[0]?.session_no ?? 0) + 1}회차 기록 시작</SubmitButton></form>
        <Link className="btn" href={`/members/${m.id}?edit=1`}>회원 정보 수정</Link>
      </header>

      {m.cautions ? <div className="warn"><strong>금기 · 주의</strong>{"\n"}{m.cautions}</div>
        : <div className="muted">금기·주의 사항이 비어 있습니다. <Link href={`/members/${m.id}?edit=1`}>추가하기</Link> — 수업 기록에서 해당 동작을 넣으면 경고해 줍니다.</div>}

      <div className="cols">
        <div className="col-1">
          <section className="card"><h2>회원 특징</h2><div style={{ whiteSpace: "pre-line", fontSize: 14, color: "var(--ink-2)" }}>{m.traits || "—"}</div></section>
          <section className="card"><h2>운동 방향</h2><div style={{ whiteSpace: "pre-line", fontSize: 14, color: "var(--ink-2)" }}>{m.direction || "—"}</div></section>
          {m.notes && <section className="card"><h2>참고</h2><div style={{ whiteSpace: "pre-line", fontSize: 14 }}>{m.notes}</div></section>}
        </div>
        <div className="col-2">
          {top.length > 0 && (
            <section className="card">
              <h2>자주 다룬 운동부위 <span className="muted">최근 {Math.min(ids.length, 400)}회 중 다룬 수업 수</span></h2>
              <div style={{ display: "grid", gridTemplateColumns: "100px minmax(0,1fr) 36px", gap: "10px 12px", alignItems: "center", fontSize: 13 }}>
                {top.map(([p, n]) => (
                  <div key={p} style={{ display: "contents" }}>
                    <span>{p}</span><div className="bar" style={{ width: `${(n / max) * 100}%` }} /><span className="muted">{n}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
          <section className="card">
            <div className="row" style={{ marginBottom: 6 }}><h2 style={{ margin: 0, flex: 1 }}>수업 기록</h2>{!all && sessions.length > 12 && <Link href={`/members/${m.id}?all=1`}>전체 {sessions.length}개 보기</Link>}</div>
            <div className="list">
              {shown.map((s) => (
                <Link key={s.id} href={`/sessions/${s.id}`}>
                  <span style={{ width: 100, fontWeight: 700 }}>{s.session_no ? `${s.session_no}회차` : "회차 없음"}<span className="muted" style={{ display: "block", fontWeight: 400 }}>{s.session_date ? fmtDate(s.session_date) : s.date_raw ?? ""}</span></span>
                  <span style={{ flex: "1 1 200px", fontSize: 14, color: "var(--ink-2)" }}>{s.equipment ?? ""}{s.purpose ? ` · ${s.purpose}` : ""}</span>
                  <span style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                    {[...(partsBySession.get(s.id) ?? [])].slice(0, 3).map((p) => <span key={p} className="chip">{p}</span>)}
                    {s.status === "planned" && <span className="chip warn">작성 중</span>}
                  </span>
                </Link>
              ))}
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
