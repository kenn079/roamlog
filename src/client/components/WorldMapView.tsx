import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Tent, LocateFixed, Globe, Play } from 'lucide-react';
import { PolaroidGalleryView } from './PolaroidGalleryView';
import { JourneyReplayOverlay } from './JourneyReplayOverlay';
import type { Theme } from '../lib/theme';
import type { Coordinates, Footprint, IlluminationMode, Wish, Trail } from '../../shared/types';
import { generateFogMaskGeoJSON, getFogLayerStyle, generateFlightArcsGeoJSON, generateTrailsGeoJSON } from './FogLayer';
import { extractFlightArcsFromFootprints } from '../lib/flightArcs';
import { clusterFootprints, getClusterSignature } from '../lib/markerClusters';
import {
  buildReplayRouteGeoJSON,
  computeReplayStepTiming,
  interpolateReplayCameraZoom,
  sortFootprintsChronologically,
  type ReplaySpeed,
} from '../lib/journeyReplay';
import {
  fetchCityBoundary,
  getCachedCityBoundaries,
  getCityBoundaryKey,
  type CityBoundaryGeometry,
} from '../lib/cityBoundaries';

export interface WorldMapViewProps {
  footprints: Footprint[];
  fogFootprints?: Footprint[];
  wishes?: Wish[];
  visitedCountryCodes: string[];
  routeCoordinates?: Coordinates[];
  theme?: Theme;
  illuminationMode?: IlluminationMode;
  onSelectFootprint: (footprint: Footprint) => void;
  onSelectFootprintCluster?: (footprints: Footprint[]) => void;
  onSelectWish?: (wish: Wish) => void;
  onDeleteFootprint?: (id: string) => void;
  onMapClick?: (coords: Coordinates) => void;
  onReplayActiveChange?: (active: boolean) => void;
  trails?: Trail[];
  fogEnabled?: boolean;
  showGallery?: boolean;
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
    const rawName = (fp.cityName || fp.countryName || fp.title || '').split(';')[0].trim();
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

export function buildCitiesGeoJson(
  cities: VisitedCityGroup[],
  cityBoundaries?: Record<string, CityBoundaryGeometry>,
  options?: { fallbackToCircle?: boolean }
) {
  const fallbackToCircle = options?.fallbackToCircle ?? true;
  const features: any[] = [];
  for (const c of cities) {
    const key = getCityBoundaryKey(c.name, c.countryCode);
    const boundaryGeom = cityBoundaries?.[key];
    const hasBoundary = Boolean(boundaryGeom);

    if (boundaryGeom) {
      features.push({
        type: 'Feature',
        properties: {
          type: 'polygon',
          hasBoundary: true,
          cityName: c.name,
          countryCode: c.countryCode,
          count: c.footprintCount,
        },
        geometry: boundaryGeom,
      });
    } else if (fallbackToCircle) {
      features.push({
        type: 'Feature',
        properties: {
          type: 'polygon',
          hasBoundary: false,
          cityName: c.name,
          countryCode: c.countryCode,
          count: c.footprintCount,
        },
        geometry: {
          type: 'Polygon',
          coordinates: [createGeoCircle(c.center, 25)],
        },
      });
    }

    features.push({
      type: 'Feature',
      properties: {
        type: 'point',
        hasBoundary,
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
  onSelectFootprint: (footprint: Footprint) => void,
  clusterFootprints?: Footprint[],
  onSelectFootprintCluster?: (footprints: Footprint[]) => void
): HTMLButtonElement {
  const stack = clusterFootprints && clusterFootprints.length > 0 ? clusterFootprints : [fp];
  const stackCount = stack.length;

  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'group relative flex flex-col items-center focus:outline-none cursor-pointer';
  el.title =
    stackCount > 1 ? `${fp.title}（共 ${stackCount} 張拍立得，點擊左右滑動瀏覽）` : fp.title;

  const stackWrapper = document.createElement('div');
  stackWrapper.className = 'map-polaroid-marker relative flex flex-col items-center';

  if (stackCount > 2) {
    const backCard2 = document.createElement('div');
    backCard2.setAttribute('aria-hidden', 'true');
    backCard2.className =
      'absolute inset-0 w-8 h-9 rounded-xs polaroid border border-line/80 shadow-xs pointer-events-none';
    backCard2.style.transform = 'translate(3px, -2px) rotate(7deg)';
    stackWrapper.appendChild(backCard2);
  }

  if (stackCount > 1) {
    const backCard1 = document.createElement('div');
    backCard1.setAttribute('aria-hidden', 'true');
    backCard1.className =
      'absolute inset-0 w-8 h-9 rounded-xs polaroid border border-line/90 shadow-xs pointer-events-none';
    backCard1.style.transform = 'translate(-2.5px, -1.5px) rotate(-6deg)';
    stackWrapper.appendChild(backCard1);
  }

  const card = document.createElement('div');
  card.className =
    'relative z-10 w-8 h-9 rounded-xs polaroid p-0.5 border border-line flex flex-col items-center justify-between overflow-hidden shadow-xs';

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

  stackWrapper.appendChild(card);

  if (stackCount > 1) {
    const badge = document.createElement('span');
    badge.dataset.testid = 'map-cluster-badge';
    badge.className =
      'absolute -top-1.5 -right-1.5 z-20 min-w-[15px] h-[15px] px-1 rounded-full bg-accent text-on-accent text-[8px] font-extrabold leading-none flex items-center justify-center shadow-xs border border-paper';
    badge.textContent = String(stackCount);
    stackWrapper.appendChild(badge);
  }

  const pinTip = document.createElement('div');
  pinTip.className = 'relative z-10 w-1.5 h-1.5 bg-accent rotate-45 -mt-0.5 shadow-xs';
  stackWrapper.appendChild(pinTip);

  el.appendChild(stackWrapper);

  el.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (stackCount > 1 && onSelectFootprintCluster) {
      onSelectFootprintCluster(stack);
    } else {
      onSelectFootprint(fp);
    }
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
  onSelectFootprintCluster,
  onSelectWish,
  onDeleteFootprint,
  onMapClick,
  onReplayActiveChange,
  trails = [],
  fogEnabled = true,
  showGallery = true,
}: WorldMapViewProps): React.ReactElement {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const footprintMarkersRef = useRef<maplibregl.Marker[]>([]);
  const wishMarkersRef = useRef<maplibregl.Marker[]>([]);
  const lastClusterSigRef = useRef<string>('');
  const onSelectFootprintRef = useRef(onSelectFootprint);
  onSelectFootprintRef.current = onSelectFootprint;
  const onSelectFootprintClusterRef = useRef(onSelectFootprintCluster);
  onSelectFootprintClusterRef.current = onSelectFootprintCluster;
  const onMapClickRef = useRef(onMapClick);
  onMapClickRef.current = onMapClick;
  const onSelectWishRef = useRef(onSelectWish);
  onSelectWishRef.current = onSelectWish;
  const onReplayActiveChangeRef = useRef(onReplayActiveChange);
  onReplayActiveChangeRef.current = onReplayActiveChange;

  const [mapReady, setMapReady] = useState(false);
  const [webglError, setWebglError] = useState(false);
  const [cityBoundaries, setCityBoundaries] = useState<Record<string, CityBoundaryGeometry>>(() =>
    getCachedCityBoundaries()
  );
  const cityBoundariesRef = useRef(cityBoundaries);
  cityBoundariesRef.current = cityBoundaries;

  // Journey Replay State
  const replayStops = useMemo(() => sortFootprintsChronologically(footprints), [footprints]);
  const [replayActive, setReplayActive] = useState(false);
  const replayActiveRef = useRef(replayActive);
  replayActiveRef.current = replayActive;
  const [replayIndex, setReplayIndex] = useState(0);
  const [replayArrivedIndex, setReplayArrivedIndex] = useState(0);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replayFinished, setReplayFinished] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState<ReplaySpeed>(1);
  const [replayStepSeq, setReplayStepSeq] = useState(0);

  const activeFootprints = useMemo(
    () => (replayActive ? replayStops.slice(0, replayArrivedIndex + 1) : footprints),
    [replayActive, replayStops, replayArrivedIndex, footprints]
  );
  const activeFogFootprints = useMemo(
    () => (replayActive ? activeFootprints : fogFootprints ?? footprints),
    [replayActive, activeFootprints, fogFootprints, footprints]
  );
  const activeVisitedCountryCodes = useMemo(
    () =>
      replayActive
        ? Array.from(
            new Set(
              activeFootprints
                .map((fp) => fp.countryCode?.trim().toUpperCase())
                .filter((code): code is string => Boolean(code))
            )
          )
        : visitedCountryCodes,
    [replayActive, activeFootprints, visitedCountryCodes]
  );

  const footprintsRef = useRef(activeFootprints);
  footprintsRef.current = activeFootprints;

  const footprintsIdentityKey = useMemo(
    () => footprints.map((f) => f.id).join(','),
    [footprints]
  );
  const prevFootprintsIdentityRef = useRef(footprintsIdentityKey);

  const handleExitReplay = useCallback(() => {
    setReplayActive(false);
    setReplayPlaying(false);
    setReplayFinished(false);
    setReplayIndex(0);
    setReplayArrivedIndex(0);
    onReplayActiveChangeRef.current?.(false);
  }, []);

  const handleStartReplay = useCallback(() => {
    if (replayStops.length < 2) return;
    setReplayActive(true);
    setReplayIndex(0);
    setReplayArrivedIndex(0);
    setReplayPlaying(true);
    setReplayFinished(false);
    setReplayStepSeq((s) => s + 1);
    onReplayActiveChangeRef.current?.(true);
  }, [replayStops.length]);

  // Exit replay cleanly if external filter changes the underlying footprint list
  useEffect(() => {
    if (prevFootprintsIdentityRef.current !== footprintsIdentityKey) {
      prevFootprintsIdentityRef.current = footprintsIdentityKey;
      if (replayActive) {
        handleExitReplay();
      }
    }
  }, [footprintsIdentityKey, replayActive, handleExitReplay]);

  // Ensure parent dock visibility is restored on unmount
  useEffect(() => {
    return () => {
      onReplayActiveChangeRef.current?.(false);
    };
  }, []);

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

          // ── 3. Visited Cities Illumination Layer (Full Administrative Boundaries, ABOVE fog mask) ──
          const initialCitiesGeoJson = buildCitiesGeoJson(
            groupFootprintsByCity(footprints),
            cityBoundariesRef.current,
            { fallbackToCircle: false }
          );
          map.addSource('visited-cities', {
            type: 'geojson',
            data: initialCitiesGeoJson as any,
          });

          map.addLayer({
            id: 'visited-cities-glow',
            type: 'circle',
            source: 'visited-cities',
            filter: ['all', ['==', 'type', 'point'], ['!=', 'hasBoundary', true]],
            layout: {
              visibility: illuminationMode === 'city' ? 'visible' : 'none',
            },
            paint: {
              'circle-radius': [
                'interpolate',
                ['linear'],
                ['zoom'],
                1,
                6,
                5,
                10,
                10,
                16,
              ],
              'circle-color': theme === 'dark' ? '#fbbf24' : '#f97316',
              'circle-opacity': 0.35,
              'circle-blur': 0.5,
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
              'fill-color': theme === 'dark' ? '#f59e0b' : '#f97316',
              'fill-opacity': theme === 'dark' ? 0.17 : 0.2,
            },
          });

          map.addLayer({
            id: 'visited-cities-outline-glow',
            type: 'line',
            source: 'visited-cities',
            filter: ['==', 'type', 'polygon'],
            layout: {
              visibility: illuminationMode === 'city' ? 'visible' : 'none',
              'line-join': 'round',
              'line-cap': 'round',
            },
            paint: {
              'line-color': theme === 'dark' ? '#f59e0b' : '#f97316',
              'line-width': 7,
              'line-blur': 5,
              'line-opacity': theme === 'dark' ? 0.45 : 0.35,
            },
          });

          map.addLayer({
            id: 'visited-cities-outline',
            type: 'line',
            source: 'visited-cities',
            filter: ['==', 'type', 'polygon'],
            layout: {
              visibility: illuminationMode === 'city' ? 'visible' : 'none',
              'line-join': 'round',
              'line-cap': 'round',
            },
            paint: {
              'line-color': theme === 'dark' ? '#fcd34d' : '#ea580c',
              'line-width': 1.15,
              'line-opacity': theme === 'dark' ? 0.85 : 0.78,
            },
          });

          map.addLayer({
            id: 'visited-cities-label',
            type: 'symbol',
            source: 'visited-cities',
            filter: ['==', 'type', 'point'],
            minzoom: 5.5,
            layout: {
              visibility: illuminationMode === 'city' ? 'visible' : 'none',
              'text-field': ['get', 'cityName'],
              'text-size': 10.5,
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

          // ── 7. Journey Replay Progressive Route & Head Layers ──
          map.addSource('replay-route', {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          });
          map.addLayer({
            id: 'replay-route-glow',
            type: 'line',
            source: 'replay-route',
            layout: { visibility: 'none', 'line-join': 'round', 'line-cap': 'round' },
            paint: {
              'line-color': '#f97316',
              'line-width': 7,
              'line-blur': 5,
              'line-opacity': 0.45,
            },
          });
          map.addLayer({
            id: 'replay-route-line',
            type: 'line',
            source: 'replay-route',
            layout: { visibility: 'none', 'line-join': 'round', 'line-cap': 'round' },
            paint: {
              'line-color': theme === 'dark' ? '#fde68a' : '#f97316',
              'line-width': 2.6,
              'line-opacity': 0.95,
            },
          });

          map.addSource('replay-head', {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          });
          map.addLayer({
            id: 'replay-head-dot',
            type: 'circle',
            source: 'replay-head',
            layout: { visibility: 'none' },
            paint: {
              'circle-radius': 6,
              'circle-color': '#ffffff',
              'circle-stroke-color': '#f97316',
              'circle-stroke-width': 3,
            },
          });
        } catch {
          // Continue even if external GeoJSON fails
        }

        setMapReady(true);
      });

      map.on('click', (e) => {
        if (replayActiveRef.current) return;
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
          theme === 'dark' ? '#fbbf24' : '#f97316'
        );
      }
      if (map.getLayer('visited-cities-fill')) {
        map.setPaintProperty(
          'visited-cities-fill',
          'fill-color',
          theme === 'dark' ? '#f59e0b' : '#f97316'
        );
        map.setPaintProperty(
          'visited-cities-fill',
          'fill-opacity',
          theme === 'dark' ? 0.17 : 0.2
        );
      }
      if (map.getLayer('visited-cities-outline-glow')) {
        map.setPaintProperty(
          'visited-cities-outline-glow',
          'line-color',
          theme === 'dark' ? '#f59e0b' : '#f97316'
        );
        map.setPaintProperty(
          'visited-cities-outline-glow',
          'line-opacity',
          theme === 'dark' ? 0.45 : 0.35
        );
      }
      if (map.getLayer('visited-cities-outline')) {
        map.setPaintProperty(
          'visited-cities-outline',
          'line-color',
          theme === 'dark' ? '#fcd34d' : '#ea580c'
        );
        map.setPaintProperty(
          'visited-cities-outline',
          'line-opacity',
          theme === 'dark' ? 0.85 : 0.78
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
      if (map.getLayer('replay-route-line')) {
        map.setPaintProperty(
          'replay-route-line',
          'line-color',
          theme === 'dark' ? '#fde68a' : '#f97316'
        );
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
      if (map.getLayer('visited-cities-outline-glow')) {
        map.setLayoutProperty(
          'visited-cities-outline-glow',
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

  // Fetch real administrative boundary polygons for visited cities (cached in localStorage)
  useEffect(() => {
    const isMockedMap = Boolean((maplibregl.Map as unknown as { mock?: unknown })?.mock);
    if (isMockedMap || webglError || typeof fetch !== 'function') return;

    const allCities = groupFootprintsByCity([...(fogFootprints ?? []), ...footprints]);
    const uncached = allCities.filter((c) => {
      const key = getCityBoundaryKey(c.name, c.countryCode);
      return !cityBoundariesRef.current[key];
    });
    if (uncached.length === 0) return;

    let cancelled = false;

    (async () => {
      for (let i = 0; i < uncached.length; i++) {
        if (cancelled) return;
        const c = uncached[i];
        const key = getCityBoundaryKey(c.name, c.countryCode);
        const geom = await fetchCityBoundary({
          key,
          name: c.name,
          countryCode: c.countryCode,
          center: c.center,
        });
        if (!cancelled && geom) {
          setCityBoundaries((prev) => (prev[key] ? prev : { ...prev, [key]: geom }));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [footprints, fogFootprints, webglError]);

  // Update visited cities GeoJSON source when active footprints or loaded city boundaries change
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    try {
      const src = map.getSource('visited-cities') as maplibregl.GeoJSONSource | undefined;
      if (!src) return;
      const cityGroups = groupFootprintsByCity(activeFootprints);
      src.setData(
        buildCitiesGeoJson(cityGroups, cityBoundaries, { fallbackToCircle: false }) as any
      );
    } catch {
      // Ignore data update error
    }
  }, [activeFootprints, cityBoundaries, mapReady]);

  // Update illuminated country codes filter
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const activeCountryCodes = Array.from(
      new Set([
        ...activeVisitedCountryCodes.map((c) => c.toUpperCase()),
        ...activeFootprints.map((fp) => fp.countryCode?.trim().toUpperCase()).filter(Boolean),
      ])
    );
    const neFallbackNames: string[] = [];
    if (activeCountryCodes.includes('FR')) neFallbackNames.push('France');
    if (activeCountryCodes.includes('NO')) neFallbackNames.push('Norway');
    if (activeCountryCodes.includes('SO')) neFallbackNames.push('Somaliland');
    if (activeCountryCodes.includes('XK')) neFallbackNames.push('Kosovo');

    const codeTargets = activeCountryCodes.length ? activeCountryCodes : ['__NONE__'];
    const filterExpr: any =
      neFallbackNames.length > 0
        ? [
            'any',
            ['in', 'iso_a2', ...codeTargets],
            ['in', 'iso_a2_eh', ...codeTargets],
            ['in', 'wb_a2', ...codeTargets],
            ['in', 'name', ...neFallbackNames],
          ]
        : [
            'any',
            ['in', 'iso_a2', ...codeTargets],
            ['in', 'iso_a2_eh', ...codeTargets],
            ['in', 'wb_a2', ...codeTargets],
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
  }, [activeVisitedCountryCodes, activeFootprints, mapReady]);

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

  // Update user trails source independently so footprint edits/filters never re-upload 200k trail vertices
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    try {
      const trailsSrc = map.getSource('user-trails') as maplibregl.GeoJSONSource | undefined;
      if (trailsSrc?.setData) {
        trailsSrc.setData(generateTrailsGeoJSON(trails) as any);
      }
    } catch {
      // Ignore update errors before style ready
    }
  }, [trails, mapReady]);

  // Update flight arcs and fog mask data sources
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    try {
      const arcsSrc = map.getSource('flight-arcs') as maplibregl.GeoJSONSource | undefined;
      if (arcsSrc?.setData) {
        const arcs = extractFlightArcsFromFootprints(activeFootprints);
        arcsSrc.setData(generateFlightArcsGeoJSON(arcs) as any);
      }

      const fogSrc = map.getSource('fog-mask') as maplibregl.GeoJSONSource | undefined;
      if (fogSrc?.setData) {
        fogSrc.setData(generateFogMaskGeoJSON(activeFogFootprints, trails) as any);
      }
    } catch {
      // Ignore update errors before style ready
    }
  }, [activeFootprints, activeFogFootprints, trails, mapReady]);

  // Toggle static flight arcs vs progressive replay route layers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    try {
      if (map.getLayer('flight-arcs-line')) {
        map.setLayoutProperty('flight-arcs-line', 'visibility', replayActive ? 'none' : 'visible');
      }
      const replayVis = replayActive ? 'visible' : 'none';
      if (map.getLayer('replay-route-glow')) {
        map.setLayoutProperty('replay-route-glow', 'visibility', replayVis);
      }
      if (map.getLayer('replay-route-line')) {
        map.setLayoutProperty('replay-route-line', 'visibility', replayVis);
      }
      if (map.getLayer('replay-head-dot')) {
        map.setLayoutProperty('replay-head-dot', 'visibility', replayVis);
      }
      if (!replayActive) {
        const routeSrc = map.getSource('replay-route') as maplibregl.GeoJSONSource | undefined;
        routeSrc?.setData?.({ type: 'FeatureCollection', features: [] } as any);
        const headSrc = map.getSource('replay-head') as maplibregl.GeoJSONSource | undefined;
        headSrc?.setData?.({ type: 'FeatureCollection', features: [] } as any);
      }
    } catch {
      // Ignore layer visibility errors before ready
    }
  }, [replayActive, mapReady]);

  // Journey Replay camera-locked-to-dot flight + 60fps progressive arc animation + dwell timer
  useEffect(() => {
    if (!replayActive || replayStops.length === 0) return;

    const targetStop = replayStops[replayIndex];
    if (!targetStop) return;
    const prevStop = replayIndex > 0 ? replayStops[replayIndex - 1] : null;
    const timing = computeReplayStepTiming(
      prevStop ? prevStop.coordinates : null,
      targetStop.coordinates,
      replaySpeed
    );

    const map = mapRef.current;
    const updateReplaySources = (progress: number): [number, number] => {
      const { route, head } = buildReplayRouteGeoJSON(replayStops, replayIndex, progress);
      if (map && mapReady) {
        try {
          const routeSrc = map.getSource('replay-route') as maplibregl.GeoJSONSource | undefined;
          routeSrc?.setData?.(route as any);
          const headSrc = map.getSource('replay-head') as maplibregl.GeoJSONSource | undefined;
          headSrc?.setData?.(head as any);
        } catch {
          // Ignore transient style errors
        }
      }
      const pt = (head.features[0]?.geometry as GeoJSON.Point | undefined)?.coordinates;
      return pt ? [pt[0], pt[1]] : [targetStop.coordinates.lng, targetStop.coordinates.lat];
    };

    if (!replayPlaying) {
      setReplayArrivedIndex(replayIndex);
      updateReplaySources(1);
      if (map && typeof map.flyTo === 'function') {
        map.flyTo({
          center: [targetStop.coordinates.lng, targetStop.coordinates.lat],
          zoom: timing.targetZoom,
          duration: 750,
        });
      }
      return;
    }

    // Stop 0: smoothly fly from current world view to the starting city
    if (replayIndex === 0) {
      setReplayArrivedIndex(0);
      updateReplaySources(1);
      if (map && typeof map.flyTo === 'function') {
        map.flyTo({
          center: [targetStop.coordinates.lng, targetStop.coordinates.lat],
          zoom: timing.targetZoom,
          curve: timing.curve,
          duration: timing.flightDurationMs,
        });
      }
      let cancelled = false;
      const timer = window.setTimeout(() => {
        if (cancelled) return;
        if (replayStops.length > 1) {
          setReplayIndex(1);
        } else {
          setReplayPlaying(false);
          setReplayFinished(true);
        }
      }, timing.flightDurationMs + timing.dwellDurationMs);
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
      };
    }

    // Stops 1..N-1: lock camera directly onto the glowing dot on every frame as it travels along the arc
    let cancelled = false;
    let rafId: number | null = null;
    let dwellTimer: number | null = null;
    const startMs = performance.now();
    const startZoom =
      map && typeof map.getZoom === 'function' ? map.getZoom() : timing.targetZoom;

    // Stop any previous inertia animation before frame-locked tracking begins
    if (map && typeof map.stop === 'function') {
      map.stop();
    }

    const stepFrame = (now: number) => {
      if (cancelled) return;
      const raw = timing.flightDurationMs > 0 ? (now - startMs) / timing.flightDurationMs : 1;
      const clamped = Math.max(0, Math.min(1, raw));
      // Smooth sine ease-in-out so departure, cruise, and touchdown feel calm and steady
      const eased = 0.5 - 0.5 * Math.cos(Math.PI * clamped);

      const headCoords = updateReplaySources(eased);

      if (map && typeof map.jumpTo === 'function') {
        const frameZoom = interpolateReplayCameraZoom(
          startZoom,
          timing.targetZoom,
          timing.cruiseZoom,
          eased
        );
        map.jumpTo({
          center: headCoords,
          zoom: frameZoom,
        });
      }

      if (clamped < 1) {
        rafId = window.requestAnimationFrame(stepFrame);
      } else {
        // Touchdown! Illuminate the destination city and pin right as the dot arrives
        setReplayArrivedIndex(replayIndex);
        dwellTimer = window.setTimeout(() => {
          if (cancelled) return;
          if (replayIndex < replayStops.length - 1) {
            setReplayIndex((idx) => idx + 1);
          } else {
            setReplayPlaying(false);
            setReplayFinished(true);
          }
        }, timing.dwellDurationMs);
      }
    };

    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      rafId = window.requestAnimationFrame(stepFrame);
    } else {
      updateReplaySources(1);
      setReplayArrivedIndex(replayIndex);
    }

    return () => {
      cancelled = true;
      if (rafId !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(rafId);
      }
      if (dwellTimer !== null && typeof window !== 'undefined') {
        window.clearTimeout(dwellTimer);
      }
    };
  }, [replayActive, replayIndex, replayPlaying, replaySpeed, replayStepSeq, replayStops, mapReady]);

  // Update Polaroid markers dynamically based on map zoom (auto-cluster overlapping/nearby pins)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const renderFootprintClusters = (force: boolean) => {
      const zoom = typeof map.getZoom === 'function' ? map.getZoom() : 2.3;
      const clusters = clusterFootprints(footprintsRef.current, zoom);
      const sig = getClusterSignature(clusters);
      if (!force && sig === lastClusterSigRef.current) return;
      lastClusterSigRef.current = sig;

      footprintMarkersRef.current.forEach((m) => m.remove());
      footprintMarkersRef.current = [];

      clusters.forEach((cluster) => {
        const el = createFootprintMarkerElement(
          cluster.primary,
          onSelectFootprintRef.current,
          cluster.footprints,
          onSelectFootprintClusterRef.current
        );
        const marker = new maplibregl.Marker({ element: el })
          .setLngLat([cluster.coordinates.lng, cluster.coordinates.lat])
          .addTo(map);
        footprintMarkersRef.current.push(marker);
      });
    };

    renderFootprintClusters(true);

    const handleZoomChange = () => renderFootprintClusters(false);
    if (typeof map.on === 'function') {
      map.on('zoom', handleZoomChange);
      map.on('zoomend', handleZoomChange);
    }

    return () => {
      if (typeof map.off === 'function') {
        map.off('zoom', handleZoomChange);
        map.off('zoomend', handleZoomChange);
      }
    };
  }, [activeFootprints, onSelectFootprint, onSelectFootprintCluster]);

  // Update Wish markers (uses stable onSelectWishRef so parent re-renders don't thrash DOM markers)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    wishMarkersRef.current.forEach((m) => m.remove());
    wishMarkersRef.current = [];

    if (wishes && onSelectWishRef.current) {
      wishes.forEach((w) => {
        if (w.fulfilledFootprintId) return;
        const el = createWishMarkerElement(w, (wish) => onSelectWishRef.current?.(wish));
        const marker = new maplibregl.Marker({ element: el })
          .setLngLat([w.coordinates.lng, w.coordinates.lat])
          .addTo(map);
        wishMarkersRef.current.push(marker);
      });
    }
  }, [wishes]);

  // Project lat/lng to percentage for the non-WebGL interactive fallback map
  function projectToPercent(coords: Coordinates): { x: number; y: number } {
    const x = ((coords.lng + 180) / 360) * 100;
    const y = ((90 - coords.lat) / 180) * 100;
    return {
      x: Math.max(2, Math.min(98, x)),
      y: Math.max(4, Math.min(96, y)),
    };
  }

  const uniqueCityGroups = groupFootprintsByCity(activeFootprints);

  return (
    <div className={`relative w-full flex-1 flex flex-col ${showGallery ? '' : 'min-h-0 h-full'}`}>
      <div
        className={`relative w-full rounded-2xl sm:rounded-3xl overflow-hidden border border-line shadow-soft ${
          showGallery ? 'h-[58vh] min-h-[380px] sm:h-[540px] lg:h-[580px]' : 'flex-1 min-h-0 h-full'
        }`}
      >
        <div className="absolute top-3 right-3 z-20 flex flex-col gap-1.5">
          {!webglError && (
            <>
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
            </>
          )}

          {!replayActive && replayStops.length >= 2 && (
            <button
              type="button"
              aria-label="開始旅程飛行回放"
              title="旅程飛行回放（依時間順序飛越足跡）"
              onClick={handleStartReplay}
              className="p-2 rounded-xl bg-surface/92 hover:bg-accent hover:text-on-accent border border-line text-accent shadow-xs backdrop-blur-xs transition cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
            </button>
          )}
        </div>
        {!webglError ? (
          <div
            ref={containerRef}
            style={{
              width: '100%',
              height: '100%',
              minHeight: showGallery ? '380px' : '0px',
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

          {/* Interactive Polaroid Pins on 2D Fallback Map (clustered so overlapping spots stay clickable) */}
          {clusterFootprints(activeFootprints, 1.5).map((cluster) => {
            const fp = cluster.primary;
            const stackCount = cluster.footprints.length;
            const pos = projectToPercent(cluster.coordinates);
            return (
              <button
                key={cluster.id}
                type="button"
                title={
                  stackCount > 1
                    ? `${fp.title}（共 ${stackCount} 張拍立得，點擊左右滑動瀏覽）`
                    : fp.title
                }
                onClick={(ev) => {
                  ev.stopPropagation();
                  if (stackCount > 1 && onSelectFootprintCluster) {
                    onSelectFootprintCluster(cluster.footprints);
                  } else {
                    onSelectFootprint(fp);
                  }
                }}
                style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
                className="absolute -translate-x-1/2 -translate-y-full group flex flex-col items-center cursor-pointer z-10"
              >
                <div className="map-polaroid-marker relative flex flex-col items-center">
                  {stackCount > 2 && (
                    <div
                      aria-hidden="true"
                      style={{ transform: 'translate(3px, -2px) rotate(7deg)' }}
                      className="absolute inset-0 w-8 h-9 rounded-xs polaroid border border-line/80 shadow-xs pointer-events-none"
                    />
                  )}
                  {stackCount > 1 && (
                    <div
                      aria-hidden="true"
                      style={{ transform: 'translate(-2.5px, -1.5px) rotate(-6deg)' }}
                      className="absolute inset-0 w-8 h-9 rounded-xs polaroid border border-line/90 shadow-xs pointer-events-none"
                    />
                  )}
                  <div className="relative z-10 w-8 h-9 rounded-xs polaroid p-0.5 border border-line flex flex-col items-center justify-between overflow-hidden shadow-xs">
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
                  {stackCount > 1 && (
                    <span
                      data-testid="map-cluster-badge"
                      className="absolute -top-1.5 -right-1.5 z-20 min-w-[15px] h-[15px] px-1 rounded-full bg-accent text-on-accent text-[8px] font-extrabold leading-none flex items-center justify-center shadow-xs border border-paper"
                    >
                      {stackCount}
                    </span>
                  )}
                  <div className="relative z-10 w-1.5 h-1.5 bg-accent rotate-45 -mt-0.5 shadow-xs" />
                </div>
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

        {/* Journey Replay Floating Mini-Polaroid + Transport Controls */}
        {replayActive && replayStops.length > 0 && (
          <JourneyReplayOverlay
            stops={replayStops}
            currentIndex={replayArrivedIndex}
            isPlaying={replayPlaying}
            isFinished={replayFinished}
            speed={replaySpeed}
            onTogglePlay={() => {
              if (replayFinished) {
                setReplayIndex(0);
                setReplayArrivedIndex(0);
                setReplayFinished(false);
                setReplayPlaying(true);
                setReplayStepSeq((s) => s + 1);
              } else {
                setReplayPlaying((p) => !p);
              }
            }}
            onPrev={() => {
              setReplayFinished(false);
              setReplayIndex((idx) => {
                const next = Math.max(0, idx - 1);
                setReplayArrivedIndex(next);
                return next;
              });
              setReplayStepSeq((s) => s + 1);
            }}
            onNext={() => {
              setReplayFinished(false);
              setReplayIndex((idx) => {
                const next = Math.min(replayStops.length - 1, idx + 1);
                setReplayArrivedIndex(next);
                return next;
              });
              setReplayStepSeq((s) => s + 1);
            }}
            onSeek={(nextIdx) => {
              setReplayFinished(false);
              const clamped = Math.max(0, Math.min(replayStops.length - 1, nextIdx));
              setReplayIndex(clamped);
              setReplayArrivedIndex(clamped);
              setReplayStepSeq((s) => s + 1);
            }}
            onCycleSpeed={() => {
              setReplaySpeed((prev) => (prev === 0.5 ? 1 : prev === 1 ? 1.5 : prev === 1.5 ? 2 : 0.5));
            }}
            onInspectStop={(fp) => {
              setReplayPlaying(false);
              onSelectFootprint(fp);
            }}
            onExit={handleExitReplay}
          />
        )}
    </div>

      {showGallery && (
        <div className="mt-5">
          <PolaroidGalleryView
            footprints={footprints}
            onSelectFootprint={onSelectFootprint}
            onDeleteFootprint={onDeleteFootprint}
            animateEntrance={false}
          />
        </div>
      )}
    </div>
  );
}
