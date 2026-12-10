import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { HBars, MonthlyBars, WeekdayBars } from "@/components/Charts";
import { fetchAll, fmtDate, todayKST, weekdayOf } from "@/lib/util";

export const dynamic = "force-dynamic";

const PERIODS: Record<string, { months: number; label: string }> = {
  "3": { months: 3, label: "최근 3개월" },
  "6": { months: 6, label: "최근 6개월" },
  "12": { months: 12, label: "최근 12개월" },
};

function monthsBack(today: string, n: number) {
  const [y, m] = today.split("-").map(Number);
  const out: string[] = [];
  for (let k = n - 1; k >= 0; k--) {
    const d = new Date(Date.UTC(y, m - 1 - k, 1));
    out.push(d.toISOString().slice(0, 7));
  }
  return out;
}

export default async function Stats({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const { p = "3" } = await searchParams;
  const period = PERIODS[p] ?? PERIODS["3"];
  const supabase = await createClient();
  const today = todayKST();
  const months12 = monthsBack(today, 12);
  const since12 = `${months12[0]}-01`;
  const periodMonths = monthsBack(today, period.months);
  const since = `${periodMonths[0]}-01`;

  const [sessions, { data: members }] = await Promise.all([
    fetchAll<{ id: number; kind: string; member_id: number | null; session_date: string | null }>((a, b) =>
      supabase.from("sessions").select("id, kind, member_id, session_date").in("kind", ["personal", "group"])
        .gte("session_date", since12).lte("session_date", today).range(a, b)),
    supabase.from("members").select("id, name, is_active"),
  ]);
  const inPeriod = sessions.filter((s) => s.session_date && s.session_date >= since);
  const ids = inPeriod.map((s) => s.id);
  type L = { session_id: number; body_part: string | null; line_type: string; content: string | null };
  const lines: L[] = [];
  for (let k = 0; k < ids.length; k += 250) {
    const chunk = ids.slice(k, k + 250);
    lines.push(...(await fetchAll<L>((a, b) =>
      supabase.from("session_lines").select("session_id, body_part, line_type, content").in("session_id", chunk).range(a, b))));
  }

  // KPIs
  const thisMonth = today.slice(0, 7);
  const lastMonth = months12[10];
  const count = (kind: string, month: string) => {
    const rows = sessions.filter((s) => s.kind === kind && s.session_date?.startsWith(month));
    return kind === "group" ? new Set(rows.map((s) => s.session_date)).size : rows.length; // group: days with class
  };
  const pThis = count("personal", thisMonth), pLast = count("personal", lastMonth);
  const gThis = count("group", thisMonth), gLast = count("group", lastMonth);
  const activeMembers = new Set(inPeriod.filter((s) => s.kind === "personal" && s.member_id).map((s) => s.member_id));
  const weeks = Math.max(1, (Date.parse(today) - Date.parse(since)) / (7 * 864e5));
  const perWeek = inPeriod.filter((s) => s.kind === "personal").length / weeks;

  // monthly
  const monthly = months12.map((m) => ({ month: m, personal: count("personal", m), group: count("group", m) }));

  // per member
  const nameOf = new Map((members ?? []).map((m) => [m.id, m.name]));
  const perMember = new Map<number, { n: number; last: string }>();
  for (const s of inPeriod) {
    if (s.kind !== "personal" || !s.member_id || !s.session_date) continue;
    const cur = perMember.get(s.member_id) ?? { n: 0, last: "" };
    cur.n += 1;
    if (s.session_date > cur.last) cur.last = s.session_date;
    perMember.set(s.member_id, cur);
  }
  const memberRows = [...perMember.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 12)
    .map(([id, v]) => ({ label: nameOf.get(id) ?? "?", value: v.n, sub: `최근 수업 ${fmtDate(v.last)}`, href: `/members/${id}` }));

  // body parts: number of lessons that touched each part (stretch/cooldown excluded)
  const partSessions = new Map<string, Set<number>>();
  for (const l of lines) {
    for (const raw of (l.body_part ?? "").split("/")) {
      const t = raw.trim();
      if (!t || /스트레칭|스트래칭|쿨다운|매트/.test(t)) continue;
      if (!partSessions.has(t)) partSessions.set(t, new Set());
      partSessions.get(t)!.add(l.session_id);
    }
  }
  const partRows = [...partSessions.entries()].map(([k, v]) => ({ label: k, value: v.size })).sort((a, b) => b.value - a.value).slice(0, 10);

  // weekday of personal lessons
  const order = ["월", "화", "수", "목", "금", "토", "일"];
  const wd = new Map(order.map((d) => [d, 0]));
  for (const s of inPeriod) if (s.kind === "personal" && s.session_date) wd.set(weekdayOf(s.session_date), (wd.get(weekdayOf(s.session_date)) ?? 0) + 1);
  const weekdayRows = order.map((d) => ({ label: d, value: wd.get(d) ?? 0 })).filter((d) => d.value > 0 || ["월", "화", "수", "목", "금"].includes(d.label));

  // top exercises
  const ex = new Map<string, { n: number; name: string }>();
  for (const l of lines) {
    if (l.line_type !== "동작" || !l.content) continue;
    const name = l.content.replace(/\s+/g, " ").trim();
    if (name.length < 2 || name.length > 40) continue;
    const k = name.replace(/\s+/g, "");
    const cur = ex.get(k) ?? { n: 0, name };
    cur.n += 1;
    ex.set(k, cur);
  }
  const topEx = [...ex.values()].sort((a, b) => b.n - a.n).slice(0, 10);

  const delta = (_a: number, b: number, u: string) => `지난달 ${b}${u} · 이번 달은 진행 중`;

  return (
    <>
      <header className="row">
        <div style={{ flex: "1 1 260px" }}>
          <h1>통계</h1>
          <div className="muted">{today} 기준 · 오늘 이후로 잡아 둔 수업은 빼고 셉니다</div>
        </div>
        <div className="row" style={{ gap: 6 }} role="group" aria-label="기간">
          {Object.entries(PERIODS).map(([k, v]) => (
            <Link key={k} href={`/stats?p=${k}`} className={k === p || (!PERIODS[p] && k === "3") ? "chip accent" : "chip"} style={{ padding: "6px 12px" }}>{v.label}</Link>
          ))}
        </div>
      </header>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
        <section className="card"><div className="muted">이번 달 개인수업</div><div style={{ fontSize: 30, fontWeight: 700 }}>{pThis}<span style={{ fontSize: 15 }}>회</span></div><div className="muted">{delta(pThis, pLast, "회")}</div></section>
        <section className="card"><div className="muted">이번 달 그룹수업</div><div style={{ fontSize: 30, fontWeight: 700 }}>{gThis}<span style={{ fontSize: 15 }}>일</span></div><div className="muted">{delta(gThis, gLast, "일")}</div></section>
        <section className="card"><div className="muted">{period.label} 수업한 회원</div><div style={{ fontSize: 30, fontWeight: 700 }}>{activeMembers.size}<span style={{ fontSize: 15 }}>명</span></div><div className="muted">개인수업 기준</div></section>
        <section className="card"><div className="muted">주당 개인수업 ({period.label})</div><div style={{ fontSize: 30, fontWeight: 700 }}>{perWeek.toFixed(1)}<span style={{ fontSize: 15 }}>회</span></div><div className="muted">{period.label} 평균</div></section>
      </div>

      <section className="card">
        <h2>월별 수업 수 <span className="muted">최근 12개월 · 그룹수업은 수업한 날 수</span></h2>
        <MonthlyBars data={monthly} />
      </section>

      <div className="cols">
        <section className="card col-1">
          <h2 style={{ margin: 0 }}>회원별 개인수업 <span className="muted">{period.label}</span></h2>
          <HBars data={memberRows} unit="회" hrefOf />
        </section>
        <section className="card col-1">
          <h2 style={{ margin: 0 }}>운동부위 <span className="muted">{period.label} · 다룬 수업 수 (개인+그룹)</span></h2>
          <HBars data={partRows} unit="회" />
        </section>
      </div>

      <div className="cols">
        <section className="card col-1">
          <h2>요일별 개인수업 <span className="muted">{period.label}</span></h2>
          <WeekdayBars data={weekdayRows} />
        </section>
        <section className="card col-1">
          <h2>자주 쓴 동작 <span className="muted">{period.label} · 같은 표기끼리</span></h2>
          <table className="tbl">
            <thead><tr><th>#</th><th>동작</th><th>횟수</th></tr></thead>
            <tbody>
              {topEx.map((e, i) => <tr key={e.name}><td className="muted">{i + 1}</td><td>{e.name}</td><td>{e.n}</td></tr>)}
              {topEx.length === 0 && <tr><td colSpan={3} className="muted">이 기간 데이터가 없습니다.</td></tr>}
            </tbody>
          </table>
        </section>
      </div>
    </>
  );
}
