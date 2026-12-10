import "server-only";

/** Minimal client for the StudioMate staff web API (unofficial: the same calls the staff web app makes). */
const HOST = "https://api.studiomate.kr";
/** Same request headers the staff web app sends (its axios defaults). */
const HEADERS = { Accept: "application/json", "Cache-Control": "no-cache", "web-version": "1.0.23" };

export type SmLecture = {
  ext_id: string; lecture_date: string; start_time: string; end_time: string | null;
  kind: "personal" | "group"; title: string | null; staff_name: string | null; room: string | null;
  max_trainee: number | null; trainee_count: number | null; members: { name: string; status: string }[];
};

async function readJson(r: Response) {
  const t = await r.text();
  try { return JSON.parse(t); } catch { return { message: t.slice(0, 200) }; }
}

export async function smLogin(mobile: string, password: string, studioId: number): Promise<string> {
  const r = await fetch(`${HOST}/staff/login`, {
    method: "POST",
    headers: { ...HEADERS, "Content-Type": "application/json" },
    body: JSON.stringify({ mobile, password, studio_id: studioId }),
    cache: "no-store",
  });
  const j = await readJson(r);
  if (!r.ok) throw new Error(`스튜디오메이트 로그인 실패 (${r.status}): ${j?.message ?? "알 수 없는 오류"}`);
  const token = j?.access_token ?? j?.data?.access_token;
  if (!token) throw new Error("스튜디오메이트 로그인 응답에 접속 정보가 없습니다.");
  return token as string;
}

const SKIP = new Set(["cancel", "canceled", "cancelled"]);

export async function smWeek(token: string, start: string, end: string, staffName: string): Promise<SmLecture[]> {
  const url = `${HOST}/v2/staff/lectures/calendar?start_date=${start}&end_date=${end}&limit=300&page=1&with=${encodeURIComponent("bookings.member;staff")}`;
  const r = await fetch(url, { headers: { ...HEADERS, Authorization: `Bearer ${token}` }, cache: "no-store" });
  const j = await readJson(r);
  if (!r.ok) throw new Error(`스튜디오메이트 일정 조회 실패 (${r.status}): ${j?.message ?? ""}`);
  const rows: Record<string, unknown>[] = Array.isArray(j) ? j : Array.isArray(j?.data) ? j.data : [];
  const want = staffName.replace(/\s+/g, "");
  return rows
    .filter((l) => String((l.staff as { name?: string } | null)?.name ?? "").replace(/\s+/g, "") === want)
    .map((l) => {
      const s = String(l.start_on ?? ""), e = String(l.end_on ?? "");
      const bookings = (Array.isArray(l.bookings) ? l.bookings : []) as { status?: string; member?: { name?: string } }[];
      return {
        ext_id: String(l.id),
        lecture_date: s.slice(0, 10),
        start_time: s.slice(11, 16),
        end_time: e ? e.slice(11, 16) : null,
        kind: l.type === "P" ? "personal" : "group",
        title: (l.title as string) ?? null,
        staff_name: (l.staff as { name?: string } | null)?.name ?? null,
        room: (l.room_name as string) ?? null,
        max_trainee: typeof l.max_trainee === "number" ? l.max_trainee : null,
        trainee_count: typeof l.current_trainee_count === "number" ? l.current_trainee_count : null,
        members: bookings.filter((b) => !SKIP.has(String(b.status)) && b.member?.name).map((b) => ({ name: String(b.member!.name), status: String(b.status ?? "") })),
      } satisfies SmLecture;
    })
    .filter((l) => /^\d{4}-\d{2}-\d{2}$/.test(l.lecture_date) && /^\d{2}:\d{2}$/.test(l.start_time));
}

/** Booking status → attendance tag in the app (출석·예약은 표시 없음). */
const TAG: Record<string, string> = { absence: "결석", booking_waiting: "대기" };

export function attendanceRows(sessionId: number, time: string, members: { name: string; status: string }[]) {
  const seen = new Set<string>();
  return members
    .filter((m) => m.name && !seen.has(m.name) && seen.add(m.name))
    .map((m) => ({ session_id: sessionId, class_time: time, attendee: m.name, tag: TAG[m.status] ?? null }));
}
