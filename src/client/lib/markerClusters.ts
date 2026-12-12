import type { Coordinates, Footprint } from '../../shared/types';

export interface FootprintCluster {
  id: string;
  primary: Footprint;
  footprints: Footprint[];
  coordinates: Coordinates;
}

/**
 * Sorts footprints newest-first: visitedAt descending, then createdAt descending, then id.
 */
export function compareFootprintRecency(a: Footprint, b: Footprint): number {
  const visitDiff = (b.visitedAt || '').localeCompare(a.visitedAt || '');
  if (visitDiff !== 0) return visitDiff;
  const createdDiff = (b.createdAt || '').localeCompare(a.createdAt || '');
  if (createdDiff !== 0) return createdDiff;
  return b.id.localeCompare(a.id);
}

/**
 * Pixel overlap threshold for clustering polaroid map markers at a given zoom level.
 * Matches the responsive CSS scaling tiers in index.css (far: 0.65x, mid: 0.85x, near: 1.05x).
 */
export function getClusterThresholdPx(zoom: number): number {
  if (zoom < 3.8) return 28;
  if (zoom < 7.5) return 36;
  return 44;
}

/**
 * Projects geographic coordinates into Web Mercator CSS pixels at the given zoom level.
 * MapLibre GL uses a 512px base tile size, so worldSize = 512 * 2^zoom.
 */
export function projectToMercatorPx(coords: Coordinates, zoom: number): { x: number; y: number } {
  const clampedZoom = Number.isFinite(zoom) ? Math.max(0, Math.min(22, zoom)) : 2.3;
  const worldSize = 512 * Math.pow(2, clampedZoom);
  const x = ((coords.lng + 180) / 360) * worldSize;
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, coords.lat));
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * worldSize;
  return { x, y };
}

/**
 * Groups footprints that overlap or sit close together at the current map zoom level.
 * Every cluster's `primary` is guaranteed to be the newest footprint in that cluster,
 * and `footprints` is ordered newest-first for left/right browsing.
 */
export function clusterFootprints(
  footprints: Footprint[],
  zoom: number,
  thresholdPx: number = getClusterThresholdPx(zoom)
): FootprintCluster[] {
  if (footprints.length === 0) return [];

  const sorted = [...footprints].sort(compareFootprintRecency);
  const thresholdSq = thresholdPx * thresholdPx;

  const clusters: Array<{
    primary: Footprint;
    footprints: Footprint[];
    anchorPx: { x: number; y: number };
  }> = [];

  for (const fp of sorted) {
    const px = projectToMercatorPx(fp.coordinates, zoom);
    let bestCluster: (typeof clusters)[number] | null = null;
    let bestDistSq = Infinity;

    for (const cluster of clusters) {
      const dx = px.x - cluster.anchorPx.x;
      const dy = px.y - cluster.anchorPx.y;
      const distSq = dx * dx + dy * dy;
      if (distSq <= thresholdSq && distSq < bestDistSq) {
        bestDistSq = distSq;
        bestCluster = cluster;
      }
    }

    if (bestCluster) {
      bestCluster.footprints.push(fp);
    } else {
      clusters.push({
        primary: fp,
        footprints: [fp],
        anchorPx: px,
      });
    }
  }

  return clusters.map((c) => ({
    id: c.footprints.map((f) => f.id).join('+'),
    primary: c.primary,
    footprints: c.footprints,
    coordinates: c.primary.coordinates,
  }));
}

export function getClusterSignature(clusters: FootprintCluster[]): string {
  return clusters.map((c) => c.id).join('|');
}
