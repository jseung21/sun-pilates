import "server-only";
import { createClient } from "@/lib/supabase/server";
import { fmtDate, sameSet, todayKST, weekdayOf } from "@/lib/util";

type SB = Awaited<ReturnType<typeof createClient>>;
type LineRow = { block_order: string | null; body_part: string | null; set_equipment: string | null; set_note: string | null; line_type: string; step_no: number | null; content: string | null; note: string | null };

/** Render lesson lines block by block, the way the instructor writes them. */
function renderLines(lines: LineRow[]): string {
  const out: string[] = [];
  let cur: LineRow | null = null;
  let n = 0; // same numbers as on screen: 1, 2, 3… from the top
  for (const l of lines) {
    if (!cur || !sameSet(cur, l)) {
      cur = l;
      out.push(`[동작 세트 ${++n}] ${l.body_part ?? (l.block_order === "*" ? "스트레칭/쿨다운" : "")}`.trim());
    }
    const text = (l.content ?? "").trim();
    if (!text && !l.note) continue;
    const head = l.line_type === "동작" ? `  ${l.step_no ?? "-"}) ` : "  · ";
    out.push(head + text + (l.note ? `  (비고: ${l.note})` : ""));
  }
  return out.join("\n");
}

const BUDGET = Number(process.env.LLM_CONTEXT_CHARS || 6000);

function clip(s: string, max = BUDGET) {
  return s.length > max ? s.slice(0, max) + "\n…(이하 생략)" : s;
}

async function memberSummary(sb: SB, memberId: number, recent = 6) {
  const { data: m } = await sb.from("members").select("name, kind, schedule, traits, direction, cautions, notes").eq("id", memberId).maybeSingle();
  if (!m) return { label: "회원", profile: "", history: "" };
  const { data: ss } = await sb.from("sessions").select("id, session_no, session_date, equipment, purpose")
    .eq("member_id", memberId).eq("kind", "personal").order("session_date", { ascending: false, nullsFirst: false }).order("id", { ascending: false }).limit(recent);
  const ids = (ss ?? []).map((s) => s.id);
  const { data: ls } = ids.length
    ? await sb.from("session_lines").select("session_id, block_order, body_part, set_equipment, set_note, line_type, step_no, content, note").in("session_id", ids).order("line_no")
    : { data: [] as (LineRow & { session_id: number })[] };
  const history = (ss ?? []).map((s) =>
    `■ ${s.session_no ?? "-"}회차 ${fmtDate(s.session_date)} · 기구: ${s.equipment ?? "-"} · 목적: ${s.purpose ?? "-"}\n` +
    renderLines((ls ?? []).filter((l) => l.session_id === s.id))).join("\n\n");
  return {
    label: m.name,
    profile:
      `회원: ${m.name} (${m.kind}) · 스케줄: ${m.schedule ?? "-"}\n` +
      `금기·주의: ${m.cautions ?? "(없음)"}\n` +
      `회원 특징:\n${m.traits ?? "-"}\n운동 방향:\n${m.direction ?? "-"}\n` +
      (m.notes ? `참고:\n${m.notes}\n` : ""),
    history: `최근 수업 ${ss?.length ?? 0}회 (최신순):\n${history}`,
  };
}

async function blockNames(sb: SB, parts: string[] = [], maxChars = 1500) {
  const { data } = await sb.from("blocks").select("name, body_part").order("name").limit(500);
  const rows = data ?? [];
  const hit = rows.filter((b) => parts.some((p) => p && (b.body_part ?? "").includes(p)));
  const rest = rows.filter((b) => !hit.includes(b));
  let out = "";
  for (const b of [...hit, ...rest]) {
    if (out.length + b.name.length + 3 > maxChars) break;
    out += (out ? " / " : "") + b.name;
  }
  return out;
}

/** Build a text description of what is on the screen at `path`, read with the user's own session (RLS applies). */
export async function buildContext(path: string): Promise<{ label: string; text: string }> {
  const sb = await createClient();
  const seg = path.split("?")[0].split("/").filter(Boolean);

  if (seg[0] === "sessions" && seg[1]) {
    const { data: s } = await sb.from("sessions").select("*").eq("id", Number(seg[1])).maybeSingle();
    if (!s) return { label: "수업 기록", text: "" };
    const { data: lines } = await sb.from("session_lines").select("block_order, body_part, set_equipment, set_note, line_type, step_no, content, note").eq("session_id", s.id).order("line_no");
    let text = `화면: 수업 기록 편집 (${s.kind === "group" ? "그룹수업" : s.kind === "template" ? `템플릿 ${s.title ?? ""}` : "개인수업"})\n` +
      `날짜: ${fmtDate(s.session_date)} · 회차: ${s.session_no ?? "-"}${s.session_no ? ` (다음 회차: ${s.session_no + 1}회차)` : ""} · 기구: ${s.equipment ?? "-"} · 목적: ${s.purpose ?? "-"} · 메모: ${s.memo ?? "-"}\n` +
      `저장된 시퀀스:\n${renderLines(lines ?? [])}\n`;
    let label = s.kind === "group" ? `그룹수업 ${fmtDate(s.session_date)}` : `${s.session_no ?? ""}회차`;
    let history = "";
    if (s.member_id) {
      const ms = await memberSummary(sb, s.member_id, 3);
      label = `${ms.label} ${s.session_no ?? ""}회차`;
      text += `\n--- 이 회원 정보 ---\n${ms.profile}`;
      history = ms.history;
    }
    if (s.kind === "group") {
      const { data: att } = await sb.from("attendance").select("class_time, attendee").eq("session_id", s.id);
      text += `\n출석: ${(att ?? []).map((a) => `${a.class_time} ${a.attendee ?? ""}`).join(", ") || "기록 없음"}\n`;
    }
    const parts = [...new Set((lines ?? []).map((l) => (l.body_part ?? "").split("/")[0].trim()).filter(Boolean))];
    text += `\n동작 세트 라이브러리(일부, " / "로 구분): ${await blockNames(sb, parts, 1200)}\n`;
    if (history) text += `\n--- ${history}`;
    return { label, text: clip(text) };
  }

  if (seg[0] === "members" && seg[1] && seg[1] !== "new") {
    const ms = await memberSummary(sb, Number(seg[1]), 6);
    return { label: ms.label, text: clip(`화면: 회원 카드\n${ms.profile}\n${ms.history}`) };
  }

  if (seg[0] === "members") {
    const { data } = await sb.from("members").select("name, kind, schedule, cautions").eq("is_active", true).order("name");
    return { label: "회원 목록", text: `화면: 회원 목록 (현재 회원)\n` + (data ?? []).map((m) => `- ${m.name} (${m.kind}) 스케줄: ${m.schedule ?? "-"}${m.cautions ? ` · 금기: ${m.cautions}` : ""}`).join("\n") };
  }

  if (seg[0] === "blocks" && seg[1] && seg[1] !== "new") {
    const { data: b } = await sb.from("blocks").select("*").eq("id", Number(seg[1])).maybeSingle();
    const { data: bl } = await sb.from("block_lines").select("line_type, step_no, content, note").eq("block_id", Number(seg[1])).order("line_no");
    if (!b) return { label: "동작 세트", text: "" };
    return {
      label: b.name,
      text: `화면: 동작 세트 편집\n동작 세트: ${b.name} · 종류: ${b.kind === "stretch" ? "스트레칭" : "메인"} · 부위: ${b.body_part ?? "-"} · 기구: ${b.equipment ?? "-"} · 메모: ${b.note ?? "-"}\n` +
        (bl ?? []).map((l) => `${l.line_type === "동작" ? `${l.step_no ?? "-"})` : "·"} ${l.content ?? ""}${l.note ? ` (비고: ${l.note})` : ""}`).join("\n"),
    };
  }

  if (seg[0] === "blocks") {
    return { label: "동작 세트 라이브러리", text: clip(`화면: 동작 세트 라이브러리\n동작 세트 이름 목록: ${await blockNames(sb, [], BUDGET - 100)}`) };
  }

  if (seg[0] === "group") {
    const today = todayKST();
    const { data } = await sb.from("sessions").select("id, session_date, equipment, purpose").eq("kind", "group").lte("session_date", today).order("session_date", { ascending: false }).limit(5);
    const ids = (data ?? []).map((d) => d.id);
    const { data: ls } = ids.length ? await sb.from("session_lines").select("session_id, block_order, body_part, set_equipment, set_note, line_type, step_no, content, note").in("session_id", ids).order("line_no") : { data: [] as (LineRow & { session_id: number })[] };
    return {
      label: "그룹수업",
      text: clip(`화면: 그룹수업 목록\n최근 그룹수업 ${ids.length}회 (최신순):\n` +
        (data ?? []).map((d) => `■ ${fmtDate(d.session_date)} · 기구: ${d.equipment ?? "-"}\n${renderLines((ls ?? []).filter((l) => l.session_id === d.id))}`).join("\n\n")),
    };
  }

  if (seg[0] === "stats") {
    const today = todayKST();
    const [y, m] = today.split("-").map(Number);
    const since = new Date(Date.UTC(y, m - 7, 1)).toISOString().slice(0, 10);
    const { data } = await sb.from("sessions").select("kind, member_id, session_date").in("kind", ["personal", "group"]).gte("session_date", since).lte("session_date", today).limit(3000);
    const { data: ms } = await sb.from("members").select("id, name");
    const name = new Map((ms ?? []).map((x) => [x.id, x.name]));
    const byMonth = new Map<string, { p: number; g: number }>();
    const byMember = new Map<string, Map<string, number>>();
    const groupDays = new Set<string>();
    for (const s of data ?? []) {
      const mon = (s.session_date ?? "").slice(0, 7);
      const cur = byMonth.get(mon) ?? { p: 0, g: 0 };
      if (s.kind === "personal") cur.p += 1;
      else if (!groupDays.has(s.session_date ?? "")) { groupDays.add(s.session_date ?? ""); cur.g += 1; }
      byMonth.set(mon, cur);
      if (s.kind === "personal" && s.member_id) {
        const n = name.get(s.member_id) ?? "?";
        if (!byMember.has(n)) byMember.set(n, new Map());
        byMember.get(n)!.set(mon, (byMember.get(n)!.get(mon) ?? 0) + 1);
      }
    }
    const months = [...byMonth.keys()].sort();
    return {
      label: "통계",
      text: clip(`화면: 통계 대시보드 (${today} 기준, 오늘 이후 예정 수업 제외)\n월별 수업 수: ` +
        months.map((k) => `${k} 개인 ${byMonth.get(k)!.p}회·그룹 ${byMonth.get(k)!.g}일`).join(", ") +
        `\n회원별 월별 개인수업:\n` +
        [...byMember.entries()].map(([n, mm]) => `- ${n}: ` + months.map((k) => `${k.slice(5)}월 ${mm.get(k) ?? 0}`).join(", ")).join("\n")),
    };
  }

  if (seg[0] === "library") {
    const { data } = await sb.from("exercise_usage").select("exercise, personal_count, group_count").order("personal_count", { ascending: false }).limit(80);
    return { label: "동작 라이브러리", text: clip(`화면: 동작 라이브러리 (사용 횟수 상위)\n` + (data ?? []).map((r) => `- ${r.exercise} (개인 ${r.personal_count}, 그룹 ${r.group_count})`).join("\n")) };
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
