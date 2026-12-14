/**
 * Timezone-safe local calendar date utilities.
 * Prevents UTC midnight shifts (`new Date('YYYY-MM-DD')` or `toISOString().slice(0, 10)`)
 * from moving early-morning check-ins or Western-hemisphere itineraries by 1 day.
 */

export function formatLocalDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export interface LocalDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  weekday: number; // 0 (Sun) .. 6 (Sat)
}

export function parseLocalDateParts(dateStr: string | null | undefined): LocalDateParts | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isFinite(year) || month < 1 || month > 12 || day < 1 || day > 31) return null;
  // Construct local noon to compute exact calendar weekday without DST or UTC shift
  const localNoon = new Date(year, month - 1, day, 12, 0, 0);
  return {
    year,
    month,
    day,
    weekday: localNoon.getDay(),
  };
}
