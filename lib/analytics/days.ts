/**
 * Day arithmetic for the team's analytics page (/devlog/analytics, devlog #20).
 * Every day on that page is a UTC day, the same day the missions and the Arena
 * count by. Nothing here touches the database or the request, so it is covered
 * by a unit test (lib/analytics/analytics.test.ts).
 */
export const DAY_MS = 86_400_000;

/** The UTC day a moment falls on, as "2026-12-26". */
export function utcDayOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** The UTC day of a date or timestamp as the database hands it back. Null when it cannot be read. */
export function dayOfIso(iso: string | null | undefined): string | null {
  const ms = Date.parse(iso ?? "");
  return Number.isFinite(ms) ? utcDayOf(ms) : null;
}

/** The day `n` days before `day` (`n` may be 0). */
export function daysBefore(day: string, n: number): string {
  return utcDayOf(Date.parse(`${day}T00:00:00Z`) - n * DAY_MS);
}

/** The last `n` days ending with `today`, newest first. */
export function lastDays(today: string, n: number): string[] {
  return Array.from({ length: n }, (_, i) => daysBefore(today, i));
}

/** Today, the last 7 days and the last 30 days. Today is part of both longer spans. */
export interface Recent {
  today: number;
  week: number;
  month: number;
}

/**
 * Add up what happened today, in the last 7 days and in the last 30 days.
 * `day` gives the UTC day a row belongs to (null: leave the row out) and
 * `amount` what it adds (one, unless said otherwise).
 */
export function sumRecent<T>(rows: readonly T[], today: string, day: (row: T) => string | null, amount: (row: T) => number = () => 1): Recent {
  const weekFrom = daysBefore(today, 6);
  const monthFrom = daysBefore(today, 29);
  const out: Recent = { today: 0, week: 0, month: 0 };
  for (const row of rows) {
    const d = day(row);
    // "YYYY-MM-DD" sorts as text in date order.
    if (d === null || d > today || d < monthFrom) continue;
    const n = amount(row);
    out.month += n;
    if (d >= weekFrom) out.week += n;
    if (d === today) out.today += n;
  }
  return out;
}

/** The same rows added up day by day: one total for each day of `days`, in the order given. */
export function sumByDay<T>(rows: readonly T[], days: readonly string[], day: (row: T) => string | null, amount: (row: T) => number = () => 1): number[] {
  const at = new Map(days.map((d, i) => [d, i]));
  const out = days.map(() => 0);
  for (const row of rows) {
    const d = day(row);
    const i = d === null ? undefined : at.get(d);
    if (i !== undefined) out[i] += amount(row);
  }
  return out;
}
