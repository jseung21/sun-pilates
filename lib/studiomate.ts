import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** One StudioMate lecture as read from the schedule screen by the "Sun Pilates로 보내기" bookmarklet. */
export type SmLecture = {
  ext_id: string; lecture_date: string; start_time: string; end_time: string | null;
  kind: "personal" | "group"; title: string | null; staff_name: string | null; room: string | null;
  max_trainee: number | null; trainee_count: number | null; members: { name: string; status: string }[];
};

const STATUSES = new Set(["attendance", "absence", "booked", "booking_confirmed", "booking_waiting"]);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 1000 ? Math.round(v) : null);
const squash = (s: string) => s.replace(/\s+/g, "");

/** Validate what the bookmarklet sent; keep only the configured instructor's lectures inside the sent date range. */
export function parsePayload(raw: unknown, staffName: string): { start: string; end: string; lectures: SmLecture[] } {
  const p = (raw ?? {}) as { start?: unknown; end?: unknown; lectures?: unknown };
  const start = str(p.start, 10), end = str(p.end, 10);
  if (!DATE.test(start) || !DATE.test(end) || end < start) throw new Error("날짜 범위를 읽지 못했습니다.");
  const days = (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000;
  if (days > 42) throw new Error("한 번에 6주까지만 가져올 수 있습니다. 주간 또는 일간 화면에서 눌러 주세요.");
  const list = Array.isArray(p.lectures) ? p.lectures.slice(0, 400) : [];
  const want = squash(staffName);
  const seen = new Set<string>();
  const out: SmLecture[] = [];
  for (const r of list as Record<string, unknown>[]) {
    const lecture_date = str(r?.lecture_date, 10), start_time = str(r?.start_time, 5), end_time = str(r?.end_time, 5);
    const staff = str(r?.staff_name, 40);
    if (!DATE.test(lecture_date) || lecture_date < start || lecture_date > end || !TIME.test(start_time)) continue;
    if (squash(staff) !== want) continue;
    const ext_id = str(r?.ext_id, 80);
    if (!ext_id || seen.has(ext_id)) continue;
    seen.add(ext_id);
    const members = (Array.isArray(r?.members) ? r.members.slice(0, 60) : []) as Record<string, unknown>[];
    out.push({
      ext_id, lecture_date, start_time, end_time: TIME.test(end_time) ? end_time : null,
      kind: r?.kind === "personal" ? "personal" : "group",
      title: str(r?.title, 80) || null, staff_name: staff || null, room: str(r?.room, 60) || null,
      max_trainee: num(r?.max_trainee), trainee_count: num(r?.trainee_count),
      members: members
        .map((m) => ({ name: str(m?.name, 40), status: str(m?.status, 30) }))
        .filter((m) => m.name && STATUSES.has(m.status)),
    });
  }
  return { start, end, lectures: out };
}

/** Booking status → attendance tag in the app (출석·예약은 표시 없음). */
const TAG: Record<string, string> = { absence: "결석", booking_waiting: "대기" };

export function attendanceRows(sessionId: number, time: string, members: { name: string; status: string }[]) {
  const seen = new Set<string>();
  return members
    .filter((m) => m.name && !seen.has(m.name) && seen.add(m.name))
    .map((m) => ({ session_id: sessionId, class_time: time, attendee: m.name, tag: TAG[m.status] ?? null }));
}

/** Replace the stored StudioMate lectures of [start, end] and copy group participants into the app's group classes. */
export async function saveLectures(sb: SupabaseClient, lectures: SmLecture[], start: string, end: string) {
  const del = await sb.from("external_lectures").delete().eq("source", "studiomate").gte("lecture_date", start).lte("lecture_date", end);
  if (del.error) throw new Error(del.error.message);
  if (lectures.length) {
    const ins = await sb.from("external_lectures").insert(lectures.map((l) => ({ ...l, source: "studiomate" })));
    if (ins.error) throw new Error(ins.error.message);
  }
  // StudioMate wins: slots taken off the schedule in the app (deleted lesson / 지우기) come back for the fetched dates
  const unhide = await sb.from("schedule_hidden").delete().gte("slot_date", start).lte("slot_date", end);
  if (unhide.error) throw new Error(unhide.error.message);
  let applied = 0;
  const groups = lectures.filter((l) => l.kind === "group");
  if (groups.length) {
    const { data: appGroups } = await sb.from("sessions").select("id, session_date, class_time").eq("kind", "group").gte("session_date", start).lte("session_date", end);
    for (const l of groups) {
      const own = (appGroups ?? []).find((g) => g.session_date === l.lecture_date && g.class_time === l.start_time);
      const shared = (appGroups ?? []).find((g) => g.session_date === l.lecture_date && !g.class_time);
      const target = own ?? shared;
      if (!target) continue;
      const d = await sb.from("attendance").delete().eq("session_id", target.id).eq("class_time", l.start_time);
      if (d.error) throw new Error(d.error.message);
      const rows = attendanceRows(target.id, l.start_time, l.members);
      if (rows.length) {
        const a = await sb.from("attendance").insert(rows);
        if (a.error) throw new Error(a.error.message);
      }
      applied += 1;
    }
  }
  return { count: lectures.length, groups: groups.length, applied };
}
