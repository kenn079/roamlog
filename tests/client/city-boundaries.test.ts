// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  clearCityBoundaryCache,
  extractCityOuterRings,
  fetchCityBoundary,
  getCachedCityBoundaries,
  getCityBoundaryKey,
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

  it('uses real city boundary rings in FogLayer and deduplicates nested rings (e.g. Taipei inside New Taipei)', () => {
    const outerRings = extractCityOuterRings([TAIPEI_POLY, NEW_TAIPEI_POLY]);
    // New Taipei encloses Taipei, so only New Taipei's outer ring should remain to avoid Earcut hole inversion
    expect(outerRings).toHaveLength(1);
    expect(outerRings[0]).toEqual(NEW_TAIPEI_POLY.coordinates[0]);

    const fp: Footprint = {
      id: 'fp-tp',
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

    const key = getCityBoundaryKey('台北市', 'TW');
    const fog = generateFogMaskGeoJSON([fp], [], {
      cityBoundaries: { [key]: TAIPEI_POLY },
    });

    const coords = (fog.features[0].geometry as GeoJSON.Polygon).coordinates;
    // Outer world ring + Taipei real polygon ring (NOT a 19-point circle)
    expect(coords).toHaveLength(2);
    expect(coords[1]).toEqual(TAIPEI_POLY.coordinates[0]);
  });
});
