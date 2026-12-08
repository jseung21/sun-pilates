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
 * Words the member must avoid, taken from the free-text cautions field:
 * every comma/slash separated word that sits before "금지" or "주의" on a line,
 * e.g. "스완, 척추신전 금지" -> ["스완", "척추신전"].
 */
export function forbiddenWords(cautions?: string | null): string[] {
  if (!cautions) return [];
  const out = new Set<string>();
  for (const line of cautions.split(/\n/)) {
    const m = line.match(/^(.*?)(금지|주의)/);
    if (!m) continue;
    for (const w of m[1].split(/[,/·、\s]+/)) {
      const t = w.replace(/[()]/g, "").trim();
      if (t.length >= 2) out.add(t);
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
