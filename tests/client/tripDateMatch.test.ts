import { describe, it, expect } from 'vitest';
import { findMatchingTripDay, findMatchingTripDayId } from '../../src/client/lib/tripDateMatch';
import type { Trip } from '../../src/shared/types';

function makeTrip(overrides: Partial<Trip> = {}): Trip {
  return {
    id: 'trip-1',
    title: '京都賞楓',
    startDate: '2025-11-09',
    endDate: '2025-11-11',
    status: 'active',
    coverPhoto: null,
    summaryNote: '',
    companions: [],
    days: [
      { id: 'day-1', tripId: 'trip-1', dayNumber: 1, date: '2025-11-09', title: 'Day 1', items: [] },
      { id: 'day-2', tripId: 'trip-1', dayNumber: 2, date: '2025-11-10', title: 'Day 2', items: [] },
      { id: 'day-3', tripId: 'trip-1', dayNumber: 3, date: '2025-11-11', title: 'Day 3', items: [] },
    ],
    extensions: {},
    createdAt: '2025-11-01T00:00:00Z',
    ...overrides,
  };
}

describe('findMatchingTripDay', () => {
  it('matches exact day.date including ISO timestamps', () => {
    const trip = makeTrip();
    expect(findMatchingTripDayId(trip, '2025-11-10')).toBe('day-2');
    expect(findMatchingTripDayId(trip, '2025-11-11T15:30:00Z')).toBe('day-3');
  });

  it('falls back to trip.startDate + (dayNumber - 1) when individual day dates are absent', () => {
    const trip = makeTrip({
      days: [
        { id: 'd1', tripId: 'trip-1', dayNumber: 1, date: null, title: 'Day 1', items: [] },
        { id: 'd2', tripId: 'trip-1', dayNumber: 2, date: null, title: 'Day 2', items: [] },
        { id: 'd3', tripId: 'trip-1', dayNumber: 3, date: null, title: 'Day 3', items: [] },
      ],
    });
    expect(findMatchingTripDay(trip, '2025-11-11')?.id).toBe('d3');
  });

  it('returns null when date is outside trip range or invalid', () => {
    const trip = makeTrip();
    expect(findMatchingTripDayId(trip, '2025-11-20')).toBeNull();
    expect(findMatchingTripDayId(trip, '2025-11')).toBeNull();
    expect(findMatchingTripDayId(null, '2025-11-10')).toBeNull();
  });
});
