import { describe, it, expect } from 'vitest';
import {
  sortFootprintsChronologically,
  computeStepDistanceKm,
  computeReplayStepTiming,
  interpolateReplayCameraZoom,
  buildReplayRouteGeoJSON,
} from '../../src/client/lib/journeyReplay';
import type { Footprint } from '../../src/shared/types';

function makeFp(
  id: string,
  title: string,
  visitedAt: string,
  lat: number,
  lng: number,
  createdAt = '2025-01-01T00:00:00Z'
): Footprint {
  return {
    id,
    title,
    visitedAt,
    coordinates: { lat, lng },
    countryCode: 'JP',
    countryName: '日本',
    cityName: title,
    photos: [],
    note: '',
    rating: 5,
    weather: null,
    companions: [],
    tripId: null,
    tripDayId: null,
    extensions: {},
    createdAt,
  };
}

describe('journeyReplay pure engine', () => {
  it('sorts footprints chronologically ascending with createdAt/id tie-breakers and drops invalid coordinates', () => {
    const fps = [
      makeFp('c', '東京', '2025-11-10', 35.68, 139.76, '2025-11-10T12:00:00Z'),
      makeFp('a', '台北', '2024-03-05', 25.03, 121.56, '2024-03-05T08:00:00Z'),
      makeFp('b', '京都', '2025-11-10', 35.01, 135.76, '2025-11-10T09:00:00Z'),
      makeFp('bad', '壞點', '2023-01-01', Number.NaN, 121.0),
    ];

    const sorted = sortFootprintsChronologically(fps);
    expect(sorted.map((f) => f.id)).toEqual(['a', 'b', 'c']);
  });

  it('computes accurate great-circle distance and scales flight/dwell timings by distance tier and speed', () => {
    const taipei = { lat: 25.0339, lng: 121.5645 };
    const tokyo = { lat: 35.6812, lng: 139.7671 };

    // Taipei to Tokyo is ~2100 km
    const dist = computeStepDistanceKm(taipei, tokyo);
    expect(dist).toBeGreaterThan(2000);
    expect(dist).toBeLessThan(2200);

    // First stop
    const first = computeReplayStepTiming(null, taipei, 1);
    expect(first.targetZoom).toBeCloseTo(11.2, 1);
    expect(first.flightDurationMs).toBeGreaterThanOrEqual(1500);

    // Same-spot consecutive stop (<= 0.5 km) -> short hop, high zoom
    const sameSpot = computeReplayStepTiming(taipei, taipei, 1);
    expect(sameSpot.distanceKm).toBe(0);
    expect(sameSpot.flightDurationMs).toBeLessThanOrEqual(1000);
    expect(sameSpot.targetZoom).toBeGreaterThanOrEqual(13.5);

    // Long international flight -> unhurried ~5.2s scenic follow, parabolic cruiseZoom dip, scales with speed
    const long1x = computeReplayStepTiming(taipei, tokyo, 1);
    const long2x = computeReplayStepTiming(taipei, tokyo, 2);
    expect(long1x.flightDurationMs).toBeGreaterThanOrEqual(5000);
    expect(long1x.cruiseZoom).toBeLessThan(6.5);
    expect(long1x.targetZoom).toBeLessThan(11.5);
    expect(long2x.flightDurationMs).toBe(Math.round(long1x.flightDurationMs / 2));
    expect(long2x.dwellDurationMs).toBe(Math.round(long1x.dwellDurationMs / 2));

    // Camera zoom interpolation starts at startZoom, dips to cruiseZoom at midpoint, lands at endZoom
    expect(interpolateReplayCameraZoom(11.2, 10.6, 5.2, 0)).toBeCloseTo(11.2, 3);
    expect(interpolateReplayCameraZoom(11.2, 10.6, 5.2, 0.5)).toBeLessThan(6.0);
    expect(interpolateReplayCameraZoom(11.2, 10.6, 5.2, 1)).toBeCloseTo(10.6, 3);
  });

  it('builds progressive great-circle route GeoJSON and leading head point without NaN on same-spot segments', () => {
    const stops = [
      makeFp('s1', '台北', '2024-01-01', 25.0339, 121.5645),
      makeFp('s2', '東京', '2024-06-01', 35.6812, 139.7671),
      makeFp('s3', '東京車站', '2024-06-02', 35.6812, 139.7671),
    ];

    // Stop 0: no flight line yet, head sits on Taipei
    const atStart = buildReplayRouteGeoJSON(stops, 0, 1);
    expect(atStart.route.features).toHaveLength(0);
    expect(atStart.head.features).toHaveLength(1);
    expect((atStart.head.features[0].geometry as GeoJSON.Point).coordinates).toEqual([
      121.5645, 25.0339,
    ]);

    // Midway from Stop 0 -> Stop 1
    const mid = buildReplayRouteGeoJSON(stops, 1, 0.5);
    expect(mid.route.features).toHaveLength(1);
    const midLine = (mid.route.features[0].geometry as GeoJSON.LineString).coordinates;
    expect(midLine[0][0]).toBeCloseTo(121.5645, 3);
    const headPt = (mid.head.features[0].geometry as GeoJSON.Point).coordinates;
    expect(headPt).toEqual(midLine[midLine.length - 1]);
    // Midpoint should be strictly between Taipei and Tokyo longitudes
    expect(headPt[0]).toBeGreaterThan(125);
    expect(headPt[0]).toBeLessThan(136);

    // Stop 2 (same coordinates as Stop 1): finite coordinates, no NaN
    const end = buildReplayRouteGeoJSON(stops, 2, 1);
    expect(end.route.features).toHaveLength(2);
    const finalHead = (end.head.features[0].geometry as GeoJSON.Point).coordinates;
    expect(Number.isFinite(finalHead[0])).toBe(true);
    expect(Number.isFinite(finalHead[1])).toBe(true);
  });
});
