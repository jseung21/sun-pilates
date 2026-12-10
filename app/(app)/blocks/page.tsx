import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/util";

export const dynamic = "force-dynamic";

export default async function Blocks({ searchParams }: { searchParams: Promise<{ q?: string; part?: string; kind?: string }> }) {
  const { q = "", part = "", kind = "" } = await searchParams;
  const supabase = await createClient();
  let bq = supabase.from("blocks").select("id, name, body_part, kind, equipment, source, history_count, updated_at").order("name").limit(1000);
  const qs = q.replace(/["\\]/g, "");
  if (qs) bq = bq.or(`name.ilike."%${qs}%",body_part.ilike."%${qs}%"`);
  if (part) bq = bq.ilike("body_part", `%${part}%`);
  if (kind) bq = bq.eq("kind", kind);
  const [{ data: blocks }, lines, used, { data: allParts }] = await Promise.all([
    bq,
    fetchAll<{ block_id: number }>((a, b) => supabase.from("block_lines").select("block_id").eq("line_type", "동작").range(a, b)),
    fetchAll<{ source_block_id: number; session_id: number }>((a, b) =>
      supabase.from("session_lines").select("source_block_id, session_id").not("source_block_id", "is", null).range(a, b)),
    supabase.from("blocks").select("body_part").not("body_part", "is", null).limit(1000),
  ]);
  const moves = new Map<number, number>();
  for (const l of lines) moves.set(l.block_id, (moves.get(l.block_id) ?? 0) + 1);
  const usedIn = new Map<number, Set<number>>();
  for (const u of used) {
    if (!usedIn.has(u.source_block_id)) usedIn.set(u.source_block_id, new Set());
    usedIn.get(u.source_block_id)!.add(u.session_id);
  }
  const partCount = new Map<string, number>();
  for (const p of allParts ?? []) {
    const k = (p.body_part ?? "").split("/")[0].trim();
    if (k) partCount.set(k, (partCount.get(k) ?? 0) + 1);
  }
  const parts = [...partCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k]) => k);
  const href = (p: Record<string, string>) => "/blocks?" + new URLSearchParams({ ...(q ? { q } : {}), ...(part ? { part } : {}), ...(kind ? { kind } : {}), ...p }).toString();

  return (
    <>
      <header className="row">
        <div style={{ flex: "1 1 260px" }}>
          <h1>동작 세트</h1>
          <div className="muted">수업에 넣어 쓰는 동작 묶음. 수업 기록에서 동작 세트 이름을 입력하면 자동완성으로 불러옵니다.</div>
        </div>
        <form className="row" style={{ gap: 8 }}>
          <input className="input" name="q" defaultValue={q} placeholder="동작 세트 이름·부위 검색" aria-label="동작 세트 검색" style={{ width: 220 }} />
          {part && <input type="hidden" name="part" value={part} />}
          <button className="btn">검색</button>
        </form>
        <Link className="btn primary" href="/blocks/new">+ 새 동작 세트</Link>
      </header>

      <div className="row" style={{ gap: 6 }}>
        <Link className={!part && !kind ? "chip accent" : "chip"} href="/blocks">전체</Link>
        <Link className={kind === "stretch" ? "chip accent" : "chip"} href={href({ kind: kind === "stretch" ? "" : "stretch", part: "" })}>스트레칭·쿨다운</Link>
        {parts.map((p) => <Link key={p} className={part === p ? "chip accent" : "chip"} href={href({ part: part === p ? "" : p, kind: "" })}>{p}</Link>)}
      </div>

      <section className="card">
        <div className="list">
          {(blocks ?? []).length === 0 && <div className="li muted">동작 세트가 없습니다. "+ 새 동작 세트"으로 만들거나, 수업 기록에서 동작 세트를 저장하세요.</div>}
          {(blocks ?? []).map((b) => (
            <Link key={b.id} href={`/blocks/${b.id}`}>
              <strong style={{ flex: "1 1 260px" }}>{b.name}</strong>
              {b.kind === "stretch" && <span className="chip">스트레칭</span>}
              {b.equipment && <span className="muted">{b.equipment}</span>}
              <span className="muted">동작 {moves.get(b.id) ?? 0}</span>
              <span className="muted">{[b.history_count ? `기록 ${b.history_count}회` : "", usedIn.get(b.id)?.size ? `앱 ${usedIn.get(b.id)!.size}회` : ""].filter(Boolean).join(" · ")}</span>
            </Link>
          ))}
        </div>
      </section>
    </>
  );
}
