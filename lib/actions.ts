"use server";
import { createClient } from "@/lib/supabase/server";
import { todayKST, weekdayOf } from "@/lib/util";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

const LINE_COLS = "line_no, block_order, body_part, setup, line_type, step_no, content, note, source_block_id, set_equipment, set_note";

async function copyLines(supabase: Awaited<ReturnType<typeof createClient>>, fromId: number | null, toId: number) {
  if (!fromId) return;
  const { data } = await supabase.from("session_lines").select(LINE_COLS).eq("session_id", fromId).order("line_no").limit(1000);
  if (data?.length) {
    const { error } = await supabase.from("session_lines").insert(data.map((l) => ({ ...l, session_id: toId })));
    if (error) throw error;
  }
}

/** New personal session: next 회차, today's date, copy of the latest session's lines. */
export async function startPersonalSession(memberId: number, date?: string, time?: string) {
  const supabase = await createClient();
  const { data: last } = await supabase
    .from("sessions")
    .select("id, session_no, cycle_no, equipment, purpose")
    .eq("kind", "personal").eq("member_id", memberId).not("session_no", "is", null)
    .order("session_date", { ascending: false, nullsFirst: false }).order("id", { ascending: false })
    .limit(1).maybeSingle();
  const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : todayKST();
  // one personal lesson per member per day: open the existing one instead of making a duplicate
  const { data: existing } = await supabase.from("sessions").select("id")
    .eq("kind", "personal").eq("member_id", memberId).eq("session_date", day).order("id").limit(1).maybeSingle();
  if (existing) redirect(`/sessions/${existing.id}?edit=1&existing=1`);
  const { data: slot } = time ? { data: { start_time: time } } : await supabase.from("weekly_schedule").select("start_time")
    .eq("member_id", memberId).eq("weekday", weekdayOf(day)).order("start_time").limit(1).maybeSingle();
  const { data: created, error } = await supabase
    .from("sessions")
    .insert({
      kind: "personal", member_id: memberId, session_date: day, class_time: slot?.start_time ?? null, status: "planned",
      session_no: (last?.session_no ?? 0) + 1, cycle_no: last?.cycle_no ?? 1,
      equipment: last?.equipment ?? null, purpose: last?.purpose ?? null,
    })
    .select("id").single();
  if (error) throw error;
  await copyLines(supabase, last?.id ?? null, created.id);
  revalidatePath("/");
  redirect(`/sessions/${created.id}?edit=1`);
}

/** New group class day: today's date, copy of the latest group sequence. */
export async function startGroupSession() {
  const supabase = await createClient();
  const { data: last } = await supabase
    .from("sessions").select("id, equipment, purpose").eq("kind", "group").not("session_date", "is", null)
    .order("session_date", { ascending: false }).limit(1).maybeSingle();
  const today = todayKST();
  const [, m, d] = today.split("-").map(Number);
  const { data: created, error } = await supabase
    .from("sessions")
    .insert({ kind: "group", session_date: today, date_raw: `${m}/${d}`, status: "planned", equipment: last?.equipment ?? null, purpose: last?.purpose ?? null })
    .select("id").single();
  if (error) throw error;
  await copyLines(supabase, last?.id ?? null, created.id);
  revalidatePath("/group");
  redirect(`/sessions/${created.id}?edit=1`);
}

export async function saveMember(form: FormData) {
  const supabase = await createClient();
  const id = Number(form.get("id"));
  const fields = {
    name: String(form.get("name") ?? "").trim(),
    kind: String(form.get("kind") ?? "개인"),
    schedule: String(form.get("schedule") ?? "") || null,
    cautions: String(form.get("cautions") ?? "") || null,
    traits: String(form.get("traits") ?? "") || null,
    direction: String(form.get("direction") ?? "") || null,
    notes: String(form.get("notes") ?? "") || null,
    is_active: form.get("is_active") === "on",
  };
  if (!fields.name) return;
  if (id) {
    const { error } = await supabase.from("members").update(fields).eq("id", id);
    if (error) throw error;
    revalidatePath(`/members/${id}`);
    redirect(`/members/${id}`);
  }
  const { data, error } = await supabase.from("members").insert(fields).select("id").single();
  if (error) throw error;
  revalidatePath("/members");
  redirect(`/members/${data.id}`);
}

export async function deleteSession(form: FormData) {
  const supabase = await createClient();
  const id = Number(form.get("id"));
  const back = String(form.get("back") ?? "/");
  const slot = String(form.get("slot") ?? "");
  const { data: s } = await supabase.from("sessions").select("kind, member_id, session_date, class_time, moved_from").eq("id", id).maybeSingle();
  const { error } = await supabase.from("sessions").delete().eq("id", id);
  if (error) throw new Error(error.message);
  // take the lesson's planned slot off the schedule too (and the slot it was dragged away from)
  if (s?.session_date && (s.kind === "personal" || s.kind === "group")) {
    const group = s.kind === "group";
    const time = group ? s.class_time ?? (/^\d{2}:\d{2}$/.test(slot) ? slot : null) : null;
    const rows = [{ slot_date: s.session_date, slot_time: time, kind: s.kind, member_id: group ? null : s.member_id }];
    const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/.exec(s.moved_from ?? "");
    if (m) rows.push({ slot_date: m[1], slot_time: group ? m[2] : null, kind: s.kind, member_id: group ? null : s.member_id });
    await supabase.from("schedule_hidden").insert(rows);
  }
  revalidatePath("/");
  revalidatePath(back);
  redirect(back);
}

/** New group class for one time slot (today's date, planned), copied from a chosen past class; opens it for editing.
 *  time = null makes a whole-day class (all time slots share it). */
export async function copyGroupSession(fromId: number, time: string | null) {
  const supabase = await createClient();
  const { data: src, error: e1 } = await supabase.from("sessions").select("id, kind, equipment, purpose").eq("id", fromId).single();
  if (e1 || !src) throw e1 ?? new Error("복사할 수업을 찾지 못했습니다.");
  const today = todayKST();
  const [, m, d] = today.split("-").map(Number);
  const dup = await sameSlotGroup(supabase, today, time);
  if (dup) {
    const { count } = await supabase.from("session_lines").select("id", { count: "exact", head: true }).eq("session_id", dup.id);
    if (count) redirect(`/sessions/${dup.id}?edit=1&existing=1`);
    await supabase.from("sessions").update({ equipment: src.equipment, purpose: src.purpose }).eq("id", dup.id);
    await copyLines(supabase, src.id, dup.id);
    redirect(`/sessions/${dup.id}?edit=1&from=${src.id}`);
  }
  const { data: created, error } = await supabase
    .from("sessions")
    .insert({ kind: "group", session_date: today, date_raw: `${m}/${d}`, class_time: time, status: "planned", equipment: src.equipment, purpose: src.purpose })
    .select("id").single();
  if (error) throw error;
  await copyLines(supabase, src.id, created.id);
  revalidatePath("/group");
  revalidatePath("/");
  redirect(`/sessions/${created.id}?edit=1&from=${src.id}`);
}

/** Blank new group class (today's date, all time slots until a time is picked); opens it for editing. */
export async function createGroupSession() {
  const supabase = await createClient();
  const today = todayKST();
  const [, m, d] = today.split("-").map(Number);
  const { data: created, error } = await supabase
    .from("sessions")
    .insert({ kind: "group", session_date: today, date_raw: `${m}/${d}`, status: "planned" })
    .select("id").single();
  if (error) throw error;
  revalidatePath("/group");
  revalidatePath("/");
  redirect(`/sessions/${created.id}?edit=1&new=1`);
}

/** Blank group class for a given date and time (from the weekly schedule screen); opens it for editing. */
export async function createGroupSessionAt(date: string, time: string | null) {
  const supabase = await createClient();
  const [, m, d] = date.split("-").map(Number);
  const dup = await sameSlotGroup(supabase, date, time);
  if (dup) redirect(`/sessions/${dup.id}?edit=1&existing=1`);
  const { data: created, error } = await supabase
    .from("sessions")
    .insert({ kind: "group", session_date: date, date_raw: `${m}/${d}`, class_time: time, status: "planned" })
    .select("id").single();
  if (error) throw error;
  // participants already fetched from StudioMate for this date and time
  if (time) {
    const { data: ext } = await supabase.from("external_lectures").select("members").eq("kind", "group").eq("lecture_date", date).eq("start_time", time).limit(1).maybeSingle();
    const members = (ext?.members ?? []) as { name: string; status: string }[];
    const tag: Record<string, string> = { absence: "결석", booking_waiting: "대기" };
    const rows = [...new Map(members.filter((x) => x.name).map((x) => [x.name, x])).values()]
      .map((x) => ({ session_id: created.id, class_time: time, attendee: x.name, tag: tag[x.status] ?? null }));
    if (rows.length) await supabase.from("attendance").insert(rows);
  }
  revalidatePath("/");
  revalidatePath("/group");
  redirect(`/sessions/${created.id}?edit=1&new=1`);
}

/** Group lesson already on that date and time (or the day's shared lesson when no time is given). */
async function sameSlotGroup(supabase: Awaited<ReturnType<typeof createClient>>, date: string, time: string | null) {
  let q = supabase.from("sessions").select("id").eq("kind", "group").eq("session_date", date);
  q = time ? q.eq("class_time", time) : q.is("class_time", null);
  const { data } = await q.order("id").limit(1).maybeSingle();
  return data;
}

/** Remove a planned slot (no lesson in it) from the schedule. */
export async function hideScheduleSlot(date: string, time: string | null, kind: string, memberId: number | null) {
  const supabase = await createClient();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || (kind !== "personal" && kind !== "group")) throw new Error("잘못된 일정입니다.");
  const { error } = await supabase.from("schedule_hidden").insert({
    slot_date: date, kind, slot_time: kind === "group" && time && /^\d{2}:\d{2}$/.test(time) ? time : null, member_id: kind === "personal" ? memberId : null,
  });
  if (error) throw new Error(error.message);
  revalidatePath("/");
}
