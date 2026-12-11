import React, { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MapPin, Trash2, Tent, Search, ArrowUpDown, X, LocateFixed, Globe } from 'lucide-react';
import { EmptyCamp, tiltFor } from './CampDecor';
import type { Theme } from '../lib/theme';
import type { Coordinates, Footprint, IlluminationMode, Wish, Trail } from '../../shared/types';
import { generateFogMaskGeoJSON, getFogLayerStyle, generateFlightArcsGeoJSON, generateTrailsGeoJSON } from './FogLayer';
import { extractFlightArcsFromFootprints } from '../lib/flightArcs';

export interface WorldMapViewProps {
  footprints: Footprint[];
  fogFootprints?: Footprint[];
  wishes?: Wish[];
  visitedCountryCodes: string[];
  routeCoordinates?: Coordinates[];
  theme?: Theme;
  illuminationMode?: IlluminationMode;
  onSelectFootprint: (footprint: Footprint) => void;
  onSelectWish?: (wish: Wish) => void;
  onDeleteFootprint?: (id: string) => void;
  onMapClick?: (coords: Coordinates) => void;
  trails?: Trail[];
  fogEnabled?: boolean;
}

export interface VisitedCityGroup {
  name: string;
  countryCode: string;
  center: Coordinates;
  footprintCount: number;
}

export function createGeoCircle(
  center: Coordinates,
  radiusKm: number = 25,
  points: number = 32
): number[][] {
  const coords: number[][] = [];
  const kmPerLat = 111.32;
  const kmPerLng = 111.32 * Math.cos((center.lat * Math.PI) / 180);
  for (let i = 0; i <= points; i++) {
    const angle = (i * 2 * Math.PI) / points;
    const dx = radiusKm * Math.cos(angle);
    const dy = radiusKm * Math.sin(angle);
    const lat = center.lat + dy / kmPerLat;
    const lng = center.lng + dx / kmPerLng;
    coords.push([lng, lat]);
  }
  return coords;
}

export function groupFootprintsByCity(footprints: Footprint[]): VisitedCityGroup[] {
  const map = new Map<
    string,
    { name: string; countryCode: string; lats: number[]; lngs: number[] }
  >();

  for (const fp of footprints) {
    const rawName = (fp.cityName || fp.countryName || fp.title || '').trim();
    if (!rawName) continue;
    const key = `${(fp.countryCode || '').toUpperCase()}:${rawName.toLowerCase()}`;
    const existing = map.get(key);
    if (existing) {
      existing.lats.push(fp.coordinates.lat);
      existing.lngs.push(fp.coordinates.lng);
    } else {
      map.set(key, {
        name: rawName,
        countryCode: (fp.countryCode || '').toUpperCase(),
        lats: [fp.coordinates.lat],
        lngs: [fp.coordinates.lng],
      });
    }
  }

  const results: VisitedCityGroup[] = [];
  for (const item of map.values()) {
    const avgLat = item.lats.reduce((a, b) => a + b, 0) / item.lats.length;
    const avgLng = item.lngs.reduce((a, b) => a + b, 0) / item.lngs.length;
    results.push({
      name: item.name,
      countryCode: item.countryCode,
      center: { lat: avgLat, lng: avgLng },
      footprintCount: item.lats.length,
    });
  }
  return results;
}

export function buildCitiesGeoJson(cities: VisitedCityGroup[]) {
  const features: any[] = [];
  for (const c of cities) {
    features.push({
      type: 'Feature',
      properties: {
        type: 'polygon',
        cityName: c.name,
        countryCode: c.countryCode,
        count: c.footprintCount,
      },
      geometry: {
        type: 'Polygon',
        coordinates: [createGeoCircle(c.center, 25)],
      },
    });
    features.push({
      type: 'Feature',
      properties: {
        type: 'point',
        cityName: c.name,
        countryCode: c.countryCode,
        count: c.footprintCount,
      },
      geometry: {
        type: 'Point',
        coordinates: [c.center.lng, c.center.lat],
      },
    });
  }
  return {
    type: 'FeatureCollection',
    features,
  };
}

const COUNTRIES_GEOJSON_URL =
  'https://d2ad6b4ur7yvpq.cloudfront.net/naturalearth-3.3.0/ne_110m_admin_0_countries.geojson';

export function createFootprintMarkerElement(
  fp: Footprint,
  onSelectFootprint: (footprint: Footprint) => void
): HTMLButtonElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'group relative flex flex-col items-center focus:outline-none cursor-pointer';
  el.title = fp.title;

  const card = document.createElement('div');
  card.className =
    'map-polaroid-marker w-8 h-9 rounded-xs polaroid p-0.5 border border-line flex flex-col items-center justify-between overflow-hidden shadow-xs';

  const thumb = fp.photos[0]?.url;
  if (thumb) {
    const img = document.createElement('img');
    img.src = thumb;
    img.alt = fp.title;
    img.className = 'w-full h-5.5 object-cover rounded-[1px]';
    card.appendChild(img);
  } else {
    const placeholder = document.createElement('div');
    placeholder.className =
      'w-full h-5.5 bg-accent/15 text-accent flex items-center justify-center';
    placeholder.innerHTML =
      '<svg class="w-3 h-3 text-accent" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 20 10 4"/><path d="m5 20 9-16"/><path d="M2 20h20"/><path d="m14 14-3 6"/><path d="m10 14 3 6"/></svg>';
    card.appendChild(placeholder);
  }

  const label = document.createElement('span');
  label.className =
    'text-[7px] font-bold text-paper-ink truncate w-full text-center leading-none mt-0.5 px-0.5';
  label.textContent = fp.title;
  card.appendChild(label);

  const pinTip = document.createElement('div');
  pinTip.className = 'w-1.5 h-1.5 bg-accent rotate-45 -mt-0.5 shadow-xs';

  el.appendChild(card);
  el.appendChild(pinTip);

  el.addEventListener('click', (ev) => {
    ev.stopPropagation();
    onSelectFootprint(fp);
  });

  return el;
}

export function createWishMarkerElement(
  wish: Wish,
  onSelectWish: (wish: Wish) => void
): HTMLButtonElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'group relative flex flex-col items-center focus:outline-none cursor-pointer';
  el.title = `⭐ 想去心願：${wish.title}`;

  const pin = document.createElement('div');
  pin.className =
    'map-wish-marker px-1.5 py-0.5 rounded-full bg-surface border border-sun shadow-xs flex items-center gap-1';
  pin.style.boxShadow = '0 0 6px rgba(242, 181, 68, 0.45)';

  const star = document.createElement('span');
  star.className = 'text-[9px] leading-none';
  star.textContent = '★';
  star.style.color = 'var(--sun)';

  const label = document.createElement('span');
  label.className = 'text-[8px] font-bold text-ink max-w-[65px] truncate leading-tight';
  label.textContent = wish.title;

  pin.appendChild(star);
  pin.appendChild(label);

  const tip = document.createElement('div');
  tip.className = 'w-1 h-1 rotate-45 -mt-0.5';
  tip.style.backgroundColor = 'var(--sun)';

  el.appendChild(pin);
  el.appendChild(tip);

  el.addEventListener('click', (ev) => {
    ev.stopPropagation();
    onSelectWish(wish);
  });

  return el;
}

export function isWebGLSupported(): boolean {
  if (typeof window === 'undefined' || typeof WebGLRenderingContext === 'undefined') {
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      canvas.getContext('webgl2') ||
        canvas.getContext('webgl') ||
        canvas.getContext('experimental-webgl')
    );
  } catch {
    return false;
  }
}

export function WorldMapView({
  footprints,
  fogFootprints,
  wishes,
  visitedCountryCodes,
  routeCoordinates,
  theme = 'light',
  illuminationMode = 'city',
  onSelectFootprint,
  onSelectWish,
  onDeleteFootprint,
  onMapClick,
  trails = [],
  fogEnabled = true,
}: WorldMapViewProps): React.ReactElement {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const onMapClickRef = useRef(onMapClick);
  onMapClickRef.current = onMapClick;

  const [mapReady, setMapReady] = useState(false);
  const [webglError, setWebglError] = useState(false);
  const [gallerySearch, setGallerySearch] = useState('');
  const [gallerySort, setGallerySort] = useState<'visited-desc' | 'visited-asc' | 'rating-desc'>('visited-desc');
  const [confirmDeleteFpId, setConfirmDeleteFpId] = useState<string | null>(null);

  const displayedFootprints = useMemo(() => {
    const q = gallerySearch.trim().toLowerCase();
    const filtered = q
      ? footprints.filter((fp) => {
          const companionNames = (fp.companions || []).map((c) => c.name).join(' ');
          const haystack = `${fp.title} ${fp.cityName} ${fp.countryName} ${fp.countryCode} ${fp.note} ${companionNames}`.toLowerCase();
          return haystack.includes(q);
        })
      : footprints;

    return [...filtered].sort((a, b) => {
      if (gallerySort === 'visited-asc') {
        return a.visitedAt.localeCompare(b.visitedAt);
      }
      if (gallerySort === 'rating-desc') {
        return (b.rating ?? 0) - (a.rating ?? 0) || b.visitedAt.localeCompare(a.visitedAt);
      }
      return b.visitedAt.localeCompare(a.visitedAt);
    });
  }, [footprints, gallerySearch, gallerySort]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const isMockedMap = Boolean((maplibregl.Map as unknown as { mock?: unknown })?.mock);
    if (!isMockedMap && !isWebGLSupported()) {
      setWebglError(true);
      return;
    }

    let resizeObserver: ResizeObserver | null = null;

    try {
      const map = new maplibregl.Map({
        container: containerRef.current,
        style: {
          version: 8,
          sources: {
            'osm-standard': {
              type: 'raster',
              tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
              tileSize: 256,
              attribution: '&copy; OpenStreetMap contributors',
            },
            'arcgis-dark-base': {
              type: 'raster',
              tiles: [
                'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
              ],
              tileSize: 256,
              attribution: '&copy; Esri, HERE, Garmin, OpenStreetMap contributors',
            },
            'arcgis-dark-labels': {
              type: 'raster',
              tiles: [
                'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
              ],
              tileSize: 256,
            },
          },
          layers: [
            {
              id: 'osm-standard-layer',
              type: 'raster',
              source: 'osm-standard',
              minzoom: 0,
              maxzoom: 19,
              layout: {
                visibility: theme === 'light' ? 'visible' : 'none',
              },
            },
            {
              id: 'arcgis-dark-base-layer',
              type: 'raster',
              source: 'arcgis-dark-base',
              minzoom: 0,
              maxzoom: 16,
              layout: {
                visibility: theme === 'dark' ? 'visible' : 'none',
              },
            },
            {
              id: 'arcgis-dark-labels-layer',
              type: 'raster',
              source: 'arcgis-dark-labels',
              minzoom: 0,
              maxzoom: 16,
              layout: {
                visibility: theme === 'dark' ? 'visible' : 'none',
              },
            },
          ],
        },
        center: [121.5, 25.0],
        zoom: 2.3,
      });

      if (typeof map.addControl === 'function') {
        map.addControl(new maplibregl.NavigationControl(), 'bottom-right');
      }

      const updateZoomTier = () => {
        if (!containerRef.current || !map || typeof map.getZoom !== 'function') return;
        const z = map.getZoom();
        const tier = z < 3.8 ? 'far' : z < 7.5 ? 'mid' : 'near';
        if (containerRef.current.dataset.zoomTier !== tier) {
          containerRef.current.dataset.zoomTier = tier;
        }
      };

      map.on('zoom', updateZoomTier);
      map.on('load', updateZoomTier);
      if (containerRef.current) {
        containerRef.current.dataset.zoomTier = 'far';
      }

      if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
        resizeObserver = new ResizeObserver(() => {
          if (typeof map.resize === 'function') {
            map.resize();
          }
        });
        resizeObserver.observe(containerRef.current);
      }

      map.on('load', () => {
        if (typeof map.resize === 'function') {
          map.resize();
        }

        try {
          // ── 1. Fog of War Mask Layer (covers the unvisited/foggy world) ──
          const fogStyle = getFogLayerStyle(theme || 'light');
          map.addSource('fog-mask', {
            type: 'geojson',
            data: generateFogMaskGeoJSON(fogFootprints ?? footprints, trails) as any,
          });
          map.addLayer({
            id: 'fog-mask-fill',
            type: 'fill',
            source: 'fog-mask',
            layout: {
              visibility: fogEnabled ? 'visible' : 'none',
            },
            paint: {
              'fill-color': fogStyle.fillColor,
              'fill-opacity': fogStyle.fillOpacity,
            },
          });

          // ── 2. Visited Countries Illumination Layer (Renders ABOVE the fog mask so visited countries glow brightly!) ──
          map.addSource('visited-countries', {
            type: 'geojson',
            data: COUNTRIES_GEOJSON_URL,
          });

          const activeCodes = Array.from(
            new Set([
              ...visitedCountryCodes.map((c) => c.toUpperCase()),
              ...footprints.map((fp) => fp.countryCode?.trim().toUpperCase()).filter(Boolean),
            ])
          );
          const initialCodes = activeCodes.length ? activeCodes : ['__NONE__'];

          map.addLayer({
            id: 'visited-countries-fill',
            type: 'fill',
            source: 'visited-countries',
            layout: {
              visibility: illuminationMode === 'country' ? 'visible' : 'none',
            },
            paint: {
              'fill-color': theme === 'dark' ? '#f59e0b' : '#f97316',
              'fill-opacity': theme === 'dark' ? 0.45 : 0.38,
            },
            filter: ['in', 'iso_a2', ...initialCodes],
          });

          map.addLayer({
            id: 'visited-countries-outline',
            type: 'line',
            source: 'visited-countries',
            layout: {
              visibility: illuminationMode === 'country' ? 'visible' : 'none',
            },
            paint: {
              'line-color': theme === 'dark' ? '#fbbf24' : '#c2410c',
              'line-width': 2.2,
            },
            filter: ['in', 'iso_a2', ...initialCodes],
          });

          // ── 3. Visited Cities Illumination Layer (Renders ABOVE the fog mask) ──
          const initialCitiesGeoJson = buildCitiesGeoJson(groupFootprintsByCity(footprints));
          map.addSource('visited-cities', {
            type: 'geojson',
            data: initialCitiesGeoJson as any,
          });

          map.addLayer({
            id: 'visited-cities-glow',
            type: 'circle',
            source: 'visited-cities',
            filter: ['==', 'type', 'point'],
            layout: {
              visibility: illuminationMode === 'city' ? 'visible' : 'none',
            },
            paint: {
              'circle-radius': [
                'interpolate',
                ['linear'],
                ['zoom'],
                1,
                14,
                3,
                24,
                6,
                45,
                10,
                80,
              ],
              'circle-color': theme === 'dark' ? '#fbbf24' : '#ea580c',
              'circle-opacity': 0.42,
              'circle-blur': 0.6,
            },
          });

          map.addLayer({
            id: 'visited-cities-fill',
            type: 'fill',
            source: 'visited-cities',
            filter: ['==', 'type', 'polygon'],
            layout: {
              visibility: illuminationMode === 'city' ? 'visible' : 'none',
            },
            paint: {
              'fill-color': theme === 'dark' ? '#fbbf24' : '#ea580c',
              'fill-opacity': 0.35,
            },
          });

          map.addLayer({
            id: 'visited-cities-outline',
            type: 'line',
            source: 'visited-cities',
            filter: ['==', 'type', 'polygon'],
            layout: {
              visibility: illuminationMode === 'city' ? 'visible' : 'none',
            },
            paint: {
              'line-color': theme === 'dark' ? '#f59e0b' : '#c2410c',
              'line-width': 2,
              'line-dasharray': [3, 2],
            },
          });

          map.addLayer({
            id: 'visited-cities-label',
            type: 'symbol',
            source: 'visited-cities',
            filter: ['==', 'type', 'point'],
            layout: {
              visibility: illuminationMode === 'city' ? 'visible' : 'none',
              'text-field': ['get', 'cityName'],
              'text-size': 11,
              'text-offset': [0, 1.8],
              'text-anchor': 'top',
              'text-allow-overlap': false,
            },
            paint: {
              'text-color': theme === 'dark' ? '#fde68a' : '#431407',
              'text-halo-color': theme === 'dark' ? '#1e1b18' : '#ffffff',
              'text-halo-width': 1.8,
            },
          });

          // ── 4. Trip Route Layer ──
          map.addSource('trip-route', {
            type: 'geojson',
            data: {
              type: 'Feature',
              properties: {},
              geometry: {
                type: 'LineString',
                coordinates: [],
              },
            },
          });

          map.addLayer({
            id: 'trip-route-line',
            type: 'line',
            source: 'trip-route',
            layout: {
              'line-join': 'round',
              'line-cap': 'round',
            },
            paint: {
              'line-color': '#7a8b5c',
              'line-width': 3,
              'line-dasharray': [2, 2],
            },
          });

          // ── 5. User Trails Layer ──
          map.addSource('user-trails', {
            type: 'geojson',
            data: generateTrailsGeoJSON(trails) as any,
          });
          map.addLayer({
            id: 'user-trails-line',
            type: 'line',
            source: 'user-trails',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: {
              'line-color': '#10b981',
              'line-width': 2.5,
              'line-opacity': 0.85,
            },
          });

          // ── 6. Flight Arcs Layer ──
          const arcs = extractFlightArcsFromFootprints(footprints);
          map.addSource('flight-arcs', {
            type: 'geojson',
            data: generateFlightArcsGeoJSON(arcs) as any,
          });
          map.addLayer({
            id: 'flight-arcs-line',
            type: 'line',
            source: 'flight-arcs',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: {
              'line-color': '#f97316',
              'line-width': 2,
              'line-dasharray': [3, 2],
              'line-opacity': 0.9,
            },
          });
        } catch {
          // Continue even if external GeoJSON fails
        }

        setMapReady(true);
      });

      map.on('click', (e) => {
        const target = e.originalEvent?.target as HTMLElement | null;
        if (target?.closest?.('.maplibregl-marker')) {
          return;
        }
        if (onMapClickRef.current) {
          onMapClickRef.current({ lat: e.lngLat.lat, lng: e.lngLat.lng });
        }
      });

      map.on('error', () => {
        // Keep functioning even if external tiles are slow
      });

      mapRef.current = map;
    } catch {
      setWebglError(true);
    }

    return () => {
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  // Sync base map tiles and warm tint with the app-wide theme
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    try {
      if (map.getLayer('osm-standard-layer')) {
        map.setLayoutProperty(
          'osm-standard-layer',
          'visibility',
          theme === 'light' ? 'visible' : 'none'
        );
      }
      if (map.getLayer('arcgis-dark-base-layer')) {
        map.setLayoutProperty(
          'arcgis-dark-base-layer',
          'visibility',
          theme === 'dark' ? 'visible' : 'none'
        );
      }
      if (map.getLayer('arcgis-dark-labels-layer')) {
        map.setLayoutProperty(
          'arcgis-dark-labels-layer',
          'visibility',
          theme === 'dark' ? 'visible' : 'none'
        );
      }
      if (map.getLayer('visited-countries-fill')) {
        map.setPaintProperty(
          'visited-countries-fill',
          'fill-color',
          theme === 'dark' ? '#f59e0b' : '#f97316'
        );
        map.setPaintProperty(
          'visited-countries-fill',
          'fill-opacity',
          theme === 'dark' ? 0.45 : 0.38
        );
      }
      if (map.getLayer('visited-countries-outline')) {
        map.setPaintProperty(
          'visited-countries-outline',
          'line-color',
          theme === 'dark' ? '#fbbf24' : '#c2410c'
        );
      }
      if (map.getLayer('visited-cities-glow')) {
        map.setPaintProperty(
          'visited-cities-glow',
          'circle-color',
          theme === 'dark' ? '#fbbf24' : '#ea580c'
        );
      }
      if (map.getLayer('visited-cities-fill')) {
        map.setPaintProperty(
          'visited-cities-fill',
          'fill-color',
          theme === 'dark' ? '#fbbf24' : '#ea580c'
        );
      }
      if (map.getLayer('visited-cities-outline')) {
        map.setPaintProperty(
          'visited-cities-outline',
          'line-color',
          theme === 'dark' ? '#f59e0b' : '#c2410c'
        );
      }
      if (map.getLayer('visited-cities-label')) {
        map.setPaintProperty(
          'visited-cities-label',
          'text-color',
          theme === 'dark' ? '#fde68a' : '#431407'
        );
        map.setPaintProperty(
          'visited-cities-label',
          'text-halo-color',
          theme === 'dark' ? '#1e1b18' : '#ffffff'
        );
      }
      if (map.getLayer('fog-mask-fill')) {
        const fogStyle = getFogLayerStyle(theme || 'light');
        map.setPaintProperty('fog-mask-fill', 'fill-color', fogStyle.fillColor);
        map.setPaintProperty('fog-mask-fill', 'fill-opacity', fogStyle.fillOpacity);
      }
    } catch {
      // Ignore layout property error before style load
    }
  }, [theme, mapReady]);

  // Sync visibility between Country and City illumination modes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    try {
      const showCountry = illuminationMode === 'country';
      const showCity = illuminationMode === 'city';

      if (map.getLayer('visited-countries-fill')) {
        map.setLayoutProperty(
          'visited-countries-fill',
          'visibility',
          showCountry ? 'visible' : 'none'
        );
      }
      if (map.getLayer('visited-countries-outline')) {
        map.setLayoutProperty(
          'visited-countries-outline',
          'visibility',
          showCountry ? 'visible' : 'none'
        );
      }
      if (map.getLayer('visited-cities-glow')) {
        map.setLayoutProperty(
          'visited-cities-glow',
          'visibility',
          showCity ? 'visible' : 'none'
        );
      }
      if (map.getLayer('visited-cities-fill')) {
        map.setLayoutProperty(
          'visited-cities-fill',
          'visibility',
          showCity ? 'visible' : 'none'
        );
      }
      if (map.getLayer('visited-cities-outline')) {
        map.setLayoutProperty(
          'visited-cities-outline',
          'visibility',
          showCity ? 'visible' : 'none'
        );
      }
      if (map.getLayer('visited-cities-label')) {
        map.setLayoutProperty(
          'visited-cities-label',
          'visibility',
          showCity ? 'visible' : 'none'
        );
      }
    } catch {
      // Ignore visibility errors before style ready
    }
  }, [illuminationMode, mapReady]);

  // Update visited cities GeoJSON source when footprints change
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    try {
      const src = map.getSource('visited-cities') as maplibregl.GeoJSONSource | undefined;
      if (!src) return;
      const cityGroups = groupFootprintsByCity(footprints);
      src.setData(buildCitiesGeoJson(cityGroups) as any);
    } catch {
      // Ignore data update error
    }
  }, [footprints, mapReady]);

  // Update illuminated country codes filter
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const activeCountryCodes = Array.from(
      new Set([
        ...visitedCountryCodes.map((c) => c.toUpperCase()),
        ...footprints.map((fp) => fp.countryCode?.trim().toUpperCase()).filter(Boolean),
      ])
    );
    const filterExpr: any = [
      'in',
      'iso_a2',
      ...(activeCountryCodes.length ? activeCountryCodes : ['__NONE__']),
    ];
    try {
      if (map.getLayer('visited-countries-fill')) {
        map.setFilter('visited-countries-fill', filterExpr);
      }
      if (map.getLayer('visited-countries-outline')) {
        map.setFilter('visited-countries-outline', filterExpr);
      }
    } catch {
      // Ignore filter errors if layer not yet ready
    }
  }, [visitedCountryCodes, footprints, mapReady]);

  // Update trip route line and auto-focus bounds when routeCoordinates are active
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const coords = (routeCoordinates ?? []).map((c) => [c.lng, c.lat] as [number, number]);
    const src = map.getSource('trip-route') as maplibregl.GeoJSONSource | undefined;
    if (src?.setData) {
      src.setData({
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: coords,
        },
      });
    }

    if (coords.length >= 2 && typeof map.fitBounds === 'function') {
      let minLng = Infinity;
      let minLat = Infinity;
      let maxLng = -Infinity;
      let maxLat = -Infinity;
      for (const [lng, lat] of coords) {
        if (lng < minLng) minLng = lng;
        if (lat < minLat) minLat = lat;
        if (lng > maxLng) maxLng = lng;
        if (lat > maxLat) maxLat = lat;
      }
      if (minLng === maxLng && minLat === maxLat) {
        map.flyTo?.({ center: [minLng, minLat], zoom: 13.5, duration: 900 });
      } else {
        map.fitBounds(
          [
            [minLng, minLat],
            [maxLng, maxLat],
          ],
          { padding: 64, maxZoom: 13, duration: 900 }
        );
      }
    } else if (coords.length === 1 && typeof map.flyTo === 'function') {
      map.flyTo({ center: [coords[0][0], coords[0][1]], zoom: 13.5, duration: 900 });
    }
  }, [routeCoordinates, mapReady]);

  // Fog of war mask visibility
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    try {
      if (map.getLayer('fog-mask-fill')) {
        map.setLayoutProperty('fog-mask-fill', 'visibility', fogEnabled ? 'visible' : 'none');
      }
    } catch {
      // Ignore errors before style ready
    }
  }, [fogEnabled, mapReady]);

  // Update trails, flight arcs, and fog mask data sources
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    try {
      const trailsSrc = map.getSource('user-trails') as maplibregl.GeoJSONSource | undefined;
      if (trailsSrc?.setData) {
        trailsSrc.setData(generateTrailsGeoJSON(trails) as any);
      }

      const arcsSrc = map.getSource('flight-arcs') as maplibregl.GeoJSONSource | undefined;
      if (arcsSrc?.setData) {
        const arcs = extractFlightArcsFromFootprints(footprints);
        arcsSrc.setData(generateFlightArcsGeoJSON(arcs) as any);
      }

      const fogSrc = map.getSource('fog-mask') as maplibregl.GeoJSONSource | undefined;
      if (fogSrc?.setData) {
        fogSrc.setData(generateFogMaskGeoJSON(fogFootprints ?? footprints, trails) as any);
      }
    } catch {
      // Ignore update errors before style ready
    }
  }, [footprints, fogFootprints, trails, mapReady]);

  // Update Polaroid & Wish markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    footprints.forEach((fp) => {
      const el = createFootprintMarkerElement(fp, onSelectFootprint);
      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([fp.coordinates.lng, fp.coordinates.lat])
        .addTo(map);
      markersRef.current.push(marker);
    });

    if (wishes && onSelectWish) {
      wishes.forEach((w) => {
        if (w.fulfilledFootprintId) return;
        const el = createWishMarkerElement(w, onSelectWish);
        const marker = new maplibregl.Marker({ element: el })
          .setLngLat([w.coordinates.lng, w.coordinates.lat])
          .addTo(map);
        markersRef.current.push(marker);
      });
    }
  }, [footprints, wishes, onSelectFootprint, onSelectWish]);

  // Project lat/lng to percentage for the non-WebGL interactive fallback map
  function projectToPercent(coords: Coordinates): { x: number; y: number } {
    const x = ((coords.lng + 180) / 360) * 100;
    const y = ((90 - coords.lat) / 180) * 100;
    return {
      x: Math.max(2, Math.min(98, x)),
      y: Math.max(4, Math.min(96, y)),
    };
  }

  const uniqueCityGroups = groupFootprintsByCity(footprints);

  return (
    <div className="relative w-full flex-1 flex flex-col">
      <div className="relative w-full h-[58vh] min-h-[380px] sm:h-[540px] lg:h-[580px] rounded-2xl sm:rounded-3xl overflow-hidden border border-line shadow-soft">
        {!webglError && (
          <div className="absolute top-3 right-3 z-10 flex flex-col gap-1.5">
            <button
              type="button"
              aria-label="重置全球視野"
              title="重置全球視野"
              onClick={() => {
                mapRef.current?.flyTo?.({ center: [121.5, 25.0], zoom: 2.3, duration: 800 });
              }}
              className="p-2 rounded-xl bg-surface/90 hover:bg-surface border border-line text-ink-soft hover:text-accent shadow-xs backdrop-blur-xs transition cursor-pointer"
            >
              <Globe className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="定位目前位置"
              title="飛往目前 GPS 定位"
              onClick={() => {
                if (!navigator.geolocation) return;
                navigator.geolocation.getCurrentPosition((pos) => {
                  mapRef.current?.flyTo?.({
                    center: [pos.coords.longitude, pos.coords.latitude],
                    zoom: 12.5,
                    duration: 900,
                  });
                });
              }}
              className="p-2 rounded-xl bg-surface/90 hover:bg-surface border border-line text-ink-soft hover:text-moss shadow-xs backdrop-blur-xs transition cursor-pointer"
            >
              <LocateFixed className="w-4 h-4" />
            </button>
          </div>
        )}
        {!webglError ? (
          <div
            ref={containerRef}
            style={{
              width: '100%',
              height: '100%',
              minHeight: '380px',
              filter:
                theme === 'dark'
                  ? 'sepia(0.32) saturate(0.85) brightness(0.95)'
                  : 'sepia(0.12) saturate(0.92)',
            }}
            className="w-full h-full"
          />
        ) : (
          <div
            data-zoom-tier="far"
            onClick={(e) => {
              if (!onMapClick) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const width = rect.width || 1000;
              const height = rect.height || 500;
              const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / width));
              const relY = Math.max(0, Math.min(1, (e.clientY - rect.top) / height));
              const lng = Number((relX * 360 - 180).toFixed(4));
              const lat = Number((90 - relY * 180).toFixed(4));
              onMapClick({ lat, lng });
            }}
            className="relative w-full h-full bg-surface-2 overflow-hidden cursor-crosshair select-none"
          >
          {/* SVG World Map Fallback (Zero API Key & Zero WebGL Required) */}
          <svg
            viewBox="0 0 1000 500"
            className="w-full h-full object-cover"
            preserveAspectRatio="none"
          >
            <defs>
              <pattern id="grid" width="50" height="50" patternUnits="userSpaceOnUse">
                <path
                  d="M 50 0 L 0 0 0 50"
                  fill="none"
                  stroke="var(--line)"
                  strokeWidth="1"
                />
              </pattern>
            </defs>
            <rect width="1000" height="500" fill="var(--surface-2)" />
            <rect width="1000" height="500" fill="url(#grid)" />
            {/* Simplified Continents Silhouette in warm moss/earth tones */}
            <g
              fill="var(--moss-soft)"
              stroke="var(--moss)"
              strokeWidth="1.5"
              opacity={illuminationMode === 'country' ? 0.8 : 0.45}
            >
              <path d="M80,70 L260,60 L300,150 L230,240 L180,230 L110,150 Z" />
              <path d="M240,260 L330,280 L310,430 L260,460 L230,350 Z" />
              <path d="M440,70 L570,65 L590,155 L460,165 L435,120 Z" />
              <path d="M445,180 L585,185 L615,310 L545,410 L485,390 L440,260 Z" />
              <path d="M580,65 L880,75 L900,220 L770,275 L640,240 L590,160 Z" />
              <circle cx="838" cy="180" r="8" fill="var(--accent)" opacity="0.75" />
              <path d="M855,135 L878,145 L868,175 L848,165 Z" />
              <path d="M760,320 L880,320 L890,410 L770,415 Z" />
            </g>

            {/* City Illumination Halos on Fallback Map */}
            {illuminationMode === 'city' &&
              uniqueCityGroups.map((city) => {
                const pos = projectToPercent(city.center);
                return (
                  <g key={city.name}>
                    <circle
                      cx={`${pos.x * 10}`}
                      cy={`${pos.y * 5}`}
                      r="22"
                      fill="var(--accent)"
                      opacity="0.32"
                    />
                    <circle
                      cx={`${pos.x * 10}`}
                      cy={`${pos.y * 5}`}
                      r="22"
                      fill="none"
                      stroke="var(--accent)"
                      strokeWidth="1.5"
                      strokeDasharray="4,3"
                    />
                  </g>
                );
              })}
            {routeCoordinates && routeCoordinates.length > 1 && (
              <polyline
                fill="none"
                stroke="var(--accent)"
                strokeWidth="3"
                strokeDasharray="6,6"
                points={routeCoordinates
                  .map((c) => {
                    const x = ((c.lng + 180) / 360) * 1000;
                    const y = ((90 - c.lat) / 180) * 500;
                    return `${x},${y}`;
                  })
                  .join(' ')}
              />
            )}
          </svg>

          {/* Interactive Polaroid Pins on 2D Fallback Map */}
          {footprints.map((fp) => {
            const pos = projectToPercent(fp.coordinates);
            return (
              <button
                key={fp.id}
                type="button"
                onClick={(ev) => {
                  ev.stopPropagation();
                  onSelectFootprint(fp);
                }}
                style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
                className="absolute -translate-x-1/2 -translate-y-full group flex flex-col items-center cursor-pointer z-10"
              >
                <div className="map-polaroid-marker w-8 h-9 rounded-xs polaroid p-0.5 border border-line flex flex-col items-center justify-between overflow-hidden shadow-xs">
                  {fp.photos[0]?.url ? (
                    <img
                      src={fp.photos[0].url}
                      alt={fp.title}
                      className="w-full h-5.5 object-cover rounded-[1px]"
                    />
                  ) : (
                    <div className="w-full h-5.5 bg-accent/15 text-accent flex items-center justify-center">
                      <Tent className="w-3 h-3 text-accent" />
                    </div>
                  )}
                  <span className="text-[7px] font-bold text-paper-ink truncate w-full text-center leading-none mt-0.5 px-0.5">
                    {fp.title}
                  </span>
                </div>
                <div className="w-1.5 h-1.5 bg-accent rotate-45 -mt-0.5 shadow-xs" />
              </button>
            );
          })}

          {wishes && onSelectWish && wishes.filter((w) => !w.fulfilledFootprintId).map((w) => {
            const pos = projectToPercent(w.coordinates);
            return (
              <button
                key={w.id}
                type="button"
                onClick={(ev) => {
                  ev.stopPropagation();
                  onSelectWish(w);
                }}
                style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
                className="absolute -translate-x-1/2 -translate-y-full group flex flex-col items-center cursor-pointer z-10"
              >
                <div
                  className="map-wish-marker px-1.5 py-0.5 rounded-full bg-surface border border-sun shadow-xs flex items-center gap-1"
                  style={{ boxShadow: '0 0 6px rgba(242, 181, 68, 0.45)' }}
                >
                  <span className="text-[9px] leading-none" style={{ color: 'var(--sun)' }}>★</span>
                  <span className="text-[8px] font-bold text-ink max-w-[65px] truncate leading-tight">{w.title}</span>
                </div>
                <div className="w-1 h-1 rotate-45 -mt-0.5" style={{ backgroundColor: 'var(--sun)' }} />
              </button>
            );
          })}

          <div className="absolute bottom-2.5 left-2.5 right-2.5 sm:right-auto sm:bottom-3 sm:left-3 bg-surface/90 backdrop-blur-sm border border-line rounded-full px-3 py-1 sm:px-3.5 sm:py-1.5 text-[11px] sm:text-xs text-ink-soft text-center sm:text-left">
            點擊地圖任意位置即可新增踩點回憶
          </div>
        </div>
      )}
    </div>

      {/* Bottom Polaroid Strip for quick browsing on both mobile & desktop */}
      <div className="mt-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 mb-3 px-1">
          <div className="flex items-center gap-2">
            <h3 className="font-display text-sm font-semibold text-ink flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-accent" />
              已解鎖地標拍立得 ({displayedFootprints.length})
            </h3>
            <span className="text-xs text-ink-faint hidden md:inline">
              點擊卡片或地圖圖釘查看與編輯回憶
            </span>
          </div>

          {footprints.length > 0 && (
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <div className="relative flex items-center flex-1 sm:flex-none">
                <Search className="w-3.5 h-3.5 text-ink-faint absolute left-3 pointer-events-none" />
                <input
                  type="text"
                  value={gallerySearch}
                  onChange={(e) => setGallerySearch(e.target.value)}
                  placeholder="搜尋地標、城市、隨筆或旅伴..."
                  className="field pl-8 pr-7 py-1.5 text-xs w-full sm:w-60"
                />
                {gallerySearch && (
                  <button
                    type="button"
                    aria-label="清除搜尋"
                    onClick={() => setGallerySearch('')}
                    className="absolute right-2 text-ink-faint hover:text-ink cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1 sm:gap-1.5 bg-surface-2 border border-line rounded-full px-2.5 sm:px-3 py-1.5 text-xs shrink-0">
                <ArrowUpDown className="w-3.5 h-3.5 text-ink-soft shrink-0" />
                <select
                  aria-label="排序足跡"
                  value={gallerySort}
                  onChange={(e) => setGallerySort(e.target.value as any)}
                  className="bg-transparent text-ink font-semibold focus:outline-none cursor-pointer text-xs"
                >
                  <option value="visited-desc">最新造訪</option>
                  <option value="visited-asc">最早造訪</option>
                  <option value="rating-desc">最高評分</option>
                </select>
              </div>
            </div>
          )}
        </div>

        {footprints.length === 0 ? (
          <div className="panel p-8">
            <EmptyCamp message="尚未記錄符合條件的踩點足跡，點擊右上角「打卡踩點」或「舊照批次補登」點亮你的第一個地標吧！" />
          </div>
        ) : displayedFootprints.length === 0 ? (
          <div className="panel p-6 text-center text-xs text-ink-soft">
            找不到符合「{gallerySearch}」的足跡回憶，試試其他關鍵字吧！
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5 sm:gap-4">
            {displayedFootprints.map((fp) => {
              const deg = tiltFor(fp.id);
              const isConfirming = confirmDeleteFpId === fp.id;
              return (
                <div
                  key={fp.id}
                  onClick={() => onSelectFootprint(fp)}
                  style={{ transform: `rotate(${deg}deg)` }}
                  className="group relative polaroid p-2 pb-3.5 rounded-sm border border-line/70 hover:!rotate-0 hover:-translate-y-1 transition text-left flex flex-col cursor-pointer"
                >
                  {onDeleteFootprint &&
                    (isConfirming ? (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="absolute top-3 left-3 z-10 inline-flex items-center gap-1 bg-paper/95 border border-danger/40 rounded-full px-1.5 py-0.5 shadow-sm"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteFpId(null);
                            onDeleteFootprint(fp.id);
                          }}
                          className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-danger text-white cursor-pointer"
                        >
                          確定
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteFpId(null)}
                          className="px-1 py-0.5 text-[10px] font-semibold text-paper-ink/75 cursor-pointer"
                        >
                          取消
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        aria-label={`刪除 ${fp.title}`}
                        title="刪除此踩點足跡"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDeleteFpId(fp.id);
                        }}
                        className="absolute top-3.5 left-3.5 z-10 p-1.5 rounded-full bg-paper/90 text-paper-ink/70 hover:text-danger hover:bg-paper shadow-xs transition cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    ))}
                  <div className="aspect-[4/3] w-full bg-surface-2 rounded-xs overflow-hidden mb-2 relative">
                    {fp.photos[0] ? (
                      <img
                        src={fp.photos[0].url}
                        alt={fp.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-accent">
                        <Tent className="w-6 h-6 text-accent/60" />
                      </div>
                    )}
                    {fp.weather && (
                      <span className="absolute top-1.5 right-1.5 bg-paper/90 text-paper-ink text-[10px] font-medium px-1.5 py-0.5 rounded-full shadow-xs">
                        {fp.weather.icon} {fp.weather.tempC}°C
                      </span>
                    )}
                  </div>
                  <div className="font-display font-bold text-xs text-paper-ink truncate">
                    {fp.title}
                  </div>
                  <div className="text-[10px] text-paper-ink/65 truncate mt-0.5">
                    {fp.visitedAt.slice(0, 10)} · {fp.cityName || fp.countryCode || '已踩點'}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
