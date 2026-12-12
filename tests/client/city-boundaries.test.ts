// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('maplibre-gl', () => ({
  default: { Map: vi.fn(), Marker: vi.fn(), NavigationControl: vi.fn() },
}));
import {
  clearCityBoundaryCache,
  extractCityOuterRings,
  fetchCityBoundary,
  getCachedCityBoundaries,
  getCityBoundaryKey,
  pruneDistantIslands,
  type CityBoundaryGeometry,
} from '../../src/client/lib/cityBoundaries';
import { generateFogMaskGeoJSON } from '../../src/client/components/FogLayer';
import type { Footprint } from '../../src/shared/types';

const TAIPEI_POLY: CityBoundaryGeometry = {
  type: 'Polygon',
  coordinates: [
    [
      [121.45, 24.96],
      [121.66, 24.96],
      [121.66, 25.21],
      [121.45, 25.21],
      [121.45, 24.96],
    ],
  ],
};

const NEW_TAIPEI_POLY: CityBoundaryGeometry = {
  type: 'Polygon',
  coordinates: [
    [
      [121.28, 24.67],
      [122.0, 24.67],
      [122.0, 25.3],
      [121.28, 25.3],
      [121.28, 24.67],
    ],
  ],
};

describe('Full City Administrative Boundary Illumination', () => {
  beforeEach(() => {
    clearCityBoundaryCache();
  });

  it('fetches administrative city boundary polygon from Nominatim and caches it in localStorage', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        class: 'boundary',
        type: 'administrative',
        addresstype: 'city',
        lat: '25.033',
        lon: '121.565',
        boundingbox: ['24.96', '25.21', '121.45', '121.66'],
        geojson: TAIPEI_POLY,
      }),
    });

    const key = getCityBoundaryKey('台北市', 'TW');
    const geom = await fetchCityBoundary(
      { key, name: '台北市', countryCode: 'TW', center: { lat: 25.0339, lng: 121.5645 } },
      mockFetch as unknown as typeof fetch
    );

    expect(geom).toEqual(TAIPEI_POLY);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Second call uses cache and does not re-fetch
    const geom2 = await fetchCityBoundary(
      { key, name: '台北市', countryCode: 'TW', center: { lat: 25.0339, lng: 121.5645 } },
      mockFetch as unknown as typeof fetch
    );
    expect(geom2).toEqual(TAIPEI_POLY);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(getCachedCityBoundaries()[key]).toEqual(TAIPEI_POLY);
  });

  it('uses real city polygon instead of a circle in buildCitiesGeoJson when boundary is available', async () => {
    if (!window.URL.createObjectURL) {
      window.URL.createObjectURL = () => 'blob:mock';
    }
    const { buildCitiesGeoJson } = await import('../../src/client/components/WorldMapView');

    const key = getCityBoundaryKey('台北市', 'TW');
    const geo = buildCitiesGeoJson(
      [
        {
          name: '台北市',
          countryCode: 'TW',
          center: { lat: 25.0339, lng: 121.5645 },
          footprintCount: 2,
        },
        {
          name: '京都',
          countryCode: 'JP',
          center: { lat: 35.01, lng: 135.76 },
          footprintCount: 1,
        },
      ],
      { [key]: TAIPEI_POLY },
      { fallbackToCircle: false }
    );

    const polyFeatures = geo.features.filter((f: any) => f.properties.type === 'polygon');
    expect(polyFeatures).toHaveLength(1);
    expect(polyFeatures[0].properties.cityName).toBe('台北市');
    expect(polyFeatures[0].properties.hasBoundary).toBe(true);
    expect(polyFeatures[0].geometry).toEqual(TAIPEI_POLY);
  });

  it('prunes distant offshore islands from MultiPolygon cities and keeps FogLayer holes strictly non-overlapping', () => {
    const outerRings = extractCityOuterRings([TAIPEI_POLY, NEW_TAIPEI_POLY]);
    expect(outerRings).toHaveLength(1);
    expect(outerRings[0]).toEqual(NEW_TAIPEI_POLY.coordinates[0]);

    // MultiPolygon with mainland near center + distant ocean island ~1.0 deg away
    const tokyoWithIsland: CityBoundaryGeometry = {
      type: 'MultiPolygon',
      coordinates: [
        [
          [
            [139.5, 35.5],
            [139.9, 35.5],
            [139.9, 35.85],
            [139.5, 35.85],
            [139.5, 35.5],
          ],
        ],
        [
          [
            [139.3, 34.6],
            [139.5, 34.6],
            [139.5, 34.8],
            [139.3, 34.8],
            [139.3, 34.6],
          ],
        ],
      ],
    };
    const pruned = pruneDistantIslands(tokyoWithIsland, { lat: 35.71, lng: 139.81 });
    expect(pruned.type).toBe('Polygon');

    // Multiple nearby footprints in the same city must produce only 1 disjoint fog hole (no Earcut overlap)
    const fp1: Footprint = {
      id: 'fp-tp-1',
      title: '台北101',
      coordinates: { lat: 25.0339, lng: 121.5645 },
      countryCode: 'TW',
      countryName: '台灣',
      cityName: '台北市',
      visitedAt: '2026-01-01',
      photos: [],
      note: '',
      rating: 5,
      weather: null,
      companions: [],
      tripId: null,
      tripDayId: null,
      extensions: {},
      createdAt: '2026-01-01T00:00:00Z',
    };
    const fp2: Footprint = {
      ...fp1,
      id: 'fp-tp-2',
      title: '西門町',
      coordinates: { lat: 25.0422, lng: 121.5081 },
    };

    const fog = generateFogMaskGeoJSON([fp1, fp2], []);
    const coords = (fog.features[0].geometry as GeoJSON.Polygon).coordinates;
    // Outer world ring + 1 non-overlapping hole (instead of 2 intersecting holes)
    expect(coords).toHaveLength(2);
  });
});
