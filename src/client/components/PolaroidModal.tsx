import React, { useEffect, useState } from 'react';
import {
  X,
  Trash2,
  MapPin,
  Calendar,
  Star,
  Users,
  Tent,
  Pencil,
  Check,
  ChevronLeft,
  ChevronRight,
  Camera,
  Search,
  RotateCw,
  Volume2,
  PenTool,
} from 'lucide-react';
import { api, isSafePhotoUrl } from '../lib/api';
import { compressImage } from '../lib/image';
import { findMatchingTripDay } from '../lib/tripDateMatch';
import {
  classifyPhotoAspectRatio,
  DEFAULT_PHOTO_FRAME_METRICS,
  type PhotoFrameMetrics,
} from '../lib/photoOrientation';
import {
  computeFlipDragAngle,
  computeSheenOpacity,
  getPolaroidBack,
  hasPolaroidBackContent,
  isBackFaceUp,
  mergePolaroidBackIntoExtensions,
  resolveFlipReleaseAngle,
} from '../lib/polaroidBack';
import { usePolaroidStyles } from '../lib/polaroidStyles';
import { PolaroidChinArt, PolaroidFrameOverlay, PolaroidTopDecor } from './PolaroidStyleDecor';
import { PolaroidBackFace } from './PolaroidBackFace';
import type {
  Companion,
  Coordinates,
  CreateFootprintInput,
  Footprint,
  PhotoItem,
  PolaroidBackExtension,
  Trip,
  WeatherInfo,
} from '../../shared/types';

export interface PolaroidModalProps {
  footprint: Footprint;
  stack?: Footprint[];
  onSelectStackFootprint?: (footprint: Footprint) => void;
  companions?: Companion[];
  trips?: Trip[];
  onClose: () => void;
  onDelete: (id: string) => void;
  onUpdate?: (id: string, patch: Partial<CreateFootprintInput>) => Promise<Footprint | void> | void;
}

export function PolaroidModal({
  footprint,
  stack,
  onSelectStackFootprint,
  companions = [],
  trips = [],
  onClose,
  onDelete,
  onUpdate,
}: PolaroidModalProps): React.ReactElement {
  const stackItems = React.useMemo(
    () => (stack && stack.length > 1 ? stack : [footprint]),
    [stack, footprint]
  );
  const isStacked = stackItems.length > 1;

  const [activeStackIndex, setActiveStackIndex] = useState(() => {
    const idx = stackItems.findIndex((f) => f.id === footprint.id);
    return idx >= 0 ? idx : 0;
  });

  useEffect(() => {
    const idx = stackItems.findIndex((f) => f.id === footprint.id);
    setActiveStackIndex(idx >= 0 ? idx : 0);
  }, [footprint.id, stackItems]);

  const activeFootprint = stackItems[activeStackIndex] ?? footprint;
  const { resolveStyleForFootprint } = usePolaroidStyles();
  const activePolaroidStyle = resolveStyleForFootprint(
    activeFootprint.id,
    activeFootprint.extensions?.polaroidStyle
  );

  const rotatorRef = React.useRef<HTMLDivElement | null>(null);
  const backdropPointerDownRef = React.useRef(false);
  const extensionsCacheRef = React.useRef<
    Map<string, { updatedAt: string; extensions: Record<string, unknown> }>
  >(new Map());
  const flipGestureRef = React.useRef<{
    source: 'pointer' | 'touch';
    startX: number;
    startY: number;
    startTime: number;
    locked: 'x' | 'y' | null;
  } | null>(null);
  const [baseFlipAngle, setBaseFlipAngle] = useState(0);
  const [liveFlipAngle, setLiveFlipAngle] = useState<number | null>(null);
  const [markerActive, setMarkerActive] = useState(false);
  const [backRecording, setBackRecording] = useState(false);

  // Sync per-footprint extensions cache from props so sequential/unmount back commits never clobber sibling fields
  for (const item of stackItems) {
    const propStamp = item.updatedAt || item.createdAt || '';
    const cached = extensionsCacheRef.current.get(item.id);
    if (!cached || (propStamp && propStamp > cached.updatedAt)) {
      extensionsCacheRef.current.set(item.id, {
        updatedAt: propStamp,
        extensions: item.extensions || {},
      });
    }
  }

  const [photoIndex, setPhotoIndex] = useState(0);
  const [photoMetricsMap, setPhotoMetricsMap] = useState<Record<string, PhotoFrameMetrics>>({});
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);

  const [editTitle, setEditTitle] = useState(activeFootprint.title);
  const [editVisitedAt, setEditVisitedAt] = useState(activeFootprint.visitedAt.slice(0, 10));
  const [editCoordinates, setEditCoordinates] = useState<Coordinates>(activeFootprint.coordinates);
  const [editCountryCode, setEditCountryCode] = useState(activeFootprint.countryCode);
  const [editCityName, setEditCityName] = useState(activeFootprint.cityName);
  const [editCountryName, setEditCountryName] = useState(activeFootprint.countryName);
  const [editWeather, setEditWeather] = useState<WeatherInfo | null>(activeFootprint.weather);
  const [locationChanged, setLocationChanged] = useState(false);
  const [locSearchQuery, setLocSearchQuery] = useState('');
  const [locSearching, setLocSearching] = useState(false);
  const [locSearchEmpty, setLocSearchEmpty] = useState(false);
  const [locSearchResults, setLocSearchResults] = useState<
    Array<{
      title: string;
      displayName: string;
      coordinates: Coordinates;
      countryCode: string;
      countryName: string;
      cityName: string;
    }>
  >([]);
  const [editNote, setEditNote] = useState(activeFootprint.note);
  const [editRating, setEditRating] = useState<number | null>(activeFootprint.rating);
  const [editPhotos, setEditPhotos] = useState<PhotoItem[]>(activeFootprint.photos);
  const [editCompanionIds, setEditCompanionIds] = useState<string[]>(
    activeFootprint.companions.map((c) => c.id)
  );
  const [editTripId, setEditTripId] = useState<string>(activeFootprint.tripId ?? '');
  const [editTripDayId, setEditTripDayId] = useState<string>(activeFootprint.tripDayId ?? '');

  function resetDraftFromFootprint(target: Footprint = activeFootprint) {
    setEditTitle(target.title);
    setEditVisitedAt(target.visitedAt.slice(0, 10));
    setEditCoordinates(target.coordinates);
    setEditCountryCode(target.countryCode);
    setEditCityName(target.cityName);
    setEditCountryName(target.countryName);
    setEditWeather(target.weather);
    setLocationChanged(false);
    setLocSearchQuery('');
    setLocSearching(false);
    setLocSearchEmpty(false);
    setLocSearchResults([]);
    setEditNote(target.note);
    setEditRating(target.rating);
    setEditPhotos(target.photos);
    setEditCompanionIds(target.companions.map((c) => c.id));
    setEditTripId(target.tripId ?? '');
    setEditTripDayId(target.tripDayId ?? '');
  }

  useEffect(() => {
    setPhotoIndex(0);
    setConfirmingDelete(false);
    setEditing(false);
    setBaseFlipAngle(0);
    setLiveFlipAngle(null);
    setMarkerActive(false);
    setBackRecording(false);
    flipGestureRef.current = null;
    resetDraftFromFootprint(activeFootprint);
  }, [activeFootprint.id]);

  useEffect(() => {
    if (editing) {
      setBaseFlipAngle(0);
      setLiveFlipAngle(null);
      setMarkerActive(false);
      flipGestureRef.current = null;
    }
  }, [editing]);

  const navigateStack = React.useCallback(
    (nextIndex: number) => {
      if (!isStacked || editing) return;
      const wrapped = ((nextIndex % stackItems.length) + stackItems.length) % stackItems.length;
      setActiveStackIndex(wrapped);
      const nextFp = stackItems[wrapped];
      if (nextFp) {
        onSelectStackFootprint?.(nextFp);
      }
    },
    [isStacked, editing, stackItems, onSelectStackFootprint]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (editing) return;
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft') {
        if (isStacked) {
          navigateStack(activeStackIndex - 1);
        } else if (activeFootprint.photos.length > 1) {
          setPhotoIndex(
            (i) => (i - 1 + activeFootprint.photos.length) % activeFootprint.photos.length
          );
        }
      } else if (e.key === 'ArrowRight') {
        if (isStacked) {
          navigateStack(activeStackIndex + 1);
        } else if (activeFootprint.photos.length > 1) {
          setPhotoIndex((i) => (i + 1) % activeFootprint.photos.length);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editing, isStacked, activeStackIndex, navigateStack, activeFootprint.photos.length, onClose]);

  const currentFlipAngle = liveFlipAngle ?? baseFlipAngle;
  const isFlippedToBack = isBackFaceUp(currentFlipAngle);
  const sheenOpacity = computeSheenOpacity(currentFlipAngle);
  const isDraggingFlip = liveFlipAngle !== null;
  const activeBackData = React.useMemo(
    () => getPolaroidBack(activeFootprint.extensions),
    [activeFootprint.extensions]
  );
  const hasBackMemory = hasPolaroidBackContent(activeFootprint.extensions);

  const handleFlipToggle = React.useCallback(() => {
    if (editing || backRecording) return;
    setMarkerActive(false);
    setLiveFlipAngle(null);
    setBaseFlipAngle((prev) => prev + 180);
  }, [editing, backRecording]);

  const handleCommitBackPatch = React.useCallback(
    (
      targetFootprintId: string,
      backPatch: Partial<Pick<PolaroidBackExtension, 'strokes' | 'ambientAudio'>>
    ) => {
      if (!onUpdate) return;
      const cached = extensionsCacheRef.current.get(targetFootprintId);
      const fromStack = stackItems.find((item) => item.id === targetFootprintId);
      const baseExtensions = cached?.extensions ?? fromStack?.extensions ?? {};
      const nextExtensions = mergePolaroidBackIntoExtensions(baseExtensions, backPatch);
      const backUpdatedAt =
        ((nextExtensions.polaroidBack as PolaroidBackExtension | undefined)?.updatedAt) ||
        new Date().toISOString();
      extensionsCacheRef.current.set(targetFootprintId, {
        updatedAt: backUpdatedAt,
        extensions: nextExtensions,
      });
      void onUpdate(targetFootprintId, { extensions: nextExtensions });
    },
    [onUpdate, stackItems]
  );

  function isInteractiveTarget(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    return Boolean(target.closest('button, input, textarea, select, label, a'));
  }

  const windowPointerHandlersRef = React.useRef<{
    move: (e: PointerEvent) => void;
    up: (e: PointerEvent) => void;
  } | null>(null);

  const detachWindowPointerListeners = React.useCallback(() => {
    const handlers = windowPointerHandlersRef.current;
    if (!handlers) return;
    window.removeEventListener('pointermove', handlers.move);
    window.removeEventListener('pointerup', handlers.up);
    window.removeEventListener('pointercancel', handlers.up);
    windowPointerHandlersRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      detachWindowPointerListeners();
    };
  }, [detachWindowPointerListeners]);

  function startFlipGesture(
    source: 'pointer' | 'touch',
    clientX: number,
    clientY: number,
    target: EventTarget | null
  ) {
    if (editing || markerActive || backRecording || isInteractiveTarget(target)) return;
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return;
    if (flipGestureRef.current && flipGestureRef.current.source !== source) return;
    flipGestureRef.current = {
      source,
      startX: clientX,
      startY: clientY,
      startTime: Date.now(),
      locked: null,
    };
    if (source === 'pointer') {
      detachWindowPointerListeners();
      const onWinMove = (ev: PointerEvent) => moveFlipGesture('pointer', ev.clientX, ev.clientY);
      const onWinUp = (ev: PointerEvent) => {
        endFlipGesture('pointer', ev.clientX);
        detachWindowPointerListeners();
      };
      windowPointerHandlersRef.current = { move: onWinMove, up: onWinUp };
      window.addEventListener('pointermove', onWinMove);
      window.addEventListener('pointerup', onWinUp);
      window.addEventListener('pointercancel', onWinUp);
    }
  }

  function moveFlipGesture(source: 'pointer' | 'touch', clientX: number, clientY: number) {
    const gesture = flipGestureRef.current;
    if (!gesture || gesture.source !== source || editing || markerActive || backRecording) return;
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return;
    const dx = clientX - gesture.startX;
    const dy = clientY - gesture.startY;
    if (!gesture.locked) {
      if (Math.abs(dx) >= 10 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        gesture.locked = 'x';
      } else if (Math.abs(dy) >= 12) {
        gesture.locked = 'y';
      }
    }
    if (gesture.locked === 'x') {
      const cardWidth = rotatorRef.current?.getBoundingClientRect().width || 320;
      setLiveFlipAngle(computeFlipDragAngle(baseFlipAngle, dx, cardWidth));
    }
  }

  function endFlipGesture(source: 'pointer' | 'touch', clientX: number) {
    const gesture = flipGestureRef.current;
    if (!gesture || gesture.source !== source) return;
    flipGestureRef.current = null;
    if (gesture.locked === 'x') {
      const dx = clientX - gesture.startX;
      const elapsedMs = Date.now() - gesture.startTime;
      const snapped = resolveFlipReleaseAngle(baseFlipAngle, dx, elapsedMs);
      setBaseFlipAngle(snapped);
    }
    setLiveFlipAngle(null);
  }

  function handleRotatorPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    startFlipGesture('pointer', e.clientX, e.clientY, e.target);
  }

  function handleRotatorPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    moveFlipGesture('pointer', e.clientX, e.clientY);
  }

  function handleRotatorPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    endFlipGesture('pointer', e.clientX);
    detachWindowPointerListeners();
  }

  function handleRotatorTouchStart(e: React.TouchEvent<HTMLDivElement>) {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    startFlipGesture('touch', t.clientX, t.clientY, e.target);
  }

  function handleRotatorTouchMove(e: React.TouchEvent<HTMLDivElement>) {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    moveFlipGesture('touch', t.clientX, t.clientY);
  }

  function handleRotatorTouchEnd(e: React.TouchEvent<HTMLDivElement>) {
    const t = e.changedTouches[0];
    if (!t) {
      flipGestureRef.current = null;
      setLiveFlipAngle(null);
      return;
    }
    endFlipGesture('touch', t.clientX);
  }

  function handleRotatorTouchCancel() {
    flipGestureRef.current = null;
    setLiveFlipAngle(null);
  }

  const activePhotos = editing ? editPhotos : activeFootprint.photos;
  const currentPhoto = activePhotos[photoIndex] ?? activePhotos[0] ?? null;
  const currentPhotoKey = currentPhoto ? currentPhoto.id || currentPhoto.url : null;
  const currentPhotoMetrics: PhotoFrameMetrics =
    (currentPhotoKey && photoMetricsMap[currentPhotoKey]) || DEFAULT_PHOTO_FRAME_METRICS;
  const isCompactWidthPhoto =
    !editing &&
    Boolean(currentPhoto) &&
    (currentPhotoMetrics.orientation === 'portrait' ||
      currentPhotoMetrics.orientation === 'square');

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    for (const file of files) {
      if (file.type === 'image/svg+xml') continue;
      try {
        const compressed = await compressImage(file);
        if (!compressed || !isSafePhotoUrl(compressed)) continue;
        try {
          const uploaded = await api.uploadPhoto(compressed, file.name);
          setEditPhotos((prev) => [...prev, uploaded]);
        } catch {
          if (isSafePhotoUrl(compressed)) {
            setEditPhotos((prev) => [
              ...prev,
              { id: `local-${Date.now()}`, url: compressed, caption: file.name },
            ]);
          }
        }
      } catch {
        // Ignore corrupted image
      }
    }
  }

  async function handleLocationSearch() {
    if (!locSearchQuery.trim()) return;
    setLocSearching(true);
    setLocSearchEmpty(false);
    try {
      const results = await api.searchPlaces(locSearchQuery);
      setLocSearchResults(results);
      setLocSearchEmpty(results.length === 0);
    } catch {
      setLocSearchResults([]);
      setLocSearchEmpty(true);
    } finally {
      setLocSearching(false);
    }
  }

  async function handleSelectNewLocation(place: {
    title: string;
    displayName: string;
    coordinates: Coordinates;
    countryCode: string;
    countryName: string;
    cityName: string;
  }) {
    setEditCoordinates(place.coordinates);
    if (place.countryCode) setEditCountryCode(place.countryCode);
    if (place.countryName) setEditCountryName(place.countryName);
    if (place.cityName) setEditCityName(place.cityName);
    setLocationChanged(true);
    setLocSearchResults([]);
    setLocSearchEmpty(false);
    try {
      const enriched = await api.enrich(
        place.coordinates,
        editVisitedAt || activeFootprint.visitedAt
      );
      if (enriched.weather) setEditWeather(enriched.weather);
      if (enriched.geo) {
        if (!place.countryCode && enriched.geo.countryCode) {
          setEditCountryCode(enriched.geo.countryCode);
        }
        if (!place.countryName && enriched.geo.countryName) {
          setEditCountryName(enriched.geo.countryName);
        }
        if (!place.cityName && enriched.geo.cityName) {
          setEditCityName(enriched.geo.cityName);
        }
      }
    } catch {
      // Keep manually selected coordinates even when offline
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!onUpdate) return;
    const trimmedTitle = editTitle.trim() || activeFootprint.title;
    setSaving(true);
    try {
      const selectedTrip = trips.find((t) => t.id === editTripId) ?? null;
      const resolvedTripDayId = selectedTrip
        ? editTripDayId && selectedTrip.days.some((d) => d.id === editTripDayId)
          ? editTripDayId
          : selectedTrip.days[0]?.id ?? null
        : null;
      const patch: Partial<CreateFootprintInput> = {
        title: trimmedTitle,
        visitedAt: editVisitedAt || activeFootprint.visitedAt,
        cityName: editCityName.trim(),
        countryName: editCountryName.trim(),
        note: editNote,
        rating: editRating,
        photos: editPhotos,
        companionIds: editCompanionIds,
      };
      if (locationChanged) {
        patch.coordinates = editCoordinates;
        patch.countryCode = editCountryCode;
        patch.weather = editWeather;
      }
      if (trips.length > 0 || activeFootprint.tripId) {
        patch.tripId = editTripId || null;
        patch.tripDayId = resolvedTripDayId;
      }
      await onUpdate(activeFootprint.id, patch);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }

  const linkedTrip = trips.find((t) => t.id === activeFootprint.tripId) ?? null;
  const linkedTripDay =
    linkedTrip?.days.find((d) => d.id === activeFootprint.tripDayId) ?? null;
  const editingTripObj = trips.find((t) => t.id === editTripId) ?? null;

  const allAvailableCompanions = React.useMemo(() => {
    const map = new Map<string, Companion>();
    for (const c of companions) map.set(c.id, c);
    for (const c of activeFootprint.companions) {
      if (!map.has(c.id)) map.set(c.id, c);
    }
    return Array.from(map.values());
  }, [companions, activeFootprint.companions]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay backdrop-blur-sm p-4 overflow-y-auto"
      onPointerDown={(e) => {
        backdropPointerDownRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        const startedOnBackdrop = backdropPointerDownRef.current;
        backdropPointerDownRef.current = false;
        if (e.target === e.currentTarget && startedOnBackdrop) {
          onClose();
        }
      }}
    >
      <div
        data-testid="polaroid-modal-wrapper"
        className={`relative w-full my-6 flex flex-col items-center transition-[max-width] duration-200 ease-out ${
          isCompactWidthPhoto ? 'max-w-sm' : 'max-w-md'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Stack Navigation Bar (when multiple nearby/same-spot polaroids are stacked) */}
        {isStacked && !editing && (
          <div className="w-full mb-3 flex items-center justify-between gap-2 px-3 py-1.5 rounded-full bg-surface/92 border border-line shadow-sm backdrop-blur-md text-xs">
            <button
              type="button"
              aria-label="上一張拍立得"
              onClick={() => navigateStack(activeStackIndex - 1)}
              className="inline-flex items-center gap-0.5 px-2 py-1 rounded-full text-ink hover:bg-surface-2 transition cursor-pointer font-semibold"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>上一張</span>
            </button>

            <div className="flex flex-col items-center min-w-0">
              <span
                data-testid="polaroid-stack-counter"
                className="font-bold text-ink tabular-nums"
              >
                {activeStackIndex + 1} / {stackItems.length}
              </span>
              <span className="text-[10px] text-ink-soft leading-none">
                點選左右切換同區拍立得 · 滑動卡片翻面
              </span>
            </div>

            <button
              type="button"
              aria-label="下一張拍立得"
              onClick={() => navigateStack(activeStackIndex + 1)}
              className="inline-flex items-center gap-0.5 px-2 py-1 rounded-full text-ink hover:bg-surface-2 transition cursor-pointer font-semibold"
            >
              <span>下一張</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="relative w-full">
          {/* Desktop side arrows for quick stack browsing */}
          {isStacked && !editing && (
            <>
              <button
                type="button"
                aria-label="切換上一張拍立得"
                onClick={() => navigateStack(activeStackIndex - 1)}
                className="hidden sm:flex items-center justify-center absolute -left-13 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-surface/92 hover:bg-surface border border-line text-ink shadow-md transition cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                aria-label="切換下一張拍立得"
                onClick={() => navigateStack(activeStackIndex + 1)}
                className="hidden sm:flex items-center justify-center absolute -right-13 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-surface/92 hover:bg-surface border border-line text-ink shadow-md transition cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </>
          )}

          {/* Subtle stacked polaroid edges behind the active card */}
          {isStacked && !editing && (
            <>
              <div
                aria-hidden="true"
                data-polaroid-style={activePolaroidStyle}
                className="pointer-events-none absolute inset-0 polaroid rounded-sm border border-line/70 opacity-70 translate-x-2 translate-y-1.5 rotate-[1.8deg]"
              />
              {stackItems.length > 2 && (
                <div
                  aria-hidden="true"
                  data-polaroid-style={activePolaroidStyle}
                  className="pointer-events-none absolute inset-0 polaroid rounded-sm border border-line/60 opacity-50 -translate-x-2 translate-y-2 rotate-[-2.2deg]"
                />
              )}
            </>
          )}

          <div style={{ perspective: '1200px' }} className="relative z-10 w-full">
            <div
              ref={rotatorRef}
              data-testid="polaroid-3d-rotator"
              data-face={isFlippedToBack ? 'back' : 'front'}
              onPointerDown={handleRotatorPointerDown}
              onPointerMove={handleRotatorPointerMove}
              onPointerUp={handleRotatorPointerUp}
              onPointerCancel={handleRotatorPointerUp}
              onTouchStart={handleRotatorTouchStart}
              onTouchMove={handleRotatorTouchMove}
              onTouchEnd={handleRotatorTouchEnd}
              onTouchCancel={handleRotatorTouchCancel}
              style={{
                transformStyle: 'preserve-3d',
                transform: `rotateY(${currentFlipAngle}deg)`,
                touchAction: !editing && !markerActive ? 'pan-y' : 'auto',
                transition: isDraggingFlip
                  ? 'none'
                  : 'transform 0.52s cubic-bezier(0.22, 1.12, 0.36, 1)',
              }}
              className="relative w-full"
            >
              <div
                data-testid="polaroid-modal-card"
                data-polaroid-style={activePolaroidStyle}
                style={{
                  backfaceVisibility: 'hidden',
                  WebkitBackfaceVisibility: 'hidden',
                }}
                className={`relative z-10 w-full polaroid rounded-sm p-4 ${
                  activePolaroidStyle === 'xmas-snow' && !editing ? 'pt-6' : ''
                } ${
                  activePolaroidStyle !== 'classic' && !editing ? 'pb-4' : 'pb-7'
                } border border-line transition-transform duration-200 overflow-hidden ${
                  editing ? 'rotate-0' : 'transform rotate-[-0.5deg]'
                } ${isFlippedToBack && !editing ? 'pointer-events-none' : ''}`}
              >
                {/* Dynamic 3D Specular Sheen on Front */}
                {!editing && (
                  <div
                    aria-hidden="true"
                    style={{
                      opacity: sheenOpacity,
                      background:
                        'linear-gradient(105deg, transparent 20%, rgba(255,255,255,0.36) 48%, transparent 64%)',
                    }}
                    className="pointer-events-none absolute inset-0 z-30 transition-opacity duration-200"
                  />
                )}
        {!editing && <PolaroidFrameOverlay styleId={activePolaroidStyle} />}
        {!editing && <PolaroidTopDecor styleId={activePolaroidStyle} className="h-5" />}
        {/* Top Controls */}
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-1.5 text-xs font-medium text-paper-ink/70 min-w-0">
            <MapPin className="w-3.5 h-3.5 text-accent shrink-0" />
            <span className="truncate">
              {[activeFootprint.cityName, activeFootprint.countryName || activeFootprint.countryCode]
                .filter(Boolean)
                .join(' · ') ||
                `${activeFootprint.coordinates.lat.toFixed(3)}, ${activeFootprint.coordinates.lng.toFixed(3)}`}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {!editing && !confirmingDelete && (
              <button
                type="button"
                aria-label="翻到背面"
                title="翻到背面（馬克筆簽名與 5 秒環境音）"
                onClick={handleFlipToggle}
                className="p-1.5 rounded-full text-paper-ink/65 hover:text-accent hover:bg-accent/12 transition cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>
            )}

            {onUpdate && !editing && !confirmingDelete && (
              <button
                type="button"
                aria-label="編輯足跡"
                title="編輯足跡"
                onClick={() => {
                  resetDraftFromFootprint(activeFootprint);
                  setEditing(true);
                }}
                className="p-1.5 rounded-full text-accent bg-accent/12 hover:bg-accent/20 transition cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            )}

            {!editing && !confirmingDelete && (
              <button
                type="button"
                aria-label="刪除足跡"
                title="刪除足跡"
                onClick={() => setConfirmingDelete(true)}
                className="p-1.5 rounded-full text-danger bg-danger/10 hover:bg-danger/20 transition cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}

            {confirmingDelete && (
              <div className="inline-flex items-center gap-1 bg-danger/10 border border-danger/30 rounded-full px-1.5 py-0.5">
                <button
                  type="button"
                  aria-label="確認刪除"
                  onClick={() => {
                    setConfirmingDelete(false);
                    onDelete(activeFootprint.id);
                  }}
                  className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-danger text-white hover:opacity-90 transition cursor-pointer"
                >
                  確認刪除
                </button>
                <button
                  type="button"
                  aria-label="取消刪除"
                  onClick={() => setConfirmingDelete(false)}
                  className="px-2 py-0.5 rounded-full text-[11px] font-semibold text-paper-ink/75 hover:text-paper-ink cursor-pointer"
                >
                  取消
                </button>
              </div>
            )}

            <button
              type="button"
              aria-label="關閉卡片"
              onClick={onClose}
              className="p-1.5 rounded-full text-paper-ink/60 hover:text-paper-ink hover:bg-paper-ink/10 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Polaroid Photo Area (3 fixed classic film formats: portrait 3:4, square 1:1, landscape 4:3) */}
        <div
          data-testid="polaroid-photo-frame"
          data-polaroid-photo="true"
          data-orientation={currentPhoto ? currentPhotoMetrics.orientation : 'landscape'}
          style={{
            aspectRatio: String(
              editing || !currentPhoto ? 4 / 3 : currentPhotoMetrics.frameRatio
            ),
          }}
          className={`relative w-full bg-surface-2 rounded-xs overflow-hidden shadow-inner mb-4 flex items-center justify-center transition-[aspect-ratio] duration-200 ease-out ${
            editing ? 'max-h-52' : 'max-h-[56dvh]'
          }`}
        >
          {currentPhoto ? (
            <img
              src={currentPhoto.url}
              alt={activeFootprint.title}
              onLoad={(e) => {
                const key = currentPhoto.id || currentPhoto.url;
                const nextMetrics = classifyPhotoAspectRatio(
                  e.currentTarget.naturalWidth,
                  e.currentTarget.naturalHeight
                );
                setPhotoMetricsMap((prev) => {
                  const existing = prev[key];
                  if (existing && existing.orientation === nextMetrics.orientation) {
                    return prev;
                  }
                  return { ...prev, [key]: nextMetrics };
                });
              }}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="flex flex-col items-center justify-center text-ink-soft p-6 text-center">
              <Tent className="w-10 h-10 text-accent mb-2 opacity-85" />
              <span className="font-display text-sm font-medium text-ink">{activeFootprint.title}</span>
              <span className="text-xs text-ink-faint mt-1">已解鎖地標回憶</span>
            </div>
          )}

          {/* Weather Stamp Overlay */}
          {activeFootprint.weather && (
            <div className="absolute top-3 right-3 z-20 bg-paper/90 backdrop-blur-md text-paper-ink px-2.5 py-1 rounded-full text-xs font-medium flex items-center gap-1.5 shadow-sm">
              <span>{activeFootprint.weather.icon}</span>
              <span>{activeFootprint.weather.tempC}°C</span>
              <span className="opacity-75">{activeFootprint.weather.conditionText}</span>
            </div>
          )}

          {/* Prev / Next Arrows for Multi-Photo Polaroid */}
          {activePhotos.length > 1 && (
            <>
              <button
                type="button"
                aria-label="上一張照片"
                onClick={(e) => {
                  e.stopPropagation();
                  setPhotoIndex((i) => (i - 1 + activePhotos.length) % activePhotos.length);
                }}
                className="absolute left-2 top-1/2 -translate-y-1/2 z-20 p-1.5 rounded-full bg-paper/80 hover:bg-paper text-paper-ink shadow-xs transition cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="下一張照片"
                onClick={(e) => {
                  e.stopPropagation();
                  setPhotoIndex((i) => (i + 1) % activePhotos.length);
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 z-20 p-1.5 rounded-full bg-paper/80 hover:bg-paper text-paper-ink shadow-xs transition cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <div className="absolute bottom-2.5 inset-x-0 z-20 flex justify-center gap-1.5">
                {activePhotos.map((p, idx) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPhotoIndex(idx);
                    }}
                    className={`w-2 h-2 rounded-full transition cursor-pointer ${
                      idx === photoIndex ? 'bg-accent scale-125' : 'bg-paper/70'
                    }`}
                  />
                ))}
              </div>
            </>
          )}
        </div>

        {/* Edit Mode vs View Mode */}
        {editing ? (
          <form onSubmit={handleSaveEdit} className="px-1 space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-paper-ink/70 mb-1">
                  地標名稱
                </label>
                <input
                  type="text"
                  aria-label="編輯地標名稱"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="field w-full px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-paper-ink/70 mb-1">
                  造訪日期
                </label>
                <input
                  type="date"
                  aria-label="編輯造訪日期"
                  value={editVisitedAt}
                  onChange={(e) => {
                    const nextDate = e.target.value;
                    setEditVisitedAt(nextDate);
                    if (editTripId) {
                      const target = trips.find((t) => t.id === editTripId);
                      const matched = findMatchingTripDay(target, nextDate);
                      if (matched) setEditTripDayId(matched.id);
                    }
                  }}
                  className="field w-full px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>

            {/* Location Re-search by Place Name */}
            <div className="bg-surface-2/65 border border-line rounded-xl p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-semibold text-paper-ink/75 flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-accent" />
                  <span>更改地圖定位（輸入地名重新搜尋）</span>
                </label>
                <span className="text-[10px] text-paper-ink/55 tabular-nums">
                  {locationChanged ? '✓ 已更新：' : ''}
                  {editCoordinates.lat.toFixed(4)}, {editCoordinates.lng.toFixed(4)}
                </span>
              </div>

              <div className="flex gap-1.5">
                <input
                  type="text"
                  aria-label="重新搜尋定位地名"
                  value={locSearchQuery}
                  onChange={(e) => setLocSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleLocationSearch();
                    }
                  }}
                  placeholder="輸入地名重新搜尋（如：大阪城、台北101）..."
                  className="field flex-1 px-2.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  aria-label="搜尋定位"
                  disabled={locSearching}
                  onClick={handleLocationSearch}
                  className="btn-soft px-2.5 py-1.5 text-xs shrink-0"
                >
                  <Search className="w-3.5 h-3.5 text-accent" />
                  <span>{locSearching ? '搜尋中' : '搜尋'}</span>
                </button>
              </div>

              {locSearchResults.length > 0 && (
                <div className="bg-surface border border-line rounded-lg overflow-hidden divide-y divide-line max-h-36 overflow-y-auto">
                  {locSearchResults.map((item, idx) => (
                    <button
                      key={`${item.coordinates.lat}-${item.coordinates.lng}-${idx}`}
                      type="button"
                      onClick={() => handleSelectNewLocation(item)}
                      className="w-full text-left px-2.5 py-1.5 hover:bg-surface-2 transition flex flex-col cursor-pointer"
                    >
                      <span className="text-xs font-semibold text-accent">{item.title}</span>
                      <span className="text-[10px] text-ink-soft truncate">{item.displayName}</span>
                    </button>
                  ))}
                </div>
              )}

              {locSearchEmpty && (
                <p className="text-[11px] text-paper-ink/60">
                  找不到符合的地點，請換個關鍵字試試。
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-paper-ink/70 mb-1">
                  城市／地區
                </label>
                <input
                  type="text"
                  aria-label="編輯城市名稱"
                  value={editCityName}
                  onChange={(e) => setEditCityName(e.target.value)}
                  placeholder="例如：京都"
                  className="field w-full px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-paper-ink/70 mb-1">
                  國家名稱
                </label>
                <input
                  type="text"
                  aria-label="編輯國家名稱"
                  value={editCountryName}
                  onChange={(e) => setEditCountryName(e.target.value)}
                  placeholder="例如：日本"
                  className="field w-full px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-semibold text-paper-ink/70">隨筆短評</label>
                <div className="flex items-center gap-0.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setEditRating(star)}
                      className="cursor-pointer p-0.5"
                    >
                      <Star
                        className={`w-3.5 h-3.5 ${
                          (editRating ?? 0) >= star
                            ? 'fill-sun text-sun'
                            : 'text-paper-ink/25'
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                rows={3}
                aria-label="編輯隨筆短評"
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                className="field w-full px-2.5 py-1.5 text-xs"
                placeholder="記錄旅途中的感動瞬間..."
              />
            </div>

            {/* Edit Photos */}
            <div>
              <label className="block text-[11px] font-semibold text-paper-ink/70 mb-1">
                照片管理
              </label>
              <div className="flex items-center gap-2 flex-wrap">
                {editPhotos.map((p, idx) => (
                  <div
                    key={p.id}
                    className="relative w-12 h-12 rounded-lg overflow-hidden border border-line group"
                  >
                    <img src={p.url} alt="" className="w-full h-full object-cover" />
                    <button
                      type="button"
                      aria-label="移除照片"
                      onClick={() => {
                        setEditPhotos((prev) => prev.filter((item) => item.id !== p.id));
                        if (photoIndex >= idx && photoIndex > 0) {
                          setPhotoIndex((v) => v - 1);
                        }
                      }}
                      className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/70 text-white flex items-center justify-center text-[10px] cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                ))}
                <label className="w-12 h-12 rounded-lg border border-dashed border-line hover:border-accent flex flex-col items-center justify-center text-paper-ink/60 hover:text-accent cursor-pointer transition bg-surface-2/50">
                  <Camera className="w-4 h-4" />
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            {trips.length > 0 && (() => {
              const autoMatchedDay = editingTripObj
                ? findMatchingTripDay(editingTripObj, editVisitedAt)
                : null;
              const isAutoMatched = Boolean(autoMatchedDay && autoMatchedDay.id === editTripDayId);
              return (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-paper-ink/70 mb-1">
                      歸屬旅程
                    </label>
                    <select
                      aria-label="選擇歸屬旅程"
                      value={editTripId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setEditTripId(nextId);
                        const target = trips.find((t) => t.id === nextId);
                        const matched = findMatchingTripDay(target, editVisitedAt);
                        setEditTripDayId(matched?.id ?? target?.days[0]?.id ?? '');
                      }}
                      className="field w-full px-2.5 py-1.5 text-xs"
                    >
                      <option value="">獨立足跡（不歸屬特定旅程）</option>
                      {trips.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  {editingTripObj && editingTripObj.days.length > 0 && (
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="text-[11px] font-semibold text-paper-ink/70">
                          旅程天數
                        </label>
                        {isAutoMatched && (
                          <span className="text-[10px] font-semibold text-moss">✓ 依日期對應</span>
                        )}
                      </div>
                      <select
                        aria-label="選擇旅程天數"
                        value={editTripDayId}
                        onChange={(e) => setEditTripDayId(e.target.value)}
                        className="field w-full px-2.5 py-1.5 text-xs"
                      >
                        {editingTripObj.days.map((d) => (
                          <option key={d.id} value={d.id}>
                            Day {d.dayNumber}
                            {d.date ? ` (${d.date})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              );
            })()}

            {allAvailableCompanions.length > 0 && (
              <div>
                <label className="block text-[11px] font-semibold text-paper-ink/70 mb-1">
                  同行旅伴
                </label>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {allAvailableCompanions.map((c) => {
                    const active = editCompanionIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        data-active={active}
                        onClick={() =>
                          setEditCompanionIds((prev) =>
                            prev.includes(c.id)
                              ? prev.filter((id) => id !== c.id)
                              : [...prev, c.id]
                          )
                        }
                        className="chip px-2.5 py-0.5 text-[11px]"
                      >
                        {c.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-paper-ink/15">
              <button
                type="button"
                onClick={() => {
                  resetDraftFromFootprint(activeFootprint);
                  setPhotoIndex((prev) =>
                    activeFootprint.photos.length > 0
                      ? Math.min(prev, activeFootprint.photos.length - 1)
                      : 0
                  );
                  setEditing(false);
                }}
                className="btn-soft px-3 py-1.5 text-xs"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving}
                className="btn-primary px-3.5 py-1.5 text-xs"
              >
                <Check className="w-3.5 h-3.5" />
                <span>儲存變更</span>
              </button>
            </div>
          </form>
        ) : (
          <div className="px-2 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-display text-xl font-bold text-paper-ink tracking-tight">
                {activeFootprint.title}
              </h3>
              {activeFootprint.rating !== null && (
                <div className="flex items-center gap-0.5 text-sun shrink-0">
                  {Array.from({ length: activeFootprint.rating }).map((_, idx) => (
                    <Star key={idx} className="w-4 h-4 fill-sun text-sun" />
                  ))}
                </div>
              )}
            </div>

            {activeFootprint.note && (
              <p className="text-paper-ink/85 text-sm leading-relaxed whitespace-pre-wrap bg-paper-ink/5 p-3 rounded-lg border-l-2 border-accent">
                {activeFootprint.note}
              </p>
            )}

            {/* Trip Link Badge */}
            {linkedTrip && (
              <div className="flex items-center gap-2 flex-wrap">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-moss/12 border border-moss/25 text-xs font-semibold text-moss">
                  <Tent className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate max-w-[200px]">
                    {linkedTrip.title}
                    {linkedTripDay ? ` · Day ${linkedTripDay.dayNumber}` : ''}
                  </span>
                </div>
              </div>
            )}

            {/* Date & Companions Footer */}
            <div className="pt-2 border-t border-paper-ink/15 flex items-center justify-between flex-wrap gap-2 text-xs text-paper-ink/70">
              <div className="flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-paper-ink/50" />
                <span>{activeFootprint.visitedAt.slice(0, 10)}</span>
              </div>

              {activeFootprint.companions.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <Users className="w-3.5 h-3.5 text-paper-ink/50" />
                  {activeFootprint.companions.map((c) => (
                    <span
                      key={c.id}
                      className="px-2 py-0.5 rounded-full bg-accent/15 text-paper-ink font-medium"
                    >
                      {c.name}
                    </span>
                  ))}
                </div>
              )}

              {hasBackMemory && (
                <button
                  type="button"
                  onClick={handleFlipToggle}
                  title="背面留有手寫簽名或環境音，點擊翻面查看"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent/12 hover:bg-accent/20 text-accent text-[11px] font-semibold transition cursor-pointer"
                >
                  {activeBackData.strokes.length > 0 && <PenTool className="w-3 h-3" />}
                  {activeBackData.ambientAudio && <Volume2 className="w-3 h-3" />}
                  <span>翻面</span>
                </button>
              )}
            </div>

            {activePolaroidStyle !== 'classic' && (
              <PolaroidChinArt styleId={activePolaroidStyle} className="h-14 mt-2" />
            )}
          </div>
        )}
              </div>

              {!editing && (
                <PolaroidBackFace
                  footprintId={activeFootprint.id}
                  visitedAt={activeFootprint.visitedAt}
                  coordinates={activeFootprint.coordinates}
                  backData={activeBackData}
                  isVisible={isFlippedToBack}
                  markerActive={markerActive}
                  onToggleMarker={setMarkerActive}
                  onFlipToFront={handleFlipToggle}
                  onCommitBackPatch={handleCommitBackPatch}
                  onRecordingChange={setBackRecording}
                  sheenOpacity={sheenOpacity}
                />
              )}
            </div>
          </div>
        </div>

        {/* Stack Dot Indicators */}
        {isStacked && !editing && (
          <div className="mt-3.5 flex items-center justify-center gap-1.5 flex-wrap max-w-xs">
            {stackItems.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                aria-label={`切換至第 ${idx + 1} 張：${item.title}`}
                onClick={() => navigateStack(idx)}
                className={`h-2 rounded-full transition-all cursor-pointer ${
                  idx === activeStackIndex
                    ? 'w-5 bg-accent shadow-xs'
                    : 'w-2 bg-surface/75 hover:bg-surface'
                }`}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
