"use client";
import { createClient } from "@/lib/supabase/client";
import { cleanPart } from "@/lib/util";

/** 등록 동작: 운동부위별 동작 목록 한 줄 (기구는 동작 세트의 정보라 없음). */
export type Move = { id: number; body_part: string; content: string; note: string | null };
type LineLike = { line_type?: string; content?: string | null; note?: string | null };

/** 띄어쓰기만 다른 동작은 같은 동작으로 봄. */
export const moveKey = (s?: string | null) => (s ?? "").replace(/\s+/g, "");
/** "네발기기> 캣카우" -> "네발기기 › 캣카우" */
export const prettyMove = (s?: string | null) => (s ?? "").trim().split(/\s*>\s*/).join(" › ");

/** 신규 동작 하나를 등록. 이미 있으면 null. */
export async function addMove(part: string, content: string, note: string): Promise<Move | null> {
  const { data, error } = await createClient()
    .from("moves").insert({ body_part: cleanPart(part), content: content.trim(), note: note.trim() || null })
    .select("id, body_part, content, note").single();
  if (error?.code === "23505") return null;
  if (error) throw new Error(error.message);
  return data;
}

/** 동작 세트를 저장할 때 그 동작들을 목록에도 등록 (이미 있는 것은 그대로). 새로 등록된 것만 돌려줌. */
export async function registerMoves(part: string, lines: LineLike[], known: Move[] = []): Promise<Move[]> {
  const body_part = cleanPart(part);
  const seen = new Set(known.filter((m) => m.body_part === body_part).map((m) => moveKey(m.content)));
  const rows: { body_part: string; content: string; note: string | null }[] = [];
  for (const l of lines) {
    const k = moveKey(l.content);
    if (!k || seen.has(k) || (l.line_type ?? "동작") !== "동작") continue;
    seen.add(k);
    rows.push({ body_part, content: (l.content ?? "").trim(), note: (l.note ?? "").trim() || null });
  }
  if (!rows.length) return [];
  const { data, error } = await createClient()
    .from("moves").upsert(rows, { onConflict: "owner_id,body_part,content", ignoreDuplicates: true })
    .select("id, body_part, content, note");
  if (error) throw new Error(error.message);
  return data ?? [];
}
