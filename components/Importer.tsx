"use client";
import { useState } from "react";
import * as XLSX from "xlsx";
import { createClient } from "@/lib/supabase/client";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

const t = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s ? s : null;
};
const i = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : null;
};
const d = (v: unknown): string | null => {
  if (typeof v === "number") {
    const p = XLSX.SSF.parse_date_code(v);
    if (!p) return null;
    return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
  }
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  return null;
};

function sheet(wb: XLSX.WorkBook, name: string): Row[] {
  const ws = wb.Sheets[name];
  if (!ws) throw new Error(`"${name}" 시트가 없습니다. 정리한 엑셀 파일이 맞는지 확인하세요.`);
  return XLSX.utils.sheet_to_json<Row>(ws, { defval: null, raw: true });
}

async function readFile(f: File) {
  return XLSX.read(await f.arrayBuffer(), { type: "array" });
}

export default function Importer() {
  const [personal, setPersonal] = useState<File | null>(null);
  const [group, setGroup] = useState<File | null>(null);
  const [reset, setReset] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const say = (s: string) => setLog((l) => [...l, s]);

  async function run() {
    if (!personal || !group) return;
    setBusy(true); setLog([]);
    try {
      const supabase = createClient();
      const ins = async (table: string, rows: Row[], size = 1000, select?: string) => {
        const out: Row[] = [];
        for (let k = 0; k < rows.length; k += size) {
          const q = supabase.from(table).insert(rows.slice(k, k + size));
          const { data, error } = select ? await q.select(select) : await q;
          if (error) throw new Error(`${table}: ${error.message}`);
          if (data) out.push(...(data as Row[]));
          if (rows.length > size) say(`  ${table} ${Math.min(k + size, rows.length)}/${rows.length}`);
        }
        return out;
      };

      const { count } = await supabase.from("sessions").select("id", { count: "exact", head: true });
      if ((count ?? 0) > 0 && !reset) throw new Error(`이미 수업 ${count}건이 있습니다. 다시 넣으려면 "기존 데이터 지우고 다시 넣기"를 체크하세요.`);
      if (reset) {
        say("기존 데이터 지우는 중…");
        for (const tb of ["attendance", "session_lines", "sessions", "weekly_schedule", "reference_sequences", "notes", "members"]) {
          const { error } = await supabase.from(tb).delete().gte("id", 0);
          if (error) throw new Error(`${tb} 삭제: ${error.message}`);
        }
      }

      say("엑셀 읽는 중…");
      const pw = await readFile(personal);
      const gw = await readFile(group);
      const pSess = sheet(pw, "수업기록");

      // members — mark as active if they had a lesson in the last 120 days
      const lastDate = new Map<string, string>();
      for (const r of pSess) {
        const dt = d(r["날짜(추정)"]), nm = t(r["회원명"]);
        if (dt && nm && (!lastDate.has(nm) || dt > lastDate.get(nm)!)) lastDate.set(nm, dt);
      }
      const cutoff = new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10);
      const members = sheet(pw, "회원목록").map((r) => ({
        name: t(r["회원명"]), kind: t(r["구분"]) ?? "개인", schedule: t(r["스케줄"]), traits: t(r["회원특징"]),
        direction: t(r["운동방향성"]), notes: t(r["참고"]), memo: t(r["비고"]), source_sheet: t(r["원본시트"]),
        import_key: t(r["원본시트"]), is_active: (lastDate.get(t(r["회원명"]) ?? "") ?? "") >= cutoff,
      }));
      const mRows = await ins("members", members, 500, "id, name");
      const memberId = new Map(mRows.map((m) => [m.name as string, m.id as number]));
      say(`회원 ${mRows.length}명`);

      // sessions: personal, group, beginner templates
      const sessions: Row[] = pSess.map((r) => ({
        kind: "personal", member_id: memberId.get(t(r["회원명"]) ?? "") ?? null, cycle_no: i(r["등록차수"]), session_no: i(r["회차"]),
        session_date: d(r["날짜(추정)"]), date_raw: t(r["원본 회차표기"]), equipment: t(r["기구"]), purpose: t(r["목적"]), memo: t(r["회차 메모"]),
        needs_review: t(r["블록유형"]) === "회차 미지정 블록" ? "회차 미지정 블록" : null, source_ref: t(r["원본위치"]), import_key: `P:${t(r["수업ID"])}`,
      }));
      for (const r of sheet(gw, "수업일정")) {
        sessions.push({
          kind: "group", session_date: d(r["날짜"]), date_raw: t(r["원본 날짜표기"]), equipment: t(r["기구"]), purpose: t(r["목적"]),
          memo: t(r["메모"]), needs_review: t(r["확인"]), source_ref: `${t(r["원본시트"])}!${t(r["원본위치"])}`, import_key: `G:${t(r["수업ID"])}`,
        });
      }
      const prog = sheet(gw, "비기너프로그램");
      const seenT = new Set<string>();
      for (const r of prog) {
        if (r["회차"] == null) continue;
        const key = `T:${t(r["프로그램"])}:${i(r["회차"])}`;
        if (seenT.has(key)) continue;
        seenT.add(key);
        sessions.push({ kind: "template", title: t(r["프로그램"]), session_no: i(r["회차"]), equipment: t(r["기구"]), purpose: t(r["목적"]), import_key: key });
      }
      say(`수업 ${sessions.length}건 넣는 중…`);
      const sRows = await ins("sessions", sessions, 500, "id, import_key");
      const sid = new Map(sRows.map((s) => [s.import_key as string, s.id as number]));

      // lines
      const counter = new Map<number, number>();
      const lines: Row[] = [];
      const addLine = (key: string, r: Row) => {
        const s = sid.get(key);
        if (!s) return;
        const n = (counter.get(s) ?? 0) + 1;
        counter.set(s, n);
        const order = r["순서"];
        lines.push({
          session_id: s, line_no: n, block_order: t(order), body_part: t(r["운동부위"]), setup: t(r["세팅"]),
          line_type: t(r["구분"]) ?? "메모", step_no: i(r["동작번호"]), content: t(r["내용"]), note: t(r["비고"]), source_ref: t(r["원본셀"]),
        });
      };
      for (const r of sheet(pw, "운동상세")) addLine(`P:${t(r["수업ID"])}`, r);
      for (const r of sheet(gw, "시퀀스상세")) addLine(`G:${t(r["수업ID"])}`, r);
      for (const r of prog) if (r["회차"] != null) addLine(`T:${t(r["프로그램"])}:${i(r["회차"])}`, r);
      say(`동작 줄 ${lines.length}개 넣는 중…`);
      await ins("session_lines", lines);

      const att = sheet(gw, "출석").map((r) => ({
        session_id: sid.get(`G:${t(r["수업ID"])}`), class_time: t(r["시간"]), attendee: t(r["이름"]), tag: t(r["표시"]),
        note: t(r["비고"]), raw_names: t(r["원본 명단"]), source_ref: t(r["원본셀"]),
      })).filter((r) => r.session_id);
      await ins("attendance", att);
      say(`출석 ${att.length}건`);

      const refs = sheet(gw, "참고시퀀스").map((r) => ({
        source_sheet: t(r["출처시트"]), record_no: i(r["기록"]), record_label: t(r["기록번호"]), date_or_source: t(r["날짜/출처"]),
        equipment: t(r["기구"]), body_part: t(r["운동부위"]), move_no: t(r["동작NO"]), warmup: t(r["시작 스트레칭"]), main_move: t(r["본동작"]),
        posture_point: t(r["자세 포인트"]), cue_point: t(r["큐잉 포인트"]), spring: t(r["스프링"]), cooldown: t(r["마무리 스트레칭"]),
        note: t(r["비고"]), source_row: i(r["원본행"]),
      }));
      await ins("reference_sequences", refs);
      say(`참고 시퀀스 ${refs.length}줄`);

      const wk = sheet(pw, "주간시간표").filter((r) => t(r["요일"])).map((r) => ({
        weekday: t(r["요일"]), start_time: t(r["시간"]), label: t(r["수업"]), kind: t(r["구분"]) ?? "개인",
        member_id: memberId.get(t(r["수업"]) ?? "") ?? null,
      }));
      await ins("weekly_schedule", wk);

      const notes = [
        ...sheet(pw, "지도노트").map((r) => ({ category: "지도노트", title: t(r["번호"]), body: t(r["내용"]), source_ref: `0. 개인스케줄 ${r["원본 행"]}행` })),
        ...sheet(gw, "참고자료").map((r) => ({ category: "참고자료", title: t(r["항목"]), body: t(r["내용"]), source_ref: `비고 ${r["원본 행"]}행` })),
        ...prog.filter((r) => r["회차"] == null).map((r) => ({ category: "비기너 메모", title: null, body: t(r["내용"]), source_ref: t(r["원본셀"]) })),
      ];
      await ins("notes", notes);
      say(`시간표 ${wk.length}칸 · 노트 ${notes.length}개`);
      say("완료되었습니다.");
    } catch (e) {
      say(`오류: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 640 }}>
      <label className="field">개인수업 정리 파일 (필라테스_개인수업_정리.xlsx)
        <input className="input" type="file" accept=".xlsx" onChange={(e) => setPersonal(e.target.files?.[0] ?? null)} />
      </label>
      <label className="field">그룹수업 정리 파일 (필라테스_그룹수업_정리.xlsx)
        <input className="input" type="file" accept=".xlsx" onChange={(e) => setGroup(e.target.files?.[0] ?? null)} />
      </label>
      <label className="row" style={{ gap: 8, fontSize: 14 }}>
        <input type="checkbox" checked={reset} onChange={(e) => setReset(e.target.checked)} /> 기존 데이터 지우고 다시 넣기 (웹에서 새로 쓴 기록도 지워집니다)
      </label>
      <div><button className="btn primary" disabled={!personal || !group || busy} onClick={run}>{busy ? "넣는 중…" : "가져오기"}</button></div>
      {log.length > 0 && <pre style={{ margin: 0, background: "#f7f6f2", padding: 12, borderRadius: 8, fontSize: 13, whiteSpace: "pre-wrap" }}>{log.join("\n")}</pre>}
    </section>
  );
}
