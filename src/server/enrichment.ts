import type { Coordinates, WeatherInfo } from '../shared/types';

export function normalizeVisitDate(visitedAt: string): string {
  const trimmed = (visitedAt || '').trim();
  if (/^\d{4}-\d{2}$/.test(trimmed)) {
    return `${trimmed}-01`;
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return trimmed.slice(0, 10);
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

export function wmoCodeToWeather(code: number, tempC: number): WeatherInfo {
  const roundedTemp = Math.round(tempC);
  if (code === 0) {
    return { conditionCode: code, conditionText: '晴朗', tempC: roundedTemp, icon: '☀️' };
  }
  if (code === 1 || code === 2) {
    return { conditionCode: code, conditionText: '晴時多雲', tempC: roundedTemp, icon: '🌤️' };
  }
  if (code === 3) {
    return { conditionCode: code, conditionText: '陰天', tempC: roundedTemp, icon: '☁️' };
  }
  if (code >= 45 && code <= 48) {
    return { conditionCode: code, conditionText: '起霧', tempC: roundedTemp, icon: '🌫️' };
  }
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return { conditionCode: code, conditionText: '降雨', tempC: roundedTemp, icon: '🌧️' };
  }
  if ((code >= 71 && code <= 77) || (code >= 85 && code <= 86)) {
    return { conditionCode: code, conditionText: '降雪', tempC: roundedTemp, icon: '❄️' };
  }
  if (code >= 95) {
    return { conditionCode: code, conditionText: '雷雨', tempC: roundedTemp, icon: '⛈️' };
  }
  return { conditionCode: code, conditionText: '多雲', tempC: roundedTemp, icon: '⛅' };
}

export interface ReverseGeoResult {
  countryCode: string;
  countryName: string;
  cityName: string;
  displayName: string;
}

export interface PlaceSearchResult {
  title: string;
  displayName: string;
  coordinates: Coordinates;
  countryCode: string;
  countryName: string;
  cityName: string;
}

export type CityBoundaryGeometry = GeoJSON.Polygon | GeoJSON.MultiPolygon;

function isPolygonGeometry(geom: unknown): geom is CityBoundaryGeometry {
  if (!geom || typeof geom !== 'object') return false;
  const g = geom as { type?: unknown; coordinates?: unknown };
  if (g.type === 'Polygon' && Array.isArray(g.coordinates) && g.coordinates.length > 0) {
    return Array.isArray(g.coordinates[0]) && g.coordinates[0].length >= 4;
  }
  if (g.type === 'MultiPolygon' && Array.isArray(g.coordinates) && g.coordinates.length > 0) {
    return g.coordinates.some(
      (poly) => Array.isArray(poly) && poly.length > 0 && Array.isArray(poly[0]) && poly[0].length >= 4
    );
  }
  return false;
}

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

function pruneDistantIslands(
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

const WHOLE_CITY_ADDR_TYPES = new Set([
  'city',
  'municipality',
  'province',
  'prefecture',
  'metropolis',
  'state',
  'region',
]);

export class EnrichmentService {
  private fetchFn: typeof fetch;
  private weatherCache = new Map<string, WeatherInfo | null>();
  private geoCache = new Map<string, ReverseGeoResult | null>();
  private searchCache = new Map<string, PlaceSearchResult[]>();
  private boundaryCache = new Map<string, CityBoundaryGeometry | null>();
  private lastNominatimAt = 0;
  private nominatimQueue: Promise<void> = Promise.resolve();

  constructor(fetchFn: typeof fetch = globalThis.fetch) {
    this.fetchFn = fetchFn;
  }

  private async politeNominatimFetch(url: string): Promise<Response | null> {
    if (this.fetchFn === globalThis.fetch) {
      const slot = this.nominatimQueue.then(async () => {
        const waitMs = Math.max(0, 1050 - (Date.now() - this.lastNominatimAt));
        if (waitMs > 0) {
          await new Promise((r) => setTimeout(r, waitMs));
        }
        this.lastNominatimAt = Date.now();
      });
      this.nominatimQueue = slot.catch(() => {});
      await slot;
    }
    try {
      const res = await this.fetchFn(url, {
        headers: {
          'User-Agent': 'RoamLogApp/1.0 (https://github.com/kenn079/roamlog)',
          'Accept-Language': 'zh-TW,zh;q=0.9,en;q=0.8',
        },
      });
      if (!res || !res.ok) return null;
      return res;
    } catch {
      return null;
    }
  }

  async fetchCityBoundary(
    coords: Coordinates,
    cityName: string = '',
    countryCode: string = ''
  ): Promise<{ geometry: CityBoundaryGeometry | null; label?: string }> {
    const cacheKey = `${countryCode.trim().toUpperCase()}:${cityName.trim().toLowerCase() || `${coords.lat.toFixed(2)},${coords.lng.toFixed(2)}`}`;
    if (this.boundaryCache.has(cacheKey)) {
      return { geometry: this.boundaryCache.get(cacheKey)! };
    }

    const threshold = 0.004;
    let bestGeom: CityBoundaryGeometry | null = null;
    let bestLabel: string | undefined;
    let hadTransportError = false;

    // 1. Reverse geocode at zoom=8 (city/prefecture level: 臺北市, 東京都, 京都府, 巴黎)
    const rev8Url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${coords.lat}&lon=${coords.lng}&zoom=8&polygon_geojson=1&polygon_threshold=${threshold}&accept-language=zh-TW,zh,en`;
    const rev8Res = await this.politeNominatimFetch(rev8Url);
    if (!rev8Res) {
      hadTransportError = true;
    } else {
      try {
        const d8 = (await rev8Res.json()) as {
          addresstype?: string;
          display_name?: string;
          geojson?: unknown;
        };
        if (d8 && isPolygonGeometry(d8.geojson)) {
          bestGeom = pruneDistantIslands(d8.geojson, coords);
          bestLabel = d8.display_name;
          if (d8.addresstype && WHOLE_CITY_ADDR_TYPES.has(d8.addresstype)) {
            this.boundaryCache.set(cacheKey, bestGeom);
            return { geometry: bestGeom, label: bestLabel };
          }
        }
      } catch {
        hadTransportError = true;
      }
    }

    // 2. If zoom=8 returned a small town/county/village (e.g., rural CN/PH), step up to zoom=6 (prefecture city / province)
    const rev6Url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${coords.lat}&lon=${coords.lng}&zoom=6&polygon_geojson=1&polygon_threshold=${threshold}&accept-language=zh-TW,zh,en`;
    const rev6Res = await this.politeNominatimFetch(rev6Url);
    if (!rev6Res) {
      hadTransportError = true;
    } else {
      try {
        const d6 = (await rev6Res.json()) as {
          display_name?: string;
          geojson?: unknown;
        };
        if (d6 && isPolygonGeometry(d6.geojson)) {
          bestGeom = pruneDistantIslands(d6.geojson, coords);
          bestLabel = d6.display_name;
          this.boundaryCache.set(cacheKey, bestGeom);
          return { geometry: bestGeom, label: bestLabel };
        }
      } catch {
        hadTransportError = true;
      }
    }

    if (bestGeom) {
      this.boundaryCache.set(cacheKey, bestGeom);
      return { geometry: bestGeom, label: bestLabel };
    }

    // 3. Final fallback: search by cityName + countryCode
    const q = cityName.trim();
    if (q) {
      const ccParam = /^[A-Za-z]{2}$/.test(countryCode.trim())
        ? `&countrycodes=${encodeURIComponent(countryCode.trim().toLowerCase())}`
        : '';
      const searchUrl = `https://nominatim.openstreetmap.org/search?format=json&polygon_geojson=1&polygon_threshold=${threshold}&limit=4&accept-language=zh-TW,zh,en${ccParam}&q=${encodeURIComponent(q)}`;
      const sRes = await this.politeNominatimFetch(searchUrl);
      if (!sRes) {
        hadTransportError = true;
      } else {
        try {
          const items = (await sRes.json()) as Array<{
            display_name?: string;
            geojson?: unknown;
          }>;
          const hit = Array.isArray(items) ? items.find((it) => isPolygonGeometry(it.geojson)) : null;
          if (hit && isPolygonGeometry(hit.geojson)) {
            const pruned = pruneDistantIslands(hit.geojson, coords);
            this.boundaryCache.set(cacheKey, pruned);
            return { geometry: pruned, label: hit.display_name };
          }
        } catch {
          hadTransportError = true;
        }
      }
    }

    if (!hadTransportError) {
      this.boundaryCache.set(cacheKey, null);
    }
    return { geometry: null };
  }

  async fetchWeatherForVisit(coords: Coordinates, visitedAt: string): Promise<WeatherInfo | null> {
    const dateStr = normalizeVisitDate(visitedAt);
    const cacheKey = `${coords.lat.toFixed(2)},${coords.lng.toFixed(2)}:${dateStr}`;
    if (this.weatherCache.has(cacheKey)) {
      return this.weatherCache.get(cacheKey)!;
    }

    try {
      const visitDateMs = new Date(`${dateStr}T00:00:00Z`).getTime();
      const daysAgo = (Date.now() - visitDateMs) / (1000 * 60 * 60 * 24);
      const isHistorical = daysAgo > 5;

      const baseUrl = isHistorical
        ? 'https://archive-api.open-meteo.com/v1/archive'
        : 'https://api.open-meteo.com/v1/forecast';

      const url = `${baseUrl}?latitude=${coords.lat}&longitude=${coords.lng}&start_date=${dateStr}&end_date=${dateStr}&daily=weather_code,temperature_2m_max&timezone=auto`;

      const res = await this.fetchFn(url, {
        headers: { 'User-Agent': 'TravelFootprintApp/1.0' },
      });
      if (!res || !res.ok) {
        return null;
      }

      const data = (await res.json()) as {
        daily?: {
          weather_code?: Array<number | null>;
          temperature_2m_max?: Array<number | null>;
        };
      };

      const code = data.daily?.weather_code?.[0];
      const temp = data.daily?.temperature_2m_max?.[0];
      if (code === undefined || code === null || temp === undefined || temp === null) {
        return null;
      }

      const info = wmoCodeToWeather(Number(code), Number(temp));
      this.weatherCache.set(cacheKey, info);
      return info;
    } catch {
      return null;
    }
  }

  async reverseGeocode(coords: Coordinates): Promise<ReverseGeoResult | null> {
    const cacheKey = `${coords.lat.toFixed(3)},${coords.lng.toFixed(3)}`;
    if (this.geoCache.has(cacheKey)) {
      return this.geoCache.get(cacheKey)!;
    }

    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${coords.lat}&lon=${coords.lng}&zoom=14&addressdetails=1`;
      const res = await this.fetchFn(url, {
        headers: {
          'User-Agent': 'TravelFootprintApp/1.0',
          'Accept-Language': 'zh-TW,zh;q=0.9,en;q=0.8',
        },
      });
      if (!res || !res.ok) {
        return null;
      }

      const data = (await res.json()) as {
        display_name?: string;
        address?: Record<string, string>;
      };

      const addr = data.address ?? {};
      const countryCode = (addr.country_code || '').toUpperCase();
      const countryName = addr.country || '';
      const cityName =
        addr.city ||
        addr.town ||
        addr.county ||
        addr.state ||
        addr.village ||
        addr.municipality ||
        '';

      const result: ReverseGeoResult = {
        countryCode,
        countryName,
        cityName,
        displayName: data.display_name || cityName || countryName,
      };
      this.geoCache.set(cacheKey, result);
      return result;
    } catch {
      return null;
    }
  }

  async searchPlaces(query: string): Promise<PlaceSearchResult[]> {
    const q = query.trim();
    if (!q) return [];
    if (this.searchCache.has(q)) {
      return this.searchCache.get(q)!;
    }

    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=6&q=${encodeURIComponent(q)}`;
      const res = await this.fetchFn(url, {
        headers: {
          'User-Agent': 'TravelFootprintApp/1.0',
          'Accept-Language': 'zh-TW,zh;q=0.9,en;q=0.8',
        },
      });
      if (!res || !res.ok) {
        return [];
      }

      const items = (await res.json()) as Array<{
        name?: string;
        display_name?: string;
        lat: string;
        lon: string;
        address?: Record<string, string>;
      }>;

      const results: PlaceSearchResult[] = items.map((item) => {
        const addr = item.address ?? {};
        const firstSegment = (item.display_name || '').split(',')[0]?.trim();
        return {
          title: item.name || firstSegment || q,
          displayName: item.display_name || q,
          coordinates: { lat: Number(item.lat), lng: Number(item.lon) },
          countryCode: (addr.country_code || '').toUpperCase(),
          countryName: addr.country || '',
          cityName:
            addr.city ||
            addr.town ||
            addr.county ||
            addr.state ||
            addr.village ||
            '',
        };
      });

      this.searchCache.set(q, results);
      return results;
    } catch {
      return [];
    }
  }
}
