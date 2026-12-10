/** "W3", or "W3 · Joins" when the session has a title. */
export function sessionLabel(s: { week: number; title: string | null }): string {
  return s.title ? `W${s.week} · ${s.title}` : `W${s.week}`;
}

/** A "YYYY-MM-DD" date as e.g. "15 Jan 2026", read as a calendar day (no time zone shift). */
export function formatSessionDate(date: string | null): string {
  if (!date) return '—';
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Today as "YYYY-MM-DD" in local time, for a date input. */
export function todayInputValue(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
