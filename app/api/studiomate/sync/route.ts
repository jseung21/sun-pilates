import { createClient } from "@/lib/supabase/server";
import { decrypt } from "@/lib/secret";
import { smLogin, smWeek, attendanceRows } from "@/lib/studiomate";

export const runtime = "nodejs";
export const maxDuration = 30;

/** Pull one week (Mon–Sun) of the configured instructor's lectures from StudioMate. Runs only when the user presses 가져오기. */
export async function POST(req: Request) {
  const sb = await createClient();
  const { data: auth } = await sb.auth.getClaims();
  if (!auth?.claims) return Response.json({ ok: false, message: "로그인이 필요합니다." }, { status: 401 });

  const { start } = (await req.json().catch(() => ({}))) as { start?: string };
  if (!start || !/^\d{4}-\d{2}-\d{2}$/.test(start)) return Response.json({ ok: false, message: "주 시작일이 올바르지 않습니다." }, { status: 400 });
  const endD = new Date(`${start}T00:00:00Z`); endD.setUTCDate(endD.getUTCDate() + 6);
  const end = endD.toISOString().slice(0, 10);

  const { data: s } = await sb.from("app_settings").select("*").maybeSingle();
  const missing = [!s?.sm_mobile && "휴대폰 번호", !s?.sm_password_enc && "비밀번호", !s?.sm_studio_id && "스튜디오 번호", !s?.sm_staff_name && "강사 이름"].filter(Boolean);
  if (!s || missing.length) {
    return Response.json({ ok: false, message: `설정 화면에서 스튜디오메이트 ${missing.join("·") || "로그인 정보"}를 먼저 저장하세요.` }, { status: 400 });
  }

  let message = "";
  try {
    const token = await smLogin(s.sm_mobile, decrypt(s.sm_password_enc), s.sm_studio_id);
    const lectures = await smWeek(token, start, end, s.sm_staff_name);
    const del = await sb.from("external_lectures").delete().eq("source", "studiomate").gte("lecture_date", start).lte("lecture_date", end);
    if (del.error) throw new Error(del.error.message);
    if (lectures.length) {
      const ins = await sb.from("external_lectures").insert(lectures.map((l) => ({ ...l, source: "studiomate" })));
      if (ins.error) throw new Error(ins.error.message);
    }
    // apply group participants to the app's group classes of the same date and time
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
    message = `${start} ~ ${end}: ${s.sm_staff_name} 수업 ${lectures.length}개${groups.length ? `, 그룹 참석 회원 ${applied}개 수업에 반영` : ""}`;
    await sb.from("app_settings").update({ sm_last_sync_at: new Date().toISOString(), sm_last_sync_msg: message }).eq("owner_id", s.owner_id);
    return Response.json({ ok: true, count: lectures.length, message });
  } catch (e) {
    message = e instanceof Error ? e.message : String(e);
    await sb.from("app_settings").update({ sm_last_sync_msg: `실패: ${message}` }).eq("owner_id", s.owner_id);
    return Response.json({ ok: false, message }, { status: 502 });
  }
}
