"use client";
import { createClient } from "@/lib/supabase/client";
import type { BlockLineLike } from "@/lib/util";

export type BlockMeta = { id: number; name: string; body_part: string | null; kind: string; equipment?: string | null };

const clean = (s?: string | null) => (s ?? "").replace(/\s+/g, " ").trim();
/** 동작 세트 이름 = "운동부위 | 기구 | 메모" (빈 칸은 빼고). 기구 값에 "/"가 많아 구분자는 세로줄. */
export const blockName = (part?: string | null, equipment?: string | null, note?: string | null) =>
  [part, equipment, note].map(clean).filter(Boolean).join(" | ");
/** 종류는 운동부위로 정함: 스트레칭·쿨다운이면 stretch. */
export const blockKind = (part?: string | null) => (/스트레칭|쿨다운/.test(part ?? "") ? "stretch" : "main");

/** Another block already uses this name? */
export async function nameTaken(name: string, exceptId?: number) {
  const { data, error } = await createClient().from("blocks").select("id").eq("name", name).limit(5);
  if (error) throw error;
  return (data ?? []).some((b) => b.id !== exceptId);
}
export const DUP_MSG = (name: string) => `"${name}" 이름의 동작 세트가 이미 있습니다. 메모(또는 운동부위·기구)를 다르게 적어 주세요.`;

export async function fetchBlockLines(blockId: number) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("block_lines").select("line_type, step_no, setup, content, note").eq("block_id", blockId).order("line_no");
  if (error) throw error;
  return data ?? [];
}

/** Insert a block and its lines; returns the new block id. */
export async function createBlock(
  meta: { name: string; body_part?: string | null; kind?: string; equipment?: string | null; note?: string | null; source?: string; origin?: string | null },
  lines: BlockLineLike[],
) {
  const supabase = createClient();
  if (!meta.name.trim()) throw new Error("운동부위를 입력하세요.");
  if (await nameTaken(meta.name)) throw new Error(DUP_MSG(meta.name));
  const { data, error } = await supabase
    .from("blocks")
    .insert({
      name: meta.name, body_part: meta.body_part || null, kind: meta.kind ?? "main", equipment: meta.equipment || null,
      note: meta.note || null, source: meta.source ?? "직접 추가", origin: meta.origin ?? null,
    })
    .select("id").single();
  if (error) throw error;
  await replaceBlockLines(data.id, lines);
  return data.id as number;
}

export async function replaceBlockLines(blockId: number, lines: BlockLineLike[]) {
  const supabase = createClient();
  const del = await supabase.from("block_lines").delete().eq("block_id", blockId);
  if (del.error) throw del.error;
  const rows = lines
    .filter((l) => (l.content ?? "").trim() || (l.note ?? "").trim() || (l.setup ?? "").trim())
    .map((l, i) => ({
      block_id: blockId, line_no: i + 1, line_type: l.line_type, step_no: l.step_no ?? null,
      setup: l.setup || null, content: l.content || null, note: l.note || null,
    }));
  if (rows.length) {
    const ins = await supabase.from("block_lines").insert(rows);
    if (ins.error) throw ins.error;
  }
}
