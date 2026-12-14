import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import BlockEditor from "@/components/BlockEditor";
import SetTitle from "@/components/SetTitle";
import { fmtDate } from "@/lib/util";

export const dynamic = "force-dynamic";

export default async function BlockPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: b } = await supabase.from("blocks").select("*").eq("id", Number(id)).maybeSingle();
  if (!b) notFound();
  const [{ data: lines }, { data: names }, { data: used }] = await Promise.all([
    supabase.from("block_lines").select("line_type, step_no, setup, content, note").eq("block_id", b.id).order("line_no"),
    supabase.from("exercise_usage").select("exercise").order("personal_count", { ascending: false }).limit(1000),
    supabase.from("session_lines").select("session_id").eq("source_block_id", b.id).limit(2000),
  ]);
  const sids = [...new Set((used ?? []).map((u) => u.session_id))];
  const { data: sessions } = sids.length
    ? await supabase.from("sessions").select("id, kind, session_no, session_date, members(name)").in("id", sids).order("session_date", { ascending: false }).limit(20)
    : { data: [] };

  return (
    <>
      <header className="row">
        <Link href="/blocks">← 동작 세트</Link>
        <h1 className="sr-only">{b.name}</h1>
        <div style={{ flex: "1 1 280px", display: "flex" }}><SetTitle size="lg" part={b.body_part} equipment={b.equipment} memo={b.note} /></div>
      </header>
      <div className="muted">{[b.source, b.origin ? `처음: ${b.origin}` : "", b.history_count ? `엑셀 기록에서 ${b.history_count}번 쓰임` : ""].filter(Boolean).join(" · ")}</div>
      <div className="cols">
        <div className="col-2" style={{ flex: "3 1 560px" }}>
          <BlockEditor block={b} initialLines={lines ?? []} names={(names ?? []).map((n) => n.exercise)} />
        </div>
        <aside className="col-1" style={{ flex: "1 1 240px", maxWidth: 340 }}>
          <section className="card">
            <h2>이 동작 세트를 넣은 수업</h2>
            <div className="list">
              {(sessions ?? []).length === 0 && <div className="li muted">아직 앱에서 넣은 수업이 없습니다.</div>}
              {(sessions ?? []).map((s) => {
                const m = (s as unknown as { members: { name: string } | null }).members;
                return (
                  <Link key={s.id} href={`/sessions/${s.id}`}>
                    <span style={{ flex: 1 }}>{m?.name ?? (s.kind === "group" ? "그룹수업" : "템플릿")}{s.session_no ? ` ${s.session_no}회차` : ""}</span>
                    <span className="muted">{fmtDate(s.session_date)}</span>
                  </Link>
                );
              })}
            </div>
          </section>
        </aside>
      </div>
    </>
  );
}
