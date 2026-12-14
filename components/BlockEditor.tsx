"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import SetTitle from "@/components/SetTitle";
import { blockKind, blockName, createBlock, DUP_MSG, nameTaken, replaceBlockLines } from "@/lib/blocks";

type L = { key: number; line_type: string; step_no: number | null; setup: string; content: string; note: string };
type Raw = { line_type: string; step_no: number | null; setup: string | null; content: string | null; note: string | null };
type Block = { id?: number; name: string; body_part: string | null; kind: string; equipment: string | null; note: string | null };

let seq = 1;
const toL = (r: Partial<Raw>): L => ({ key: seq++, line_type: r.line_type ?? "동작", step_no: r.step_no ?? null, setup: r.setup ?? "", content: r.content ?? "", note: r.note ?? "" });

/** inline: shown expanded inside the /blocks list (no own datalist, stays on the list after copy/delete). */
export default function BlockEditor({ block, initialLines, names, inline = false, onDeleted }: { block: Block; initialLines: Raw[]; names: string[]; inline?: boolean; onDeleted?: () => void }) {
  const router = useRouter();
  const [meta, setMeta] = useState({ body_part: block.body_part ?? "", equipment: block.equipment ?? "", note: block.note ?? "" });
  const autoName = blockName(meta.body_part, meta.equipment, meta.note);
  const [lines, setLines] = useState<L[]>(() => (initialLines.length ? initialLines.map(toL) : [toL({ step_no: 1 })]));
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [armDelete, setArmDelete] = useState(false);

  const set = (key: number, patch: Partial<L>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const move = (key: number, d: -1 | 1) => setLines((ls) => {
    const i = ls.findIndex((l) => l.key === key), j = i + d;
    if (j < 0 || j >= ls.length) return ls;
    const c = [...ls]; [c[i], c[j]] = [c[j], c[i]]; return c;
  });
  const addLine = () => setLines((ls) => {
    const steps = ls.filter((l) => l.line_type === "동작" && l.step_no != null).map((l) => l.step_no as number);
    return [...ls, toL({ step_no: steps.length ? Math.max(...steps) + 1 : 1 })];
  });

  async function save(asCopy = false) {
    if (!meta.body_part.trim()) { setMsg("운동부위를 입력하세요."); return; }
    const name = autoName;
    setBusy(true); setMsg("");
    try {
      const body = { name, body_part: meta.body_part.trim() || null, kind: blockKind(meta.body_part), equipment: meta.equipment.trim() || null, note: meta.note.trim() || null };
      if (await nameTaken(name, asCopy ? undefined : block.id)) {
        setMsg(asCopy ? `복제하려면 메모(또는 운동부위·기구)를 바꿔 이름이 겹치지 않게 하세요. 지금 이름: "${name}"` : DUP_MSG(name));
        return;
      }
      if (block.id && !asCopy) {
        const { error } = await createClient().from("blocks").update(body).eq("id", block.id);
        if (error) throw error;
        await replaceBlockLines(block.id, lines);
        setMsg("저장됨");
        router.refresh();
      } else {
        const id = await createBlock({ ...body, source: "직접 추가" }, lines);
        router.push(inline ? `/blocks?open=${id}#b${id}` : `/blocks/${id}`);
        if (inline) router.refresh();
      }
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!block.id) return;
    if (!armDelete) { setArmDelete(true); return; }
    setBusy(true);
    const { error } = await createClient().from("blocks").delete().eq("id", block.id);
    if (error) { setMsg(error.message); setBusy(false); return; }
    if (inline) { onDeleted?.(); router.refresh(); return; }
    router.push("/blocks");
    router.refresh();
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {!inline && <datalist id="ex-names">{names.map((n) => <option key={n} value={n} />)}</datalist>}
      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div className="row">
          <label className="field" style={{ flex: "1 1 180px" }}>운동부위<input className="input" value={meta.body_part} onChange={(e) => setMeta({ ...meta, body_part: e.target.value })} placeholder="예: 코어, 스트레칭" /></label>
          <label className="field" style={{ flex: "2 1 220px" }}>기구<input className="input" value={meta.equipment} onChange={(e) => setMeta({ ...meta, equipment: e.target.value })} placeholder="예: 리포머 / 짐볼" /></label>
        </div>
        <label className="field">메모<input className="input" value={meta.note} onChange={(e) => setMeta({ ...meta, note: e.target.value })} placeholder="이름 뒤에 붙습니다 — 예: 초급, 허리 주의, 데드버그 시리즈" /></label>
        <div className="block-name-preview">
          <span className="muted">동작 세트 이름 (자동)</span>
          {autoName ? <SetTitle size="md" part={meta.body_part} equipment={meta.equipment} memo={meta.note} /> : <strong>운동부위를 입력하세요</strong>}
          {block.id && block.name !== autoName && autoName && <span className="muted" style={{ fontSize: 12 }}>저장하면 &quot;{block.name}&quot;에서 바뀝니다</span>}
          {blockKind(meta.body_part) === "stretch" && <span className="chip">스트레칭·쿨다운</span>}
        </div>
      </section>

      <section className="block">
        {lines.map((l) => (
          <div key={l.key} className="line">
            <select className="select" aria-label="줄 종류" value={l.line_type} onChange={(e) => set(l.key, { line_type: e.target.value })} style={{ padding: "7px 4px", fontSize: 13 }}>
              <option value="동작">동작</option><option value="세팅·메모">세팅</option><option value="메모">메모</option>
            </select>
            <input className="input" aria-label="동작 번호" inputMode="numeric" value={l.step_no ?? ""} placeholder="번호" onChange={(e) => set(l.key, { step_no: e.target.value ? Number(e.target.value) : null })} />
            <input className="input wide" list="ex-names" aria-label="내용" value={l.content} placeholder={l.line_type === "동작" ? "동작 (자동완성)" : "세팅·자세 안내"} onChange={(e) => set(l.key, { content: e.target.value })} />
            <input className="input wide" aria-label="비고" value={l.note} placeholder="비고·링크" onChange={(e) => set(l.key, { note: e.target.value })} />
            <div className="row wide" style={{ gap: 4, flexWrap: "nowrap" }}>
              <button type="button" className="btn small" aria-label="위로" onClick={() => move(l.key, -1)}>↑</button>
              <button type="button" className="btn small" aria-label="아래로" onClick={() => move(l.key, 1)}>↓</button>
              <button type="button" className="btn small" aria-label="삭제" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>✕</button>
            </div>
          </div>
        ))}
        <button type="button" className="btn ghost small" style={{ marginTop: 8 }} onClick={addLine}>+ 줄 추가</button>
      </section>

      <div className="row" style={{ position: inline ? "static" : "sticky", bottom: 0, background: inline ? "transparent" : "var(--bg)", padding: inline ? "4px 0 0" : "12px 0", gap: 10, borderTop: inline ? 0 : "1px solid var(--line)" }}>
        <button type="button" className="btn primary" disabled={busy} onClick={() => save()}>{block.id ? "저장" : "동작 세트 만들기"}</button>
        {block.id && <button type="button" className="btn" disabled={busy} onClick={() => save(true)}>복제해서 새 동작 세트</button>}
        {block.id && <button type="button" className="btn" disabled={busy} onClick={remove} onBlur={() => setArmDelete(false)}>{armDelete ? "한 번 더 누르면 삭제" : "동작 세트 삭제"}</button>}
        <span className="muted">{msg}</span>
      </div>
    </div>
  );
}
