import SubmitButton from "@/components/SubmitButton";
import Link from "next/link";
import GroupDays, { type GroupDay, type Slot } from "@/components/GroupDays";
import { createClient } from "@/lib/supabase/server";
import { createGroupSession } from "@/lib/actions";
import { fmtDate, todayKST, weekdayOf } from "@/lib/util";

export const dynamic = "force-dynamic";

export default async function Group({ searchParams }: { searchParams: Promise<{ ym?: string; review?: string }> }) {
  const { ym, review } = await searchParams;
  const supabase = await createClient();
  const month = ym ?? todayKST().slice(0, 7);
  const [y, m] = month.split("-").map(Number);
  const start = `${month}-01`;
  const end = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  const prev = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
  const next = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);

  let q = supabase.from("sessions").select("id, session_date, date_raw, class_time, equipment, purpose, needs_review, status").eq("kind", "group");
  q = review ? q.like("needs_review", "요일 불일치%").order("session_date") : q.gte("session_date", start).lt("session_date", end).order("session_date");
  const { data: days } = await q;
  const ids = (days ?? []).map((d) => d.id);
  const [{ data: att }, { data: lines }, { data: sched }] = await Promise.all([
    ids.length ? supabase.from("attendance").select("id, session_id, class_time, attendee, tag").in("session_id", ids).order("id").limit(5000) : Promise.resolve({ data: [] }),
    ids.length ? supabase.from("session_lines").select("session_id").eq("line_type", "동작").in("session_id", ids).limit(10000) : Promise.resolve({ data: [] }),
    supabase.from("weekly_schedule").select("weekday, start_time, kind, label"),
  ]);
  // group time slots from the weekly timetable, used for days without attendance records
  const groupTimes = new Map<string, string[]>();
  for (const w of sched ?? []) {
    if (w.kind !== "그룹" && w.label !== "그룹") continue;
    groupTimes.set(w.weekday, [...(groupTimes.get(w.weekday) ?? []), w.start_time].sort());
  }
  const people = new Map<number, number>(), moves = new Map<number, number>();
  // session -> time slot -> attendees / tags
  const slots = new Map<number, Map<string, { names: string[]; tags: string[] }>>();
  for (const a of att ?? []) {
    if (a.attendee) people.set(a.session_id, (people.get(a.session_id) ?? 0) + 1);
    const t = a.class_time?.trim() || "시간 미정";
    if (!slots.has(a.session_id)) slots.set(a.session_id, new Map());
    const day = slots.get(a.session_id)!;
    if (!day.has(t)) day.set(t, { names: [], tags: [] });
    const slot = day.get(t)!;
    if (a.attendee) slot.names.push(a.tag ? `${a.attendee}(${a.tag})` : a.attendee);
    else if (a.tag) slot.tags.push(a.tag);
  }
  const slotList = (id: number) => [...(slots.get(id) ?? new Map<string, { names: string[]; tags: string[] }>()).entries()].sort(([a], [b]) => (a === "시간 미정" ? 1 : b === "시간 미정" ? -1 : a.localeCompare(b)));
  for (const l of lines ?? []) moves.set(l.session_id, (moves.get(l.session_id) ?? 0) + 1);

  // One block per whole-day class; classes made for a single time slot (class_time) slot into that date's block.
  type Row = NonNullable<typeof days>[number];
  const slotOf = (sessionId: number, time: string, own: boolean): Slot => {
    const rec = slots.get(sessionId);
    const forTime = rec?.get(time) ?? (own && rec ? [...rec.values()][0] : undefined);
    return forTime
      ? { time, names: forTime.names, tags: forTime.tags, planned: false, sessionId, own }
      : { time, names: [], tags: [], planned: true, sessionId, own };
  };
  const wholeDay = (days ?? []).filter((d) => !d.class_time)
    .sort((a, b) => String(a.session_date ?? "").localeCompare(String(b.session_date ?? "")) || a.id - b.id);
  const perSlot = (days ?? []).filter((d) => d.class_time);
  const blocks: { date: string | null; head: Row; members: Row[]; slots: Slot[] }[] = [];
  for (const d of wholeDay) {
    const recorded = slotList(d.id);
    const planned = recorded.length === 0 && d.session_date ? groupTimes.get(weekdayOf(d.session_date)) ?? [] : [];
    blocks.push({
      date: d.session_date, head: d, members: [d],
      slots: recorded.length
        ? recorded.map(([time, v]) => ({ time, names: v.names, tags: v.tags, planned: false, sessionId: d.id, own: false }))
        : planned.map((time) => ({ time, names: [], tags: [], planned: true, sessionId: d.id, own: false })),
    });
  }
  for (const d of perSlot) {
    let b = blocks.find((x) => x.date === d.session_date);
    if (!b) { b = { date: d.session_date, head: d, members: [], slots: [] }; blocks.push(b); }
    b.members.push(d);
    const t = d.class_time as string;
    const slot = slotOf(d.id, t, true);
    const i = b.slots.findIndex((x) => x.time === t);
    if (i >= 0) b.slots[i] = slot; else b.slots.push(slot);
    b.slots.sort((a, c) => a.time.localeCompare(c.time));
  }
  blocks.sort((a, b) => String(a.date ?? "").localeCompare(String(b.date ?? "")) || a.head.id - b.head.id);
  const dayBlocks: GroupDay[] = blocks.map((b) => ({
    key: `${b.date}-${b.head.id}`, id: b.head.id, date: b.date, equipment: b.head.equipment, purpose: b.head.purpose,
    review: b.members.map((m) => m.needs_review).find(Boolean) ?? null,
    moves: b.head.class_time ? moves.get(b.head.id) ?? 0 : moves.get(b.head.id) ?? 0,
    people: b.members.reduce((n, m) => n + (people.get(m.id) ?? 0), 0),
    slots: b.slots,
  }));

  return (
    <>
      <header className="row">
        <h1 style={{ flex: "1 1 200px" }}>그룹수업</h1>
        {!review && (
          <div className="row" style={{ gap: 8 }}>
            <Link className="btn small" href={`/group?ym=${prev}`} aria-label="이전 달">‹</Link>
            <strong>{y}년 {m}월</strong>
            <Link className="btn small" href={`/group?ym=${next}`} aria-label="다음 달">›</Link>
          </div>
        )}
        <form action={createGroupSession}><SubmitButton className="btn primary" pendingText="만드는 중…">+ 신규 그룹수업 생성</SubmitButton></form>
      </header>
      {review && <div className="warn">가져오기 때 확인이 필요하다고 표시된 수업입니다 (적힌 요일과 실제 요일이 다름 등). <Link href="/group">월별 보기로</Link></div>}
      <section className="card">
        <GroupDays days={dayBlocks} />
      </section>
    </>
  );
}
