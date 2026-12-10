"use client";
import { createClient } from "@/lib/supabase/client";
import type { BlockLineLike } from "@/lib/util";

export type BlockMeta = { id: number; name: string; body_part: string | null; kind: string; equipment?: string | null };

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
