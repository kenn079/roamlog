import type { Trip, TripDay } from '../../shared/types';

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Given a Trip and a visit/photo date (YYYY-MM-DD or ISO timestamp),
 * finds the matching TripDay by:
 * 1. Exact match on `day.date` (YYYY-MM-DD), or
 * 2. Offset calculation from `trip.startDate` + (day.dayNumber - 1) days.
 */
export function findMatchingTripDay(
  trip: Trip | undefined | null,
  visitedAt?: string | null
): TripDay | null {
  if (!trip || !trip.days?.length) return null;
  const targetYmd = (visitedAt || '').slice(0, 10);
  if (!YMD_RE.test(targetYmd)) return null;

  const direct = trip.days.find((d) => d.date && d.date.slice(0, 10) === targetYmd);
  if (direct) return direct;

  const startYmd = (trip.startDate || '').slice(0, 10);
  if (YMD_RE.test(startYmd)) {
    const [sy, sm, sd] = startYmd.split('-').map(Number);
    const [ty, tm, td] = targetYmd.split('-').map(Number);
    const diffDays = Math.round(
      (Date.UTC(ty, tm - 1, td) - Date.UTC(sy, sm - 1, sd)) / 86_400_000
    );
    const expectedDayNumber = diffDays + 1;
    if (expectedDayNumber >= 1) {
      const byOffset = trip.days.find((d) => d.dayNumber === expectedDayNumber);
      if (byOffset) return byOffset;
    }
  }

  return null;
}

export function findMatchingTripDayId(
  trip: Trip | undefined | null,
  visitedAt?: string | null
): string | null {
  return findMatchingTripDay(trip, visitedAt)?.id ?? null;
}
