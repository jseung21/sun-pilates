import "server-only";
import { createClient } from "@/lib/supabase/server";
import { fmtDate, todayKST, weekdayOf } from "@/lib/util";

type SB = Awaited<ReturnType<typeof createClient>>;
type LineRow = { block_order: string | null; body_part: string | null; line_type: string; step_no: number | null; content: string | null; note: string | null };

/** Render lesson lines block by block, the way the instructor writes them. */
function renderLines(lines: LineRow[]): string {
  const out: string[] = [];
  let cur: string | null = null;
  for (const l of lines) {
    const order = l.block_order ?? "";
    if (order !== cur) {
      cur = order;
      out.push(`[${order === "*" ? "스트레칭/쿨다운" : `블록 ${order || "-"}`}] ${l.body_part ?? ""}`.trim());
    }
    const text = (l.content ?? "").trim();
    if (!text && !l.note) continue;
    const head = l.line_type === "동작" ? `  ${l.step_no ?? "-"}) ` : "  · ";
    out.push(head + text + (l.note ? `  (비고: ${l.note})` : ""));
  }
  return out.join("\n");
}

function clip(s: string, max = 14000) {
  return s.length > max ? s.slice(0, max) + "\n…(이하 생략)" : s;
}

async function memberSummary(sb: SB, memberId: number, recent = 6) {
  const { data: m } = await sb.from("members").select("name, kind, schedule, traits, direction, cautions, notes").eq("id", memberId).maybeSingle();
  if (!m) return { label: "회원", text: "" };
  const { data: ss } = await sb.from("sessions").select("id, session_no, session_date, equipment, purpose")
    .eq("member_id", memberId).eq("kind", "personal").order("session_date", { ascending: false, nullsFirst: false }).order("id", { ascending: false }).limit(recent);
  const ids = (ss ?? []).map((s) => s.id);
  const { data: ls } = ids.length
    ? await sb.from("session_lines").select("session_id, block_order, body_part, line_type, step_no, content, note").in("session_id", ids).order("line_no")
    : { data: [] as (LineRow & { session_id: number })[] };
  const history = (ss ?? []).map((s) =>
    `■ ${s.session_no ?? "-"}회차 ${fmtDate(s.session_date)} · 기구: ${s.equipment ?? "-"} · 목적: ${s.purpose ?? "-"}\n` +
    renderLines((ls ?? []).filter((l) => l.session_id === s.id))).join("\n\n");
  return {
    label: m.name,
    text:
      `회원: ${m.name} (${m.kind}) · 스케줄: ${m.schedule ?? "-"}\n` +
      `금기·주의: ${m.cautions ?? "(없음)"}\n` +
      `회원 특징:\n${m.traits ?? "-"}\n운동 방향:\n${m.direction ?? "-"}\n` +
      (m.notes ? `참고:\n${m.notes}\n` : "") +
      `\n최근 수업 ${ss?.length ?? 0}회 (최신순):\n${history}`,
  };
}

async function blockNames(sb: SB) {
  const { data } = await sb.from("blocks").select("name").order("name").limit(300);
  return (data ?? []).map((b) => b.name).join(" / ");
}

/** Build a text description of what is on the screen at `path`, read with the user's own session (RLS applies). */
export async function buildContext(path: string): Promise<{ label: string; text: string }> {
  const sb = await createClient();
  const seg = path.split("?")[0].split("/").filter(Boolean);

  if (seg[0] === "sessions" && seg[1]) {
    const { data: s } = await sb.from("sessions").select("*").eq("id", Number(seg[1])).maybeSingle();
    if (!s) return { label: "수업 기록", text: "" };
    const { data: lines } = await sb.from("session_lines").select("block_order, body_part, line_type, step_no, content, note").eq("session_id", s.id).order("line_no");
    let text = `화면: 수업 기록 편집 (${s.kind === "group" ? "그룹수업" : s.kind === "template" ? `템플릿 ${s.title ?? ""}` : "개인수업"})\n` +
      `날짜: ${fmtDate(s.session_date)} · 회차: ${s.session_no ?? "-"} · 기구: ${s.equipment ?? "-"} · 목적: ${s.purpose ?? "-"} · 메모: ${s.memo ?? "-"}\n` +
      `저장된 시퀀스:\n${renderLines(lines ?? [])}\n`;
    let label = s.kind === "group" ? `그룹수업 ${fmtDate(s.session_date)}` : `${s.session_no ?? ""}회차`;
    if (s.member_id) {
      const ms = await memberSummary(sb, s.member_id, 5);
      label = `${ms.label} ${s.session_no ?? ""}회차`;
      text += `\n--- 이 회원 정보 ---\n${ms.text}\n`;
    }
    if (s.kind === "group") {
      const { data: att } = await sb.from("attendance").select("class_time, attendee").eq("session_id", s.id);
      text += `\n출석: ${(att ?? []).map((a) => `${a.class_time} ${a.attendee ?? ""}`).join(", ") || "기록 없음"}\n`;
    }
    text += `\n블록 라이브러리 이름: ${await blockNames(sb)}`;
    return { label, text: clip(text) };
  }

  if (seg[0] === "members" && seg[1] && seg[1] !== "new") {
    const ms = await memberSummary(sb, Number(seg[1]), 10);
    return { label: ms.label, text: clip(`화면: 회원 카드\n${ms.text}`) };
  }

  if (seg[0] === "members") {
    const { data } = await sb.from("members").select("name, kind, schedule, cautions").eq("is_active", true).order("name");
    return { label: "회원 목록", text: `화면: 회원 목록 (현재 회원)\n` + (data ?? []).map((m) => `- ${m.name} (${m.kind}) 스케줄: ${m.schedule ?? "-"}${m.cautions ? ` · 금기: ${m.cautions}` : ""}`).join("\n") };
  }

  if (seg[0] === "blocks" && seg[1] && seg[1] !== "new") {
    const { data: b } = await sb.from("blocks").select("*").eq("id", Number(seg[1])).maybeSingle();
    const { data: bl } = await sb.from("block_lines").select("line_type, step_no, content, note").eq("block_id", Number(seg[1])).order("line_no");
    if (!b) return { label: "블록", text: "" };
    return {
      label: b.name,
      text: `화면: 블록 편집\n블록: ${b.name} · 종류: ${b.kind === "stretch" ? "스트레칭" : "메인"} · 부위: ${b.body_part ?? "-"} · 기구: ${b.equipment ?? "-"} · 메모: ${b.note ?? "-"}\n` +
        (bl ?? []).map((l) => `${l.line_type === "동작" ? `${l.step_no ?? "-"})` : "·"} ${l.content ?? ""}${l.note ? ` (비고: ${l.note})` : ""}`).join("\n"),
    };
  }

  if (seg[0] === "blocks") {
    return { label: "블록 라이브러리", text: clip(`화면: 블록 라이브러리\n블록 이름 목록: ${await blockNames(sb)}`) };
  }

  if (seg[0] === "group") {
    const today = todayKST();
    const { data } = await sb.from("sessions").select("id, session_date, equipment, purpose").eq("kind", "group").lte("session_date", today).order("session_date", { ascending: false }).limit(8);
    const ids = (data ?? []).map((d) => d.id);
    const { data: ls } = ids.length ? await sb.from("session_lines").select("session_id, block_order, body_part, line_type, step_no, content, note").in("session_id", ids).order("line_no") : { data: [] as (LineRow & { session_id: number })[] };
    return {
      label: "그룹수업",
      text: clip(`화면: 그룹수업 목록\n최근 그룹수업 ${ids.length}회 (최신순):\n` +
        (data ?? []).map((d) => `■ ${fmtDate(d.session_date)} · 기구: ${d.equipment ?? "-"}\n${renderLines((ls ?? []).filter((l) => l.session_id === d.id))}`).join("\n\n")),
    };
  }

  if (seg[0] === "library") {
    const { data } = await sb.from("exercise_usage").select("exercise, personal_count, group_count").order("personal_count", { ascending: false }).limit(150);
    return { label: "동작 라이브러리", text: `화면: 동작 라이브러리 (사용 횟수 상위)\n` + (data ?? []).map((r) => `- ${r.exercise} (개인 ${r.personal_count}, 그룹 ${r.group_count})`).join("\n") };
  }

  if (seg.length === 0) {
    const today = todayKST();
    const wd = weekdayOf(today);
    const { data: sched } = await sb.from("weekly_schedule").select("weekday, start_time, label, member_id").order("start_time");
    const todays = (sched ?? []).filter((s) => s.weekday === wd);
    const ids = todays.map((t) => t.member_id).filter(Boolean) as number[];
    const { data: ms } = ids.length ? await sb.from("members").select("id, name, cautions, direction").in("id", ids) : { data: [] as { id: number; name: string; cautions: string | null; direction: string | null }[] };
    return {
      label: "오늘",
      text: `화면: 오늘 (${today}, ${wd}요일)\n오늘 시간표:\n` +
        todays.map((t) => { const m = (ms ?? []).find((x) => x.id === t.member_id); return `- ${t.start_time} ${t.label}${m?.cautions ? ` · 금기: ${m.cautions}` : ""}`; }).join("\n") +
        `\n주간 시간표: ${(sched ?? []).map((s) => `${s.weekday} ${s.start_time} ${s.label}`).join(", ")}`,
    };
  }

  return { label: "앱", text: `화면: ${path}` };
}
