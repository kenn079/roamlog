import { calculateGreatCirclePoints } from './flightArcs';
import type { Coordinates, Footprint } from '../../shared/types';

export type ReplaySpeed = 0.5 | 1 | 1.5 | 2;

export interface ReplayStepTiming {
  distanceKm: number;
  targetZoom: number;
  cruiseZoom: number;
  curve: number;
  flightDurationMs: number;
  dwellDurationMs: number;
}

const EARTH_RADIUS_KM = 6371;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function sortFootprintsChronologically(footprints: Footprint[]): Footprint[] {
  return footprints
    .filter(
      (fp) =>
        fp.coordinates &&
        Number.isFinite(fp.coordinates.lat) &&
        Number.isFinite(fp.coordinates.lng)
    )
    .sort((a, b) => {
      const visitDiff = (a.visitedAt || '').localeCompare(b.visitedAt || '');
      if (visitDiff !== 0) return visitDiff;
      const createdDiff = (a.createdAt || '').localeCompare(b.createdAt || '');
      if (createdDiff !== 0) return createdDiff;
      return a.id.localeCompare(b.id);
    });
}

export function computeStepDistanceKm(a: Coordinates, b: Coordinates): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  return EARTH_RADIUS_KM * c;
}

export function computeReplayStepTiming(
  from: Coordinates | null,
  to: Coordinates,
  speed: ReplaySpeed
): ReplayStepTiming {
  const safeSpeed = speed > 0 ? speed : 1;

  if (!from) {
    return {
      distanceKm: 0,
      targetZoom: 11.2,
      cruiseZoom: 11.2,
      curve: 1.25,
      flightDurationMs: Math.round(1600 / safeSpeed),
      dwellDurationMs: Math.round(2400 / safeSpeed),
    };
  }

  const distanceKm = computeStepDistanceKm(from, to);

  if (distanceKm <= 0.5) {
    return {
      distanceKm,
      targetZoom: 14.0,
      cruiseZoom: 13.6,
      curve: 1.0,
      flightDurationMs: Math.round(900 / safeSpeed),
      dwellDurationMs: Math.round(2200 / safeSpeed),
    };
  }

  if (distanceKm <= 25) {
    return {
      distanceKm,
      targetZoom: 12.8,
      cruiseZoom: 11.4,
      curve: 1.12,
      flightDurationMs: Math.round(2200 / safeSpeed),
      dwellDurationMs: Math.round(2400 / safeSpeed),
    };
  }

  if (distanceKm <= 350) {
    return {
      distanceKm,
      targetZoom: 11.2,
      cruiseZoom: 8.2,
      curve: 1.28,
      flightDurationMs: Math.round(3600 / safeSpeed),
      dwellDurationMs: Math.round(2600 / safeSpeed),
    };
  }

  const cruiseZoom = distanceKm > 4000 ? 3.8 : distanceKm > 1500 ? 5.2 : 6.4;

  return {
    distanceKm,
    targetZoom: 10.6,
    cruiseZoom,
    curve: 1.45,
    flightDurationMs: Math.round(5200 / safeSpeed),
    dwellDurationMs: Math.round(2800 / safeSpeed),
  };
}

/**
 * Smoothly dips zoom toward `cruiseZoom` mid-flight while following the glowing head dot,
 * starting seamlessly at `startZoom` (progress=0) and landing at `endZoom` (progress=1).
 */
export function interpolateReplayCameraZoom(
  startZoom: number,
  endZoom: number,
  cruiseZoom: number,
  progress: number
): number {
  const t = Math.max(0, Math.min(1, progress));
  const linearZoom = startZoom + (endZoom - startZoom) * t;
  const baseMin = Math.min(startZoom, endZoom);
  const dip = Math.max(0, baseMin - cruiseZoom);
  return linearZoom - dip * Math.sin(Math.PI * t);
}

function slicePolylineByProgress(
  points: [number, number][],
  progress: number
): [number, number][] {
  if (points.length <= 1) return points;
  const clamped = Math.max(0, Math.min(1, progress));
  if (clamped >= 1) return points;
  if (clamped <= 0) return [points[0], points[0]];

  const totalSegments = points.length - 1;
  const scaled = clamped * totalSegments;
  const wholeIdx = Math.min(totalSegments - 1, Math.floor(scaled));
  const frac = scaled - wholeIdx;

  const sliced = points.slice(0, wholeIdx + 1);
  const p0 = points[wholeIdx];
  const p1 = points[wholeIdx + 1];
  const interp: [number, number] = [
    Number((p0[0] + (p1[0] - p0[0]) * frac).toFixed(5)),
    Number((p0[1] + (p1[1] - p0[1]) * frac).toFixed(5)),
  ];
  sliced.push(interp);
  return sliced;
}

export function buildReplayRouteGeoJSON(
  stops: Footprint[],
  activeIndex: number,
  segmentProgress: number
): {
  route: GeoJSON.FeatureCollection;
  head: GeoJSON.FeatureCollection;
} {
  if (stops.length === 0) {
    return {
      route: { type: 'FeatureCollection', features: [] },
      head: { type: 'FeatureCollection', features: [] },
    };
  }

  const clampedIdx = Math.max(0, Math.min(stops.length - 1, activeIndex));
  const routeFeatures: GeoJSON.Feature[] = [];

  for (let i = 0; i < clampedIdx; i++) {
    const a = stops[i].coordinates;
    const b = stops[i + 1].coordinates;
    const dist = computeStepDistanceKm(a, b);
    const steps = dist > 150 ? 32 : 10;
    const fullPoints = calculateGreatCirclePoints(a, b, steps);
    const isActiveSeg = i === clampedIdx - 1;
    const segPoints = isActiveSeg
      ? slicePolylineByProgress(fullPoints, segmentProgress)
      : fullPoints;

    routeFeatures.push({
      type: 'Feature',
      properties: {
        segmentIndex: i,
        active: isActiveSeg,
      },
      geometry: {
        type: 'LineString',
        coordinates: segPoints,
      },
    });
  }

  let headCoords: [number, number] = [
    stops[clampedIdx].coordinates.lng,
    stops[clampedIdx].coordinates.lat,
  ];
  if (routeFeatures.length > 0) {
    const lastSeg = routeFeatures[routeFeatures.length - 1].geometry as GeoJSON.LineString;
    if (lastSeg.coordinates.length > 0) {
      const tip = lastSeg.coordinates[lastSeg.coordinates.length - 1];
      headCoords = [tip[0], tip[1]];
    }
  }

  return {
    route: {
      type: 'FeatureCollection',
      features: routeFeatures,
    },
    head: {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { stopIndex: clampedIdx },
          geometry: {
            type: 'Point',
            coordinates: headCoords,
          },
        },
      ],
    },
  };
}
