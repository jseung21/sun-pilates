"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { parsePayload, saveLectures, type SmLecture } from "@/lib/studiomate";

type Row = { date: string; time: string; kind: string; title: string; members: string[] };
export type PreviewResult = { ok: true; message: string; start: string; end: string; staff: string; lectures: Row[] } | { ok: false; message: string };
export type ImportResult = { ok: true; message: string; start: string } | { ok: false; message: string };

const rows = (ls: SmLecture[]): Row[] => [...ls]
  .sort((a, b) => (a.lecture_date + a.start_time).localeCompare(b.lecture_date + b.start_time))
  .map((l) => ({ date: l.lecture_date, time: l.start_time, kind: l.kind, title: l.title ?? "", members: l.members.map((m) => m.name) }));

async function ctx() {
  const sb = await createClient();
  const { data: auth } = await sb.auth.getClaims();
  const uid = auth?.claims?.sub ?? null;
  const { data: s } = uid ? await sb.from("app_settings").select("sm_staff_name").maybeSingle() : { data: null };
  return { sb, uid, staff: s?.sm_staff_name || "문미선" };
}

/** Check what the bookmarklet sent and list the instructor's lessons — nothing is saved yet. */
export async function previewStudiomate(raw: unknown): Promise<PreviewResult> {
  const { uid, staff } = await ctx();
  if (!uid) return { ok: false, message: "Sun Pilates에 로그인한 뒤 다시 눌러 주세요." };
  try {
    const { start, end, lectures } = parsePayload(raw, staff);
    return { ok: true, start, end, staff, message: `${start} ~ ${end}: ${staff} 수업 ${lectures.length}개`, lectures: rows(lectures) };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

/** "스케줄 반영": save the received lessons into the schedule. */
export async function importStudiomate(raw: unknown): Promise<ImportResult> {
  const { sb, uid, staff } = await ctx();
  if (!uid) return { ok: false, message: "Sun Pilates에 로그인한 뒤 다시 눌러 주세요." };
  try {
    const { start, end, lectures } = parsePayload(raw, staff);
    const r = await saveLectures(sb, lectures, start, end);
    const message = `${start} ~ ${end}: ${staff} 수업 ${r.count}개${r.groups ? `, 그룹 참석 회원 ${r.applied}개 수업에 반영` : ""}`;
    await sb.from("app_settings").upsert(
      { owner_id: uid, sm_staff_name: staff, sm_last_sync_at: new Date().toISOString(), sm_last_sync_msg: message, updated_at: new Date().toISOString() },
      { onConflict: "owner_id" },
    );
    revalidatePath("/");
    return { ok: true, message, start };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await sb.from("app_settings").update({ sm_last_sync_msg: `실패: ${message}` }).eq("owner_id", uid);
    return { ok: false, message };
  }
}
