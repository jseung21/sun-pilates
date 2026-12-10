import { hitForbidden } from "@/lib/util";

type Line = { block_order: string | null; body_part: string | null; setup: string | null; line_type: string; step_no: number | null; content: string | null; note: string | null; source_block_id: number | null };

/** Read-only lesson view: sequence grouped by 동작 세트, easy to read during class. */
export default function SessionView({ lines, setNames, forbidden }: { lines: Line[]; setNames: Record<number, string>; forbidden: string[] }) {
  const groups: { order: string; part: string; src: number | null; items: Line[] }[] = [];
  for (const l of lines) {
    const order = l.block_order ?? "";
    const last = groups[groups.length - 1];
    if (last && last.order === order) {
      last.items.push(l);
      if (!last.part && l.body_part) last.part = l.body_part;
      if (last.src !== l.source_block_id) last.src = null;
    } else groups.push({ order, part: l.body_part ?? "", src: l.source_block_id, items: [l] });
  }
  const visible = groups.map((g) => ({ ...g, items: g.items.filter((l) => (l.content ?? "").trim() || (l.setup ?? "").trim() || (l.note ?? "").trim()) })).filter((g) => g.items.length);

  if (!visible.length) return <section className="card muted">아직 적힌 동작이 없습니다. 오른쪽 위 "수정"을 눌러 시퀀스를 입력하세요.</section>;

  return (
    <div className="sv">
      {visible.map((g, i) => {
        const stretch = g.order === "*";
        const title = stretch ? (/스트레칭|쿨다운/.test(g.part) ? g.part : ["스트레칭", g.part].filter(Boolean).join(" · ")) : g.part || "동작 세트";
        return (
          <section key={i} className={stretch ? "sv-block stretch" : "sv-block"}>
            <header className="sv-head">
              <span className="sv-no" aria-hidden>{stretch ? "*" : g.order || "·"}</span>
              <h3>{title}</h3>
              {g.src != null && setNames[g.src] && <span className="chip accent" title="동작 세트에서 불러옴">{setNames[g.src]}</span>}
            </header>
            <ol className="sv-lines">
              {g.items.map((l, j) => {
                const text = (l.content || l.setup || "").trim();
                const hit = l.line_type === "동작" ? hitForbidden(text, forbidden) : null;
                if (l.line_type !== "동작") {
                  return (
                    <li key={j} className="sv-setup">
                      <span className="sv-tag">{l.line_type === "메모" ? "메모" : "세팅"}</span>
                      <span>{text}</span>
                      {l.note && <span className="sv-note">{l.note}</span>}
                    </li>
                  );
                }
                return (
                  <li key={j} className={hit ? "sv-move hit" : "sv-move"}>
                    <span className="sv-step">{l.step_no ?? ""}</span>
                    <span className="sv-text">
                      {text.split(/\s*>\s*/).map((part, k, arr) => (
                        <span key={k}>{part}{k < arr.length - 1 && <span className="sv-arrow" aria-label="다음">›</span>}</span>
                      ))}
                      {l.note && <span className="sv-note">{/^https?:\/\//.test(l.note) ? <a href={l.note} target="_blank" rel="noreferrer">링크</a> : l.note}</span>}
                      {hit && <span className="chip warn" style={{ marginLeft: 8 }}>주의: {hit}</span>}
                    </span>
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}
    </div>
  );
}
