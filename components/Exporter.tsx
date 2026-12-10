"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { todayKST, weekdayOf } from "@/lib/util";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

const SHEETS = [
  { name: "회원", desc: "이름, 구분, 스케줄, 금기·주의, 회원특징, 운동방향, 참고" },
  { name: "개인수업", desc: "회원·회차·날짜·상태·기구·목적·메모" },
  { name: "그룹수업", desc: "날짜·상태·기구·목적·메모·출석 인원" },
  { name: "수업동작", desc: "모든 수업의 동작 줄 (개인·그룹·템플릿)" },
  { name: "출석", desc: "그룹수업 출석 명단" },
  { name: "동작세트", desc: "동작 세트 목록" },
  { name: "동작세트상세", desc: "동작 세트별 동작 줄" },
  { name: "주간시간표", desc: "요일·시간별 수업" },
  { name: "참고시퀀스", desc: "참고 시퀀스 기록" },
  { name: "지도노트", desc: "지도노트·참고자료" },
];

const MAX_CELL = 32000; // Excel limit is 32,767 characters per cell
const clip = (v: unknown) => (typeof v === "string" && v.length > MAX_CELL ? v.slice(0, MAX_CELL) + " …(잘림)" : v ?? "");
const day = (v: string | null | undefined) => (v ? String(v).slice(0, 10) : "");
const STATUS: Record<string, string> = { planned: "예정", done: "완료", cancelled: "취소" };

export default function Exporter() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  async function all(table: string, cols: string, order = "id"): Promise<Row[]> {
    const sb = createClient();
    const { count, error } = await sb.from(table).select("id", { count: "exact", head: true });
    if (error) throw new Error(`${table}: ${error.message}`);
    const pages = Math.ceil((count ?? 0) / 1000);
    const out: Row[][] = new Array(pages);
    for (let start = 0; start < pages; start += 6) {
      await Promise.all(Array.from({ length: Math.min(6, pages - start) }, async (_, k) => {
        const p = start + k;
        const { data, error: e } = await sb.from(table).select(cols).order(order).range(p * 1000, p * 1000 + 999);
        if (e) throw new Error(`${table}: ${e.message}`);
        out[p] = (data ?? []) as unknown as Row[];
      }));
    }
    return out.flat();
  }

  async function run() {
    setBusy(true); setErr(""); setMsg("데이터를 읽는 중…");
    try {
      const XLSX = await import("xlsx");
      const step = (s: string) => setMsg(s);
      step("회원·수업 읽는 중…");
      const [members, sessions] = await Promise.all([
        all("members", "id, name, kind, is_active, schedule, cautions, traits, direction, notes, memo, updated_at"),
        all("sessions", "id, kind, member_id, title, cycle_no, session_no, session_date, class_time, date_raw, equipment, purpose, memo, status, needs_review"),
      ]);
      step("수업 동작 읽는 중… (수만 줄이라 잠시 걸립니다)");
      const lines = await all("session_lines", "id, session_id, line_no, block_order, body_part, setup, line_type, step_no, content, note, source_block_id");
      step("출석·동작 세트·기타 읽는 중…");
      const [attendance, blocks, blockLines, schedule, refs, notes] = await Promise.all([
        all("attendance", "id, session_id, class_time, attendee, tag, note, raw_names"),
        all("blocks", "id, name, kind, body_part, equipment, note, source, history_count, updated_at"),
        all("block_lines", "id, block_id, line_no, line_type, step_no, setup, content, note"),
        all("weekly_schedule", "id, weekday, start_time, label, kind"),
        all("reference_sequences", "id, source_sheet, record_no, record_label, date_or_source, equipment, body_part, move_no, warmup, main_move, posture_point, cue_point, spring, cooldown, note"),
        all("notes", "id, category, title, body, created_at"),
      ]);

      step("엑셀 파일 만드는 중…");
      const memberName = new Map(members.map((m) => [m.id, m.name]));
      const sessionById = new Map(sessions.map((s) => [s.id, s]));
      const blockName = new Map(blocks.map((b) => [b.id, b.name]));
      const attendCount = new Map<number, number>();
      for (const a of attendance) if (a.attendee) attendCount.set(a.session_id, (attendCount.get(a.session_id) ?? 0) + 1);
      const byDate = (a: Row, b: Row) => String(a.session_date ?? "").localeCompare(String(b.session_date ?? "")) || a.id - b.id;
      const kindKo = (k: string) => (k === "personal" ? "개인" : k === "group" ? "그룹" : "템플릿");

      const data: Record<string, Row[]> = {
        회원: [...members].sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.name.localeCompare(b.name, "ko")).map((m) => ({
          회원ID: m.id, 이름: m.name, 구분: m.kind, 현재회원: m.is_active ? "예" : "아니오", 스케줄: m.schedule, "금기·주의": m.cautions,
          회원특징: m.traits, 운동방향: m.direction, 참고: m.notes, 비고: m.memo, 수정일: day(m.updated_at),
        })),
        개인수업: sessions.filter((s) => s.kind === "personal").sort((a, b) => (memberName.get(a.member_id) ?? "").localeCompare(memberName.get(b.member_id) ?? "", "ko") || (a.session_no ?? 0) - (b.session_no ?? 0) || byDate(a, b)).map((s) => ({
          수업ID: s.id, 회원ID: s.member_id, 회원: memberName.get(s.member_id) ?? "", 등록차수: s.cycle_no, 회차: s.session_no, 날짜: day(s.session_date),
          요일: s.session_date ? weekdayOf(s.session_date) : "", 상태: STATUS[s.status] ?? s.status, 기구: s.equipment, 목적: s.purpose, 메모: s.memo,
          확인필요: s.needs_review, 원본표기: s.date_raw,
        })),
        그룹수업: sessions.filter((s) => s.kind !== "personal").sort((a, b) => a.kind.localeCompare(b.kind) || byDate(a, b)).map((s) => ({
          수업ID: s.id, 구분: kindKo(s.kind), 제목: s.title, 날짜: day(s.session_date), 요일: s.session_date ? weekdayOf(s.session_date) : "", 시간: s.class_time ?? "전체",
          상태: STATUS[s.status] ?? s.status, 기구: s.equipment, 목적: s.purpose, 메모: s.memo, 출석인원: attendCount.get(s.id) ?? 0,
          확인필요: s.needs_review, 원본표기: s.date_raw,
        })),
        수업동작: [...lines].sort((a, b) => {
          const sa = sessionById.get(a.session_id), sb2 = sessionById.get(b.session_id);
          return (sa ? byDate(sa, sb2 ?? sa) : 0) || a.session_id - b.session_id || a.line_no - b.line_no;
        }).map((l) => {
          const s = sessionById.get(l.session_id) ?? {};
          return {
            수업ID: l.session_id, 구분: s.kind ? kindKo(s.kind) : "", 날짜: day(s.session_date), "회원·제목": s.kind === "personal" ? memberName.get(s.member_id) ?? "" : s.title ?? "",
            회차: s.session_no, 줄번호: l.line_no, 순서: l.block_order, 운동부위: l.body_part, 줄종류: l.line_type, 동작번호: l.step_no,
            세팅: l.setup, 내용: l.content, 비고: l.note, 동작세트: l.source_block_id ? blockName.get(l.source_block_id) ?? "" : "",
          };
        }),
        출석: [...attendance].sort((a, b) => byDate(sessionById.get(a.session_id) ?? {}, sessionById.get(b.session_id) ?? {}) || a.id - b.id).map((a) => ({
          수업ID: a.session_id, 날짜: day(sessionById.get(a.session_id)?.session_date), 시간: a.class_time, 이름: a.attendee, 표시: a.tag, 비고: a.note, 원본명단: a.raw_names,
        })),
        동작세트: [...blocks].sort((a, b) => a.name.localeCompare(b.name, "ko")).map((b) => ({
          동작세트ID: b.id, 이름: b.name, 종류: b.kind === "stretch" ? "스트레칭·쿨다운" : "메인", 운동부위: b.body_part, 기구: b.equipment, 메모: b.note,
          출처: b.source, 기록횟수: b.history_count, 수정일: day(b.updated_at),
        })),
        동작세트상세: [...blockLines].sort((a, b) => (blockName.get(a.block_id) ?? "").localeCompare(blockName.get(b.block_id) ?? "", "ko") || a.line_no - b.line_no).map((l) => ({
          동작세트ID: l.block_id, 동작세트: blockName.get(l.block_id) ?? "", 줄번호: l.line_no, 줄종류: l.line_type, 동작번호: l.step_no, 세팅: l.setup, 내용: l.content, 비고: l.note,
        })),
        주간시간표: [...schedule].sort((a, b) => "월화수목금토일".indexOf(a.weekday) - "월화수목금토일".indexOf(b.weekday) || a.start_time.localeCompare(b.start_time)).map((w) => ({
          요일: w.weekday, 시작: w.start_time, 이름: w.label, 구분: w.kind,
        })),
        참고시퀀스: refs.map((r) => ({
          원본시트: r.source_sheet, 묶음번호: r.record_no, 기록번호: r.record_label, "날짜·출처": r.date_or_source, 기구: r.equipment, 운동부위: r.body_part,
          동작번호: r.move_no, 시작스트레칭: r.warmup, 본동작: r.main_move, 자세포인트: r.posture_point, 큐잉포인트: r.cue_point, 스프링: r.spring,
          마무리스트레칭: r.cooldown, 비고: r.note,
        })),
        지도노트: notes.map((n) => ({ 분류: n.category, 제목: n.title, 내용: n.body, 작성일: day(n.created_at) })),
      };

      const wb = XLSX.utils.book_new();
      const today = todayKST();
      const guide = [
        ["Sun Pilates 전체 데이터"], [`내보낸 날: ${today}`], [],
        ["시트", "행 수", "내용"],
        ...SHEETS.map((s) => [s.name, data[s.name].length, s.desc]),
        [],
        ["수업ID로 개인수업·그룹수업 ↔ 수업동작·출석을, 동작세트ID로 동작세트 ↔ 동작세트상세를 이어 볼 수 있습니다."],
        ["이 파일은 보관·열람용입니다. '엑셀 가져오기'는 처음 정리한 엑셀 두 개 형식만 읽습니다."],
      ];
      const gws = XLSX.utils.aoa_to_sheet(guide);
      gws["!cols"] = [{ wch: 14 }, { wch: 9 }, { wch: 60 }];
      XLSX.utils.book_append_sheet(wb, gws, "안내");

      for (const s of SHEETS) {
        const rows = data[s.name].map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, clip(v)])));
        const ws = rows.length ? XLSX.utils.json_to_sheet(rows) : XLSX.utils.aoa_to_sheet([["데이터 없음"]]);
        if (rows.length) {
          const keys = Object.keys(rows[0]);
          ws["!cols"] = keys.map((k) => {
            const longest = Math.max(k.length * 2, ...rows.slice(0, 300).map((r) => String(r[k] ?? "").length));
            return { wch: Math.min(48, Math.max(6, longest + 2)) };
          });
          ws["!autofilter"] = { ref: ws["!ref"] as string };
        }
        XLSX.utils.book_append_sheet(wb, ws, s.name);
      }

      XLSX.writeFile(wb, `SunPilates_전체데이터_${today}.xlsx`, { compression: true });
      const total = SHEETS.reduce((n, s) => n + data[s.name].length, 0);
      setMsg(`다운로드했습니다: 시트 ${SHEETS.length + 1}개, ${total.toLocaleString()}행`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setMsg("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <h2 style={{ margin: 0 }}>들어가는 시트</h2>
      <div className="scroll-x">
        <table className="tbl">
          <thead><tr><th>시트</th><th>내용</th></tr></thead>
          <tbody>
            <tr><td>안내</td><td>내보낸 날짜, 시트별 행 수</td></tr>
            {SHEETS.map((s) => <tr key={s.name}><td>{s.name}</td><td>{s.desc}</td></tr>)}
          </tbody>
        </table>
      </div>
      <div className="row" style={{ gap: 12 }}>
        <button type="button" className="btn primary" disabled={busy} onClick={run} aria-busy={busy}>
          {busy ? <><span className="spinner small" aria-hidden style={{ marginRight: 6, verticalAlign: "-2px" }} />만드는 중…</> : "전체 데이터 엑셀로 받기"}
        </button>
        {msg && <span className="muted" role="status">{msg}</span>}
      </div>
      {err && <div className="warn">내보내기에 실패했습니다: {err}</div>}
      <div className="muted">회원 건강 정보(금기·주의 등)가 들어 있으니 파일 보관과 공유에 주의하세요.</div>
    </section>
  );
}
