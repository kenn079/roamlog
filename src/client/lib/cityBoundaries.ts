import type { Coordinates, Footprint } from '../../shared/types';

export type CityBoundaryGeometry = GeoJSON.Polygon | GeoJSON.MultiPolygon;

export interface CityBoundaryTarget {
  key: string;
  name: string;
  countryCode: string;
  center: Coordinates;
}

const STORAGE_KEY = 'roamlog_city_boundaries_v4';
const NEGATIVE_STORAGE_KEY = 'roamlog_city_boundaries_miss_v1';
const NEGATIVE_TTL_MS = 24 * 60 * 60 * 1000;
const IDB_NAME = 'roamlog_city_boundaries_db';
const IDB_STORE = 'boundaries';
const MAX_CACHE_BYTES = 1_500_000;
const POLYGON_THRESHOLD = 0.004;

function ringDistanceToCenter(ring: number[][], center: Coordinates): number {
  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const pt of ring) {
    if (pt[0] < minLng) minLng = pt[0];
    if (pt[0] > maxLng) maxLng = pt[0];
    if (pt[1] < minLat) minLat = pt[1];
    if (pt[1] > maxLat) maxLat = pt[1];
  }
  const dx =
    center.lng < minLng ? minLng - center.lng : center.lng > maxLng ? center.lng - maxLng : 0;
  const dy =
    center.lat < minLat ? minLat - center.lat : center.lat > maxLat ? center.lat - maxLat : 0;
  return Math.hypot(dx, dy);
}

export function pruneDistantIslands(
  geom: CityBoundaryGeometry,
  center: Coordinates
): CityBoundaryGeometry {
  if (geom.type !== 'MultiPolygon' || geom.coordinates.length <= 1) return geom;
  const scored = geom.coordinates
    .filter((poly) => poly[0] && poly[0].length >= 4)
    .map((poly) => ({ poly, dist: ringDistanceToCenter(poly[0], center) }));
  if (scored.length === 0) return geom;

  const minDist = Math.min(...scored.map((s) => s.dist));
  const nearby = scored
    .filter((s) => s.dist <= Math.max(0.18, minDist + 0.12))
    .map((s) => s.poly);

  if (nearby.length === 0) return geom;
  if (nearby.length === 1) {
    return { type: 'Polygon', coordinates: nearby[0] };
  }
  return { type: 'MultiPolygon', coordinates: nearby };
}

const memoryCache = new Map<string, CityBoundaryGeometry>();
const negativeCache = new Map<string, number>();
const inFlight = new Map<string, Promise<CityBoundaryGeometry | null>>();
let storageLoaded = false;
let idbHydrationPromise: Promise<void> | null = null;
let boundaryDbPromise: Promise<IDBDatabase | null> | null = null;

function openBoundaryIdb(): Promise<IDBDatabase | null> | null {
  if (typeof indexedDB === 'undefined') return null;
  if (boundaryDbPromise) return boundaryDbPromise;
  boundaryDbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        boundaryDbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        boundaryDbPromise = null;
        resolve(null);
      };
    } catch {
      boundaryDbPromise = null;
      resolve(null);
    }
  });
  return boundaryDbPromise;
}

function saveEntryToIdb(key: string, geom: CityBoundaryGeometry): void {
  const dbp = openBoundaryIdb();
  if (!dbp) return;
  void dbp
    .then((db) => {
      if (!db) return;
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(geom, key);
      } catch {
        // ignore quota/private-mode errors
      }
    })
    .catch(() => {});
}

function hydrateFromIdbOnce(): Promise<void> {
  if (idbHydrationPromise) return idbHydrationPromise;
  const dbp = openBoundaryIdb();
  if (!dbp) {
    idbHydrationPromise = Promise.resolve();
    return idbHydrationPromise;
  }
  idbHydrationPromise = dbp
    .then(
      (db) => {
        if (!db) return;
        return new Promise<void>((resolve) => {
          try {
            const tx = db.transaction(IDB_STORE, 'readonly');
            const store = tx.objectStore(IDB_STORE);
            const keysReq = store.getAllKeys();
            const valsReq = store.getAll();
            tx.oncomplete = () => {
              const keys = keysReq.result || [];
              const vals = valsReq.result || [];
              for (let i = 0; i < keys.length; i++) {
                const k = String(keys[i]);
                if (!memoryCache.has(k) && isCityPolygonGeometry(vals[i])) {
                  memoryCache.set(k, vals[i]);
                }
              }
              resolve();
            };
            tx.onerror = () => resolve();
            tx.onabort = () => resolve();
          } catch {
            resolve();
          }
        });
      }
    )
    .catch(() => {});
  return idbHydrationPromise;
}

export function getCityBoundaryKey(cityName: string, countryCode: string): string {
  return `${(countryCode || '').trim().toUpperCase()}:${(cityName || '').trim().toLowerCase()}`;
}

export function getFootprintCityKey(
  fp: Pick<Footprint, 'cityName' | 'countryName' | 'countryCode' | 'title'>
): string | null {
  const rawName = (fp.cityName || fp.countryName || fp.title || '').split(';')[0].trim();
  if (!rawName) return null;
  return getCityBoundaryKey(rawName, fp.countryCode || '');
}

function isValidRing(ring: unknown): ring is [number, number][] {
  if (!Array.isArray(ring) || ring.length < 4) return false;
  return ring.every(
    (pt) =>
      Array.isArray(pt) &&
      pt.length >= 2 &&
      typeof pt[0] === 'number' &&
      typeof pt[1] === 'number' &&
      Number.isFinite(pt[0]) &&
      Number.isFinite(pt[1])
  );
}

export function isCityPolygonGeometry(geom: unknown): geom is CityBoundaryGeometry {
  if (!geom || typeof geom !== 'object') return false;
  const g = geom as { type?: unknown; coordinates?: unknown };
  if (g.type === 'Polygon' && Array.isArray(g.coordinates)) {
    return g.coordinates.length > 0 && isValidRing(g.coordinates[0]);
  }
  if (g.type === 'MultiPolygon' && Array.isArray(g.coordinates)) {
    return (
      g.coordinates.length > 0 &&
      g.coordinates.some((poly) => Array.isArray(poly) && poly.length > 0 && isValidRing(poly[0]))
    );
  }
  return false;
}

function loadCacheFromStorage(): void {
  if (storageLoaded) return;
  storageLoaded = true;
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          if (isCityPolygonGeometry(v)) {
            memoryCache.set(k, v);
          }
        }
      }
    }
    const rawMiss = localStorage.getItem(NEGATIVE_STORAGE_KEY);
    if (rawMiss) {
      const parsedMiss = JSON.parse(rawMiss) as Record<string, unknown>;
      const now = Date.now();
      if (parsedMiss && typeof parsedMiss === 'object') {
        for (const [k, ts] of Object.entries(parsedMiss)) {
          if (typeof ts === 'number' && now - ts < NEGATIVE_TTL_MS) {
            negativeCache.set(k, ts);
          }
        }
      }
    }
  } catch {
    // Ignore malformed cache
  }
}

function persistNegativeCache(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const now = Date.now();
    const obj: Record<string, number> = {};
    for (const [k, ts] of negativeCache.entries()) {
      if (now - ts < NEGATIVE_TTL_MS) obj[k] = ts;
    }
    localStorage.setItem(NEGATIVE_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // ignore
  }
}

function recordPositiveBoundary(key: string, geom: CityBoundaryGeometry): void {
  negativeCache.delete(key);
  memoryCache.set(key, geom);
  persistCacheToStorage();
  saveEntryToIdb(key, geom);
}

function persistCacheToStorage(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const obj: Record<string, CityBoundaryGeometry> = {};
    for (const [k, v] of memoryCache.entries()) {
      obj[k] = v;
    }
    let serialized = JSON.stringify(obj);
    if (serialized.length > MAX_CACHE_BYTES) {
      const keys = Object.keys(obj);
      while (keys.length > 1 && serialized.length > MAX_CACHE_BYTES) {
        const oldest = keys.shift()!;
        delete obj[oldest];
        serialized = JSON.stringify(obj);
      }
    }
    localStorage.setItem(STORAGE_KEY, serialized);
  } catch {
    // Ignore quota errors
  }
}

export function getCachedCityBoundaries(): Record<string, CityBoundaryGeometry> {
  loadCacheFromStorage();
  const out: Record<string, CityBoundaryGeometry> = {};
  for (const [k, v] of memoryCache.entries()) {
    out[k] = v;
  }
  return out;
}

export function clearCityBoundaryCache(): void {
  memoryCache.clear();
  negativeCache.clear();
  inFlight.clear();
  storageLoaded = false;
  idbHydrationPromise = null;
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(NEGATIVE_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  const dbp = openBoundaryIdb();
  if (dbp) {
    void dbp
      .then((db) => {
        if (!db) return;
        try {
          const tx = db.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).clear();
        } catch {
          // ignore
        }
      })
      .catch(() => {});
  }
}

function isStaticHost(): boolean {
  return (
    typeof window !== 'undefined' &&
    (window.location.hostname.endsWith('github.io') || window.location.protocol === 'file:')
  );
}

const WHOLE_CITY_ADDR_TYPES = new Set([
  'city',
  'municipality',
  'province',
  'prefecture',
  'metropolis',
  'state',
  'region',
]);

interface NominatimItem {
  class?: string;
  type?: string;
  addresstype?: string;
  lat?: string;
  lon?: string;
  boundingbox?: [string, string, string, string];
  geojson?: unknown;
}

let lastBrowserNominatimAt = 0;
let browserNominatimQueue: Promise<void> = Promise.resolve();

async function politeBrowserFetch(url: string, fetchFn: typeof fetch, isCustomFetch: boolean): Promise<Response | null> {
  if (!isCustomFetch) {
    const slot = browserNominatimQueue.then(async () => {
      const waitMs = Math.max(0, 1100 - (Date.now() - lastBrowserNominatimAt));
      if (waitMs > 0) {
        await new Promise((r) => setTimeout(r, waitMs));
      }
      lastBrowserNominatimAt = Date.now();
    });
    browserNominatimQueue = slot.catch(() => {});
    await slot;
  }
  try {
    const res = await fetchFn(url);
    if (!res || !res.ok) return null;
    return res;
  } catch {
    return null;
  }
}

export async function fetchCityBoundary(
  target: CityBoundaryTarget,
  customFetchFn?: typeof fetch
): Promise<CityBoundaryGeometry | null> {
  loadCacheFromStorage();
  await hydrateFromIdbOnce();
  if (memoryCache.has(target.key)) {
    return memoryCache.get(target.key)!;
  }
  const missedAt = negativeCache.get(target.key);
  if (missedAt !== undefined && Date.now() - missedAt < NEGATIVE_TTL_MS) {
    return null;
  }
  const existing = inFlight.get(target.key);
  if (existing) return existing;

  const isCustomFetch = typeof customFetchFn === 'function';
  const fetchFn = customFetchFn ?? globalThis.fetch;

  const task = (async (): Promise<CityBoundaryGeometry | null> => {
    if (typeof fetchFn !== 'function') return null;

    // 1. Prefer backend proxy (/api/city-boundary) when running with the Express server
    if (!isCustomFetch && !isStaticHost()) {
      try {
        const params = new URLSearchParams({
          lat: String(target.center.lat),
          lng: String(target.center.lng),
          name: target.name,
          countryCode: target.countryCode,
        });
        const res = await fetchFn(`/api/city-boundary?${params.toString()}`);
        if (res && res.ok) {
          const contentType = res.headers?.get?.('content-type') || '';
          if (contentType.includes('application/json')) {
            const data = (await res.json()) as { geometry?: unknown };
            if (isCityPolygonGeometry(data?.geometry)) {
              const pruned = pruneDistantIslands(data.geometry, target.center);
              recordPositiveBoundary(target.key, pruned);
              return pruned;
            }
          }
        }
      } catch {
        // Fall through to direct browser Nominatim lookup (e.g., Vite-only dev or static host)
      }
    }

    // 2. Direct Nominatim reverse lookup: zoom=8 (city/prefecture), stepping up to zoom=6 if rural/town
    let bestGeom: CityBoundaryGeometry | null = null;
    let hadTransportError = false;
    const rev8Url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${target.center.lat}&lon=${target.center.lng}&zoom=8&polygon_geojson=1&polygon_threshold=${POLYGON_THRESHOLD}&accept-language=zh-TW,zh,en`;
    const rev8Res = await politeBrowserFetch(rev8Url, fetchFn, isCustomFetch);
    if (!rev8Res) {
      hadTransportError = true;
    } else {
      try {
        const d8 = (await rev8Res.json()) as NominatimItem;
        if (d8 && isCityPolygonGeometry(d8.geojson)) {
          bestGeom = pruneDistantIslands(d8.geojson, target.center);
          if (d8.addresstype && WHOLE_CITY_ADDR_TYPES.has(d8.addresstype)) {
            recordPositiveBoundary(target.key, bestGeom);
            return bestGeom;
          }
        }
      } catch {
        hadTransportError = true;
      }
    }

    const rev6Url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${target.center.lat}&lon=${target.center.lng}&zoom=6&polygon_geojson=1&polygon_threshold=${POLYGON_THRESHOLD}&accept-language=zh-TW,zh,en`;
    const rev6Res = await politeBrowserFetch(rev6Url, fetchFn, isCustomFetch);
    if (!rev6Res) {
      hadTransportError = true;
    } else {
      try {
        const d6 = (await rev6Res.json()) as NominatimItem;
        if (d6 && isCityPolygonGeometry(d6.geojson)) {
          const pruned = pruneDistantIslands(d6.geojson, target.center);
          recordPositiveBoundary(target.key, pruned);
          return pruned;
        }
      } catch {
        hadTransportError = true;
      }
    }

    if (bestGeom) {
      recordPositiveBoundary(target.key, bestGeom);
      return bestGeom;
    }

    // 3. Final fallback: search by city name
    const q = target.name.trim();
    if (q) {
      const ccParam =
        target.countryCode && /^[A-Za-z]{2}$/.test(target.countryCode.trim())
          ? `&countrycodes=${encodeURIComponent(target.countryCode.trim().toLowerCase())}`
          : '';
      const searchUrl = `https://nominatim.openstreetmap.org/search?format=json&polygon_geojson=1&polygon_threshold=${POLYGON_THRESHOLD}&limit=4&accept-language=zh-TW,zh,en${ccParam}&q=${encodeURIComponent(q)}`;
      const sRes = await politeBrowserFetch(searchUrl, fetchFn, isCustomFetch);
      if (!sRes) {
        hadTransportError = true;
      } else {
        try {
          const items = (await sRes.json()) as NominatimItem[];
          const hit = Array.isArray(items)
            ? items.find((it) => isCityPolygonGeometry(it.geojson))
            : null;
          if (hit && isCityPolygonGeometry(hit.geojson)) {
            const pruned = pruneDistantIslands(hit.geojson, target.center);
            recordPositiveBoundary(target.key, pruned);
            return pruned;
          }
        } catch {
          hadTransportError = true;
        }
      }
    }

    // Only negative-cache confirmed HTTP 200 misses (never persist transient offline / 429 / 5xx errors)
    if (!hadTransportError) {
      negativeCache.set(target.key, Date.now());
      persistNegativeCache();
    }
    return null;
  })();

  inFlight.set(target.key, task);
  try {
    return await task;
  } finally {
    inFlight.delete(target.key);
  }
}

/**
 * Extracts outer rings from Polygon/MultiPolygon geometries for clearing the Fog of War.
 * Filters out rings that are strictly contained inside another larger ring (e.g., Taipei inside New Taipei)
 * so WebGL Earcut triangulation never inverts nested holes.
 */
function pointInRing(pt: [number, number], ring: [number, number][]): boolean {
  const [x, y] = pt;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function ringBBoxArea(ring: [number, number][]): number {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return Math.max(0, maxX - minX) * Math.max(0, maxY - minY);
}

export function extractCityOuterRings(
  geometries: CityBoundaryGeometry[]
): [number, number][][] {
  const rawRings: [number, number][][] = [];

  for (const geom of geometries) {
    if (geom.type === 'Polygon') {
      const outer = geom.coordinates[0] as [number, number][] | undefined;
      if (outer && outer.length >= 4) rawRings.push(outer);
    } else if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates) {
        const outer = poly[0] as [number, number][] | undefined;
        if (outer && outer.length >= 4) rawRings.push(outer);
      }
    }
  }

  // Sort largest-first so larger enclosing rings (e.g. New Taipei) come before nested ones (e.g. Taipei)
  rawRings.sort((a, b) => ringBBoxArea(b) - ringBBoxArea(a));

  const kept: [number, number][][] = [];
  for (const ring of rawRings) {
    const sample = ring[Math.floor(ring.length / 2)] ?? ring[0];
    const isNestedInsideExisting = kept.some((larger) => pointInRing(sample, larger));
    if (!isNestedInsideExisting) {
      kept.push(ring);
    }
  }

  return kept;
}
