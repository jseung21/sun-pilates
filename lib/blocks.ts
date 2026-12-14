"use client";
import { createClient } from "@/lib/supabase/client";
import { seqNumbers, type BlockLineLike } from "@/lib/util";

export type BlockMeta = { id: number; name: string; body_part: string | null; kind: string; equipment?: string | null; note?: string | null };

export { blockName, blockKind } from "@/lib/util";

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
  const kept = lines.filter((l) => (l.content ?? "").trim() || (l.note ?? "").trim() || (l.setup ?? "").trim());
  const nums = seqNumbers(kept);
  const rows = kept
    .map((l, i) => ({
      block_id: blockId, line_no: i + 1, line_type: l.line_type, step_no: nums[i],
      setup: l.setup || null, content: l.content || null, note: l.note || null,
    }));
  if (rows.length) {
    const ins = await supabase.from("block_lines").insert(rows);
    if (ins.error) throw ins.error;
  }
}

const nameCache = new Map<number, string>();
/** Library names for the given block ids (cached per page). */
export async function fetchBlockNames(ids: (number | null | undefined)[]) {
  const want = [...new Set(ids.filter((x): x is number => x != null))];
  const miss = want.filter((id) => !nameCache.has(id));
  if (miss.length) {
    const { data } = await createClient().from("blocks").select("id, name").in("id", miss);
    for (const b of data ?? []) nameCache.set(b.id, b.name);
  }
  return Object.fromEntries(want.filter((id) => nameCache.has(id)).map((id) => [id, nameCache.get(id)!])) as Record<number, string>;
}
