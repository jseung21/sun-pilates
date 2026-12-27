export const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** Today's date in Korea as YYYY-MM-DD. */
export function todayKST(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
}

/** Korean weekday letter for a YYYY-MM-DD date. */
export function weekdayOf(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/** "2026-12-08" -> "12/8 (화)" */
export function fmtDate(iso?: string | null): string {
  if (!iso) return "날짜 미상";
  const [, m, d] = iso.split("-").map(Number);
  return `${m}/${d} (${weekdayOf(iso)})`;
}

/**
 * Words/phrases the member must avoid, taken from the free-text cautions field.
 * On each line, the text before "금지" or "주의" (but not "위주의"/"주의의") is split on
 * commas and slashes, e.g. "스완, 척추신전 금지" -> ["스완", "척추신전"],
 * "허벅지 강화 운동 ( 달리기, 점프, 런지 금지 )" -> ["달리기", "점프", "런지"].
 */
export function forbiddenWords(cautions?: string | null): string[] {
  if (!cautions) return [];
  const out = new Set<string>();
  for (const line of cautions.split(/\n/)) {
    const m = line.match(/^(.*?)(금지|(?<!위)주의(?!의))/);
    if (!m) continue;
    let seg = m[1];
    if (seg.lastIndexOf("(") > seg.lastIndexOf(")")) seg = seg.slice(seg.lastIndexOf("(") + 1);
    for (const w of seg.split(/[,/·、]+/)) {
      const t = w.replace(/[()]/g, "").trim().replace(/(은|는|을|를)$/, "");
      if (t.replace(/\s+/g, "").length >= 2) out.add(t);
    }
  }
  return [...out];
}

export function hitForbidden(text: string, words: string[]): string | null {
  const t = text.replace(/\s+/g, "");
  for (const w of words) if (t.includes(w.replace(/\s+/g, ""))) return w;
  return null;
}

/** Fetch every row of a query in pages of 1000 (PostgREST's default cap). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function fetchAll<T = any>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export type BlockLineLike = { line_type: string; step_no: number | null; setup?: string | null; content?: string | null; note?: string | null };

/** Content fingerprint of a block's lines, used to tell whether a block placed in a lesson was edited. */
export function blockSignature(lines: BlockLineLike[]): string {
  return JSON.stringify(
    lines
      .filter((l) => (l.content ?? "").trim() || (l.note ?? "").trim() || (l.setup ?? "").trim())
      .map((l) => [l.line_type, l.step_no ?? null, (l.setup ?? "").trim(), (l.content ?? "").trim(), (l.note ?? "").trim()]),
  );
}

export const cleanPart = (s?: string | null) => (s ?? "").replace(/\s+/g, " ").trim();
/** 동작 세트 이름 = "운동부위 | 기구 | 메모" (빈 칸은 빼고). 기구 값에 "/"가 많아 구분자는 세로줄. */
export const blockName = (part?: string | null, equipment?: string | null, note?: string | null) =>
  [part, equipment, note].map(cleanPart).filter(Boolean).join(" | ");
/** 종류는 운동부위로 정함: 스트레칭·쿨다운이면 stretch. */
export const blockKind = (part?: string | null) => (/스트레칭|쿨다운/.test(part ?? "") ? "stretch" : "main");
/** 수업 안 동작 세트의 이름 = "운동부위 | 기구 | 메모". 세트 기구가 비어 있으면 수업 기구를 씀. */
export function lessonSetName(part: string | null | undefined, order: string, equipment?: string | null, note?: string | null) {
  return blockName(cleanPart(part) || (order === "*" ? "스트레칭" : ""), equipment, note) || "동작 세트";
}

type SetKey = { block_order?: string | null; body_part?: string | null; set_equipment?: string | null; set_note?: string | null; source_block_id?: number | null };
/** Does line b continue the 동작 세트 of line a? (same 순서, and no different 운동부위·기구·메모 or source set) — so two "*" sets in a row stay apart. */
export function sameSet(a: SetKey, b: SetKey) {
  const t = (s?: string | null) => (s ?? "").trim();
  if (t(a.block_order) !== t(b.block_order)) return false;
  const differ = (x?: string | null, y?: string | null) => !!t(x) && !!t(y) && t(x) !== t(y);
  if (differ(a.body_part, b.body_part) || differ(a.set_equipment, b.set_equipment) || differ(a.set_note, b.set_note)) return false;
  if (a.source_block_id != null && b.source_block_id != null && a.source_block_id !== b.source_block_id) return false;
  return true;
}

/** 동작 번호: 세트 안 "동작" 줄에 순서대로 1, 2, 3… (세팅·메모 줄은 번호 없음). */
export function seqNumbers<T extends { line_type: string }>(items: T[]): (number | null)[] {
  let n = 0;
  return items.map((l) => (l.line_type === "동작" ? ++n : null));
}

/** 동작 세트 순서: 스트레칭·쿨다운 세트는 "*", 나머지는 위에서부터 1, 2, 3… (운동부위가 비어 있으면 원래 "*"였는지로 판단). */
export function autoOrders(sets: { part?: string | null; order?: string | null }[]): string[] {
  let n = 0;
  return sets.map((s) => {
    const p = (s.part ?? "").trim();
    const stretch = p ? /스트레칭|쿨다운/.test(p) : (s.order ?? "").trim() === "*";
    return stretch ? "*" : String(++n);
  });
}
