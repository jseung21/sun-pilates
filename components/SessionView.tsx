import { autoOrders, hitForbidden, sameSet, seqNumbers } from "@/lib/util";
import SetTitle from "@/components/SetTitle";

type Line = { block_order: string | null; body_part: string | null; setup: string | null; line_type: string; step_no: number | null; content: string | null; note: string | null; source_block_id: number | null; set_equipment?: string | null; set_note?: string | null };

/** Read-only lesson view: sequence grouped by 동작 세트, easy to read during class. */
export default function SessionView({ lines, setNames, forbidden, equipment }: { lines: Line[]; setNames: Record<number, string>; forbidden: string[]; equipment?: string | null }) {
  const groups: { order: string; part: string; src: number | null; eq: string; memo: string; items: Line[] }[] = [];
  for (const l of lines) {
    const order = l.block_order ?? "";
    const last = groups[groups.length - 1];
    if (last && sameSet({ block_order: last.order, body_part: last.part, set_equipment: last.eq, set_note: last.memo, source_block_id: last.src }, l)) {
      last.items.push(l);
      if (!last.part && l.body_part) last.part = l.body_part;
      if (!last.eq && l.set_equipment) last.eq = l.set_equipment;
      if (!last.memo && l.set_note) last.memo = l.set_note;
      if (last.src !== l.source_block_id) last.src = null;
    } else groups.push({ order, part: l.body_part ?? "", src: l.source_block_id, eq: l.set_equipment ?? "", memo: l.set_note ?? "", items: [l] });
  }
  const visible = groups.map((g) => ({ ...g, items: g.items.filter((l) => (l.content ?? "").trim() || (l.setup ?? "").trim() || (l.note ?? "").trim()) })).filter((g) => g.items.length);
  const orders = autoOrders(visible.map((g) => ({ part: g.part, order: g.order })));

  if (!visible.length) return <section className="card muted">아직 적힌 동작이 없습니다. 오른쪽 위 "수정"을 눌러 시퀀스를 입력하세요.</section>;

  return (
    <div className="sv">
      {visible.map((g, i) => {
        const stretch = orders[i] === "*";
        const nums = seqNumbers(g.items);
        return (
          <section key={i} className={stretch ? "sv-block stretch" : "sv-block"}>
            <header className="sv-head">
              <span className="sv-no" aria-hidden>{orders[i]}</span>
              <SetTitle as="h3" part={g.part} equipment={g.eq || equipment} memo={g.memo} stretch={stretch} />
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
                    <span className="sv-step">{nums[j] ?? ""}</span>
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
