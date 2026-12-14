import React, { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  MapPin,
  Trash2,
  Tent,
  Search,
  ArrowUpDown,
  X,
  Palette,
  Sparkles,
  Check,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import { EmptyCamp, tiltFor } from './CampDecor';
import { PolaroidChinArt, PolaroidFrameOverlay, PolaroidTopDecor } from './PolaroidStyleDecor';
import {
  POLAROID_STYLE_CATEGORIES,
  getPolaroidStyleCategory,
  getPolaroidStyleMeta,
  getPolaroidStylesByCategory,
  usePolaroidStyles,
  type PolaroidPresetId,
  type PolaroidStyleCategoryId,
} from '../lib/polaroidStyles';
import type { Footprint } from '../../shared/types';

export type GalleryZoomTier = 'large' | 'medium' | 'small';

const ZOOM_TIERS: GalleryZoomTier[] = ['large', 'medium', 'small'];
const ZOOM_STORAGE_KEY = 'roamlog_gallery_zoom';
const FLIP_DURATION_MS = 460;
const GALLERY_PAGE_SIZE = 60;

const ZOOM_TIER_CONFIG: Record<
  GalleryZoomTier,
  {
    label: string;
    gridClass: string;
    itemPadClass: string;
    cordClass: string;
    cardClass: string;
    clipOffsetClass: string;
    clipWidth: number;
    clipHeight: number;
    photoWrapClass: string;
    placeholderIconClass: string;
    weatherClass: string;
    titleClass: string;
    metaClass: string;
    deleteBtnClass: string;
    deleteIconClass: string;
    confirmWrapClass: string;
  }
> = {
  large: {
    label: '大',
    gridClass:
      'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-x-3 gap-y-5 sm:gap-x-4 sm:gap-y-6',
    itemPadClass: 'pt-4',
    cordClass: 'top-[2px] -left-1.5 sm:-left-2 w-[calc(100%+0.75rem)] sm:w-[calc(100%+1rem)] h-3',
    cardClass: 'p-2 pt-3 pb-3.5',
    clipOffsetClass: '-top-[16px]',
    clipWidth: 20,
    clipHeight: 28,
    photoWrapClass: 'mb-2',
    placeholderIconClass: 'w-6 h-6',
    weatherClass: 'top-1.5 right-1.5 text-[10px] px-1.5 py-0.5',
    titleClass: 'text-xs',
    metaClass: 'text-[10px] mt-0.5',
    deleteBtnClass: 'top-3.5 left-3.5 p-1.5',
    deleteIconClass: 'w-3.5 h-3.5',
    confirmWrapClass: 'top-3 left-3 px-1.5 py-0.5',
  },
  medium: {
    label: '中',
    gridClass:
      'grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-7 xl:grid-cols-8 gap-x-2 gap-y-4 sm:gap-x-3 sm:gap-y-5',
    itemPadClass: 'pt-3',
    cordClass: 'top-[1px] -left-1 sm:-left-1.5 w-[calc(100%+0.5rem)] sm:w-[calc(100%+0.75rem)] h-2.5',
    cardClass: 'p-1.5 pt-2 pb-2',
    clipOffsetClass: '-top-[12px]',
    clipWidth: 15,
    clipHeight: 21,
    photoWrapClass: 'mb-1.5',
    placeholderIconClass: 'w-5 h-5',
    weatherClass: 'top-1 right-1 text-[9px] px-1 py-0.5',
    titleClass: 'text-[11px] leading-tight',
    metaClass: 'text-[9px] mt-0.5 leading-tight',
    deleteBtnClass: 'top-2.5 left-2.5 p-1',
    deleteIconClass: 'w-3 h-3',
    confirmWrapClass: 'top-2 left-2 px-1 py-0.5',
  },
  small: {
    label: '小',
    gridClass:
      'grid-cols-4 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10 xl:grid-cols-12 gap-x-1.5 gap-y-3 sm:gap-x-2 sm:gap-y-3.5',
    itemPadClass: 'pt-2.5',
    cordClass: 'top-[1px] -left-[3px] sm:-left-1 w-[calc(100%+0.375rem)] sm:w-[calc(100%+0.5rem)] h-2',
    cardClass: 'p-1 pt-1.5 pb-1.5',
    clipOffsetClass: '-top-[10px]',
    clipWidth: 12,
    clipHeight: 17,
    photoWrapClass: 'mb-1',
    placeholderIconClass: 'w-4 h-4',
    weatherClass: 'top-0.5 right-0.5 text-[8px] px-1 py-0',
    titleClass: 'text-[9px] leading-tight',
    metaClass: 'text-[8px] mt-0.5 leading-tight',
    deleteBtnClass: 'top-1.5 left-1.5 p-0.5 opacity-85 hover:opacity-100',
    deleteIconClass: 'w-2.5 h-2.5',
    confirmWrapClass: 'top-1 left-1 px-1 py-0.5',
  },
};

function readInitialZoomTier(): GalleryZoomTier {
  try {
    const saved = localStorage.getItem(ZOOM_STORAGE_KEY);
    if (saved === 'large' || saved === 'medium' || saved === 'small') return saved;
  } catch {
    // ignore storage errors
  }
  return 'large';
}

function getTouchDistance(touches: TouchList | React.TouchList): number {
  const dx = touches[0].clientX - touches[1].clientX;
  const dy = touches[0].clientY - touches[1].clientY;
  return Math.hypot(dx, dy);
}

function isModalOpenOnScreen(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(document.querySelector('.fixed.inset-0.z-50'));
}

export interface PolaroidGalleryViewProps {
  footprints: Footprint[];
  onSelectFootprint: (footprint: Footprint) => void;
  onDeleteFootprint?: (id: string) => void;
  animateEntrance?: boolean;
}

export function PolaroidGalleryView({
  footprints,
  onSelectFootprint,
  onDeleteFootprint,
  animateEntrance = true,
}: PolaroidGalleryViewProps): React.ReactElement {
  const [confirmDeleteFpId, setConfirmDeleteFpId] = useState<string | null>(null);
  const [gallerySearch, setGallerySearch] = useState('');
  const deferredSearch = useDeferredValue(gallerySearch);
  const [visibleCount, setVisibleCount] = useState(GALLERY_PAGE_SIZE);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const [gallerySort, setGallerySort] = useState<'visited-desc' | 'visited-asc' | 'rating-desc'>(
    'visited-desc'
  );
  const [zoomTier, setZoomTier] = useState<GalleryZoomTier>(readInitialZoomTier);
  const [hasZoomInteracted, setHasZoomInteracted] = useState(false);
  const [isMorphing, setIsMorphing] = useState(false);
  const [livePinchScale, setLivePinchScale] = useState<number>(1);
  const [styleTrayOpen, setStyleTrayOpen] = useState(false);
  const [openStyleCategory, setOpenStyleCategory] = useState<PolaroidStyleCategoryId | null>(null);
  const [customEditing, setCustomEditing] = useState(false);
  const [activeCardPickerId, setActiveCardPickerId] = useState<string | null>(null);
  const [openCardPickerCategory, setOpenCardPickerCategory] =
    useState<PolaroidStyleCategoryId | null>(null);

  const { wallMode, setWallMode, setCardStyle, resolveStyleForFootprint } = usePolaroidStyles();

  const gridRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const prevRectsRef = useRef<Map<string, DOMRect> | null>(null);
  const morphTimerRef = useRef<number | null>(null);

  const zoomIndexRef = useRef<number>(ZOOM_TIERS.indexOf(zoomTier));
  const pinchStartDistRef = useRef<number | null>(null);
  const lastWheelZoomAtRef = useRef<number>(0);
  const wheelAccumRef = useRef<number>(0);

  const zoomIndex = ZOOM_TIERS.indexOf(zoomTier);
  zoomIndexRef.current = zoomIndex;
  const tierStyle = ZOOM_TIER_CONFIG[zoomTier];

  const captureCurrentRects = useCallback(() => {
    const rects = new Map<string, DOMRect>();
    const vh = typeof window !== 'undefined' ? window.innerHeight || 900 : 900;
    itemRefs.current.forEach((el, id) => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && rect.bottom >= -600 && rect.top <= vh + 600) {
        rects.set(id, rect);
      }
    });
    prevRectsRef.current = rects;
  }, []);

  const applyZoomIndex = useCallback(
    (nextIdx: number) => {
      const prevIdx = zoomIndexRef.current;
      const clamped = Math.max(0, Math.min(ZOOM_TIERS.length - 1, nextIdx));
      if (clamped === prevIdx) return;

      // Capture every card's exact visual bounding box right before layout changes (FLIP First)
      captureCurrentRects();

      const nextTier = ZOOM_TIERS[clamped];
      zoomIndexRef.current = clamped;
      setHasZoomInteracted(true);
      setLivePinchScale(1);
      setZoomTier(nextTier);
      try {
        localStorage.setItem(ZOOM_STORAGE_KEY, nextTier);
      } catch {
        // ignore storage errors
      }
    },
    [captureCurrentRects]
  );

  // FLIP animation (Last -> Invert -> Play): smoothly morph every card from its old
  // position & size into its new position & size, just like iPhone Photos zoom transitions.
  useLayoutEffect(() => {
    const prevRects = prevRectsRef.current;
    prevRectsRef.current = null;
    if (!prevRects || prevRects.size === 0) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const vh = typeof window !== 'undefined' ? window.innerHeight || 900 : 900;
    const pendingFlips: Array<{ el: HTMLDivElement; dx: number; dy: number; sx: number; sy: number }> = [];

    // 1a. Batch ALL DOM reads (getBoundingClientRect) BEFORE any style writes to avoid forced synchronous layout thrashing
    itemRefs.current.forEach((el, id) => {
      const prev = prevRects.get(id);
      if (!prev) return;
      const next = el.getBoundingClientRect();
      if (next.width <= 0 || next.height <= 0) return;
      if (next.bottom < -600 && prev.bottom < -600) return;
      if (next.top > vh + 600 && prev.top > vh + 600) return;

      const dx = prev.left - next.left;
      const dy = prev.top - next.top;
      const sx = prev.width / next.width;
      const sy = prev.height / next.height;

      if (
        Math.abs(dx) < 0.5 &&
        Math.abs(dy) < 0.5 &&
        Math.abs(sx - 1) < 0.01 &&
        Math.abs(sy - 1) < 0.01
      ) {
        return;
      }

      pendingFlips.push({ el, dx, dy, sx, sy });
    });

    if (pendingFlips.length === 0) return;

    // 1b. Batch ALL DOM writes (Invert)
    const animatedEls: HTMLDivElement[] = [];
    for (const { el, dx, dy, sx, sy } of pendingFlips) {
      el.style.transition = 'none';
      el.style.transformOrigin = 'top left';
      el.style.willChange = 'transform';
      el.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;
      animatedEls.push(el);
    }

    setIsMorphing(true);

    // 2. Force reflow so the inverted start state is committed
    gridRef.current?.getBoundingClientRect();

    // 3. Play: smoothly animate every card to its final slot & size
    for (const el of animatedEls) {
      el.style.transition = `transform ${FLIP_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;
      el.style.transform = 'translate3d(0, 0, 0) scale(1, 1)';
    }

    if (morphTimerRef.current !== null) {
      window.clearTimeout(morphTimerRef.current);
    }
    morphTimerRef.current = window.setTimeout(() => {
      for (const el of animatedEls) {
        el.style.transition = '';
        el.style.transform = '';
        el.style.transformOrigin = '';
        el.style.willChange = '';
      }
      setIsMorphing(false);
      morphTimerRef.current = null;
    }, FLIP_DURATION_MS + 30);
  }, [zoomTier]);

  useEffect(() => {
    return () => {
      if (morphTimerRef.current !== null) {
        window.clearTimeout(morphTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!customEditing && !styleTrayOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (activeCardPickerId) {
          setActiveCardPickerId(null);
        } else if (customEditing) {
          setCustomEditing(false);
        } else if (styleTrayOpen) {
          setStyleTrayOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [customEditing, styleTrayOpen, activeCardPickerId]);

  const handleSelectWallPreset = (presetId: PolaroidPresetId) => {
    setWallMode(presetId);
    setCustomEditing(false);
    setActiveCardPickerId(null);
    if (presetId === 'classic') {
      setOpenStyleCategory(null);
    }
  };

  const handleEnterCustomMode = () => {
    setWallMode('custom');
    setCustomEditing(true);
    setStyleTrayOpen(false);
    setOpenStyleCategory(null);
    setActiveCardPickerId(null);
    setOpenCardPickerCategory(null);
  };

  const handleExitCustomMode = () => {
    setCustomEditing(false);
    setActiveCardPickerId(null);
    setOpenCardPickerCategory(null);
  };

  const activeWallCategory =
    wallMode === 'custom' ? null : getPolaroidStyleCategory(wallMode);
  const classicStyleMeta = getPolaroidStyleMeta('classic');
  const activeModeLabel =
    wallMode === 'custom' ? '自訂' : getPolaroidStyleMeta(wallMode).name;

  // Window-wide non-passive listeners so Ctrl+Wheel, trackpad pinch, and mobile 2-finger pinch
  // work anywhere on the page (including surrounding background margins), not just on cards.
  useEffect(() => {
    if (footprints.length === 0) return;

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      if (isModalOpenOnScreen()) return;
      e.preventDefault();

      const now = Date.now();
      if (now - lastWheelZoomAtRef.current < 280) return;

      wheelAccumRef.current += e.deltaY;
      if (Math.abs(wheelAccumRef.current) < 16) return;

      const delta = wheelAccumRef.current;
      wheelAccumRef.current = 0;
      lastWheelZoomAtRef.current = now;

      if (delta > 0) {
        applyZoomIndex(zoomIndexRef.current + 1);
      } else if (delta < 0) {
        applyZoomIndex(zoomIndexRef.current - 1);
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2 && !isModalOpenOnScreen()) {
        pinchStartDistRef.current = getTouchDistance(e.touches);
        setLivePinchScale(1);
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 2 || pinchStartDistRef.current === null) return;
      if (isModalOpenOnScreen()) return;
      e.preventDefault();

      const currentDist = getTouchDistance(e.touches);
      const ratio = currentDist / Math.max(1, pinchStartDistRef.current);

      const clampedVisual = Math.max(0.84, Math.min(1.18, ratio));
      setLivePinchScale(clampedVisual);

      if (ratio < 0.78) {
        if (zoomIndexRef.current < ZOOM_TIERS.length - 1) {
          applyZoomIndex(zoomIndexRef.current + 1);
        }
        pinchStartDistRef.current = currentDist;
      } else if (ratio > 1.28) {
        if (zoomIndexRef.current > 0) {
          applyZoomIndex(zoomIndexRef.current - 1);
        }
        pinchStartDistRef.current = currentDist;
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2 && pinchStartDistRef.current !== null) {
        pinchStartDistRef.current = null;
        setLivePinchScale(1);
      }
    };

    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [applyZoomIndex, footprints.length]);

  const displayedFootprints = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    const filtered = q
      ? footprints.filter((fp) => {
          const hay = [
            fp.title,
            fp.cityName,
            fp.countryName,
            fp.countryCode,
            fp.note,
            ...(fp.companions || []).map((c) => c.name),
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          return hay.includes(q);
        })
      : footprints;

    return [...filtered].sort((a, b) => {
      if (gallerySort === 'visited-asc') {
        return a.visitedAt.localeCompare(b.visitedAt);
      }
      if (gallerySort === 'rating-desc') {
        const diff = (b.rating ?? 0) - (a.rating ?? 0);
        return diff !== 0 ? diff : b.visitedAt.localeCompare(a.visitedAt);
      }
      return b.visitedAt.localeCompare(a.visitedAt);
    });
  }, [footprints, deferredSearch, gallerySort]);

  useEffect(() => {
    setVisibleCount(GALLERY_PAGE_SIZE);
  }, [deferredSearch, gallerySort]);

  const visibleFootprints = useMemo(
    () => displayedFootprints.slice(0, visibleCount),
    [displayedFootprints, visibleCount]
  );
  const remainingCount = Math.max(0, displayedFootprints.length - visibleFootprints.length);

  useEffect(() => {
    if (remainingCount <= 0) return;
    const sentinel = loadMoreRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleCount((prev) => prev + GALLERY_PAGE_SIZE);
        }
      },
      { rootMargin: '400px 0px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [remainingCount]);

  const shouldAnimateEntrance = animateEntrance && !hasZoomInteracted;

  return (
    <div className="view-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 mb-4 px-1">
        <div className="flex items-center gap-2">
          <h3 className="font-display text-sm sm:text-base font-bold text-ink flex items-center gap-1.5">
            <MapPin className="w-4 h-4 text-accent" />
            已解鎖拍立得 ({displayedFootprints.length})
          </h3>
        </div>

        {footprints.length > 0 && (
          <div className="flex items-center gap-2 w-full sm:w-auto flex-wrap sm:flex-nowrap">
            <div className="relative flex items-center flex-1 sm:flex-none">
              <Search className="w-3.5 h-3.5 text-ink-faint absolute left-3 pointer-events-none" />
              <input
                type="text"
                value={gallerySearch}
                onChange={(e) => setGallerySearch(e.target.value)}
                placeholder="搜尋地標、城市、隨筆或旅伴..."
                className="field pl-8 pr-7 py-1.5 text-xs w-full sm:w-56"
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

            <button
              type="button"
              data-testid="polaroid-style-toggle"
              aria-expanded={styleTrayOpen}
              aria-label="變更拍立得樣式"
              onClick={() => {
                setStyleTrayOpen((open) => {
                  const nextOpen = !open;
                  setOpenStyleCategory(nextOpen ? activeWallCategory : null);
                  return nextOpen;
                });
                setActiveCardPickerId(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold border transition cursor-pointer shrink-0 ${
                styleTrayOpen || customEditing
                  ? 'bg-accent text-on-accent border-accent shadow-xs'
                  : 'bg-surface-2 text-ink border-line hover:border-ink-faint'
              }`}
            >
              <Palette className="w-3.5 h-3.5 shrink-0" />
              <span>樣式：{activeModeLabel}</span>
            </button>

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

      {/* Expandable Categorized Polaroid Style Selector (Custom, Default, Christmas -> Submenu, Harry Potter -> Submenu) */}
      {footprints.length > 0 && styleTrayOpen && (
        <div
          data-testid="polaroid-style-tray"
          className="mb-4 px-3 py-2.5 rounded-2xl bg-surface border border-line shadow-sm flex flex-col gap-2"
        >
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
            <button
              type="button"
              data-testid="polaroid-style-option-custom"
              onClick={handleEnterCustomMode}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border whitespace-nowrap transition cursor-pointer shrink-0 ${
                wallMode === 'custom'
                  ? 'bg-accent text-on-accent border-accent'
                  : 'bg-surface-2 text-ink border-line hover:border-accent'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>自訂（單張切換）</span>
            </button>

            <span aria-hidden="true" className="w-px h-5 bg-line shrink-0" />

            <button
              type="button"
              data-testid="polaroid-style-option-classic"
              onClick={() => handleSelectWallPreset('classic')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border whitespace-nowrap transition cursor-pointer shrink-0 ${
                wallMode === 'classic'
                  ? 'bg-accent text-on-accent border-accent'
                  : 'bg-surface-2 text-ink border-line hover:border-accent'
              }`}
            >
              <span
                aria-hidden="true"
                className="w-3 h-3 rounded-full border border-black/20 shrink-0 dark:hidden"
                style={{ backgroundColor: classicStyleMeta.swatchLight }}
              />
              <span
                aria-hidden="true"
                className="w-3 h-3 rounded-full border border-white/30 shrink-0 hidden dark:inline-block"
                style={{ backgroundColor: classicStyleMeta.swatchDark }}
              />
              <span>預設</span>
              {wallMode === 'classic' && <Check className="w-3 h-3" />}
            </button>

            {POLAROID_STYLE_CATEGORIES.map((category) => {
              const isExpanded = openStyleCategory === category.id;
              const isActiveCategory = activeWallCategory === category.id;
              return (
                <button
                  key={category.id}
                  type="button"
                  data-testid={`polaroid-style-category-${category.id}`}
                  aria-expanded={isExpanded}
                  onClick={() =>
                    setOpenStyleCategory((prev) => (prev === category.id ? null : category.id))
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border whitespace-nowrap transition cursor-pointer shrink-0 ${
                    isExpanded
                      ? 'bg-accent text-on-accent border-accent shadow-xs'
                      : isActiveCategory
                        ? 'bg-accent/14 text-ink border-accent/60'
                        : 'bg-surface-2 text-ink border-line hover:border-accent'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="w-3 h-3 rounded-full border border-black/20 shrink-0 dark:hidden"
                    style={{ backgroundColor: category.swatchLight }}
                  />
                  <span
                    aria-hidden="true"
                    className="w-3 h-3 rounded-full border border-white/30 shrink-0 hidden dark:inline-block"
                    style={{ backgroundColor: category.swatchDark }}
                  />
                  <span>{category.name}</span>
                  {isActiveCategory && !isExpanded && (
                    <span className="text-[10px] opacity-80">· {activeModeLabel}</span>
                  )}
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-150 ${
                      isExpanded ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              );
            })}
          </div>

          {openStyleCategory && (
            <div
              data-testid={`polaroid-style-submenu-${openStyleCategory}`}
              className="flex items-center gap-2 overflow-x-auto pt-2 border-t border-line/70 pb-0.5"
            >
              <span className="text-[11px] font-bold text-ink-soft whitespace-nowrap shrink-0 pl-1">
                {POLAROID_STYLE_CATEGORIES.find((c) => c.id === openStyleCategory)?.name}款：
              </span>
              {getPolaroidStylesByCategory(openStyleCategory).map((style) => {
                const isSelected = wallMode === style.id;
                return (
                  <button
                    key={style.id}
                    type="button"
                    data-testid={`polaroid-style-option-${style.id}`}
                    onClick={() => handleSelectWallPreset(style.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border whitespace-nowrap transition cursor-pointer shrink-0 ${
                      isSelected
                        ? 'bg-accent text-on-accent border-accent'
                        : 'bg-surface-2 text-ink border-line hover:border-accent'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="w-3 h-3 rounded-full border border-black/20 shrink-0 dark:hidden"
                      style={{ backgroundColor: style.swatchLight }}
                    />
                    <span
                      aria-hidden="true"
                      className="w-3 h-3 rounded-full border border-white/30 shrink-0 hidden dark:inline-block"
                      style={{ backgroundColor: style.swatchDark }}
                    />
                    <span>{style.name}</span>
                    {isSelected && <Check className="w-3 h-3" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Active Per-Card Custom Editing Banner */}
      {footprints.length > 0 && customEditing && (
        <div
          data-testid="polaroid-custom-banner"
          className="mb-4 px-3.5 py-2 rounded-2xl bg-accent/12 border border-accent/35 flex items-center justify-between gap-2 text-xs"
        >
          <div className="flex items-center gap-1.5 font-semibold text-ink">
            <Sparkles className="w-3.5 h-3.5 text-accent shrink-0" />
            <span>自訂模式中：直接點擊牆上任一張拍立得即可單獨更換樣式</span>
          </div>
          <button
            type="button"
            data-testid="polaroid-custom-done"
            onClick={handleExitCustomMode}
            className="btn-primary px-3 py-1 text-xs shrink-0"
          >
            <Check className="w-3.5 h-3.5" />
            <span>完成</span>
          </button>
        </div>
      )}

      {footprints.length === 0 ? (
        <div className="panel p-8">
          <EmptyCamp message="尚未記錄符合條件的踩點足跡，點擊右下角「＋」打卡踩點或舊照補登，點亮你的第一張拍立得吧！" />
        </div>
      ) : displayedFootprints.length === 0 ? (
        <div className="panel p-6 text-center text-xs text-ink-soft">
          找不到符合「{gallerySearch}」的足跡回憶，試試其他關鍵字吧！
        </div>
      ) : (
        <div
          ref={gridRef}
          data-testid="polaroid-gallery-grid"
          data-zoom-tier={zoomTier}
          data-morphing={isMorphing ? 'true' : 'false'}
          style={
            livePinchScale !== 1
              ? {
                  transform: `scale(${livePinchScale})`,
                  transformOrigin: '50% 0%',
                  transition: 'none',
                }
              : undefined
          }
          className={`grid ${tierStyle.gridClass} pt-1`}
        >
          {visibleFootprints.map((fp, idx) => {
            const deg = tiltFor(fp.id);
            const isConfirming = confirmDeleteFpId === fp.id;
            const baseDelayMs = Math.min(idx, 20) * 65;
            const cardStyle = resolveStyleForFootprint(fp.id, fp.extensions?.polaroidStyle);
            const isPickerOpen = customEditing && activeCardPickerId === fp.id;
            const hasTopLights = cardStyle === 'xmas-snow';
            return (
              <div
                key={fp.id}
                ref={(node) => {
                  if (node) {
                    itemRefs.current.set(fp.id, node);
                  } else {
                    itemRefs.current.delete(fp.id);
                  }
                }}
                className={`relative ${tierStyle.itemPadClass}`}
              >
                {/* Seamless Continuous Draped Hanging Cord (fades cleanly while cards FLIP-morph) */}
                <svg
                  aria-hidden="true"
                  viewBox="0 0 100 10"
                  preserveAspectRatio="none"
                  className={`pointer-events-none absolute ${tierStyle.cordClass} z-0 transition-opacity duration-300 ${
                    isMorphing ? 'opacity-0' : 'opacity-100'
                  }`}
                >
                  <path
                    d="M 0 4.2 C 20 4.2, 34 7.4, 50 7.4 C 66 7.4, 80 4.2, 100 4.2"
                    fill="none"
                    strokeWidth="1.35"
                    strokeLinecap="butt"
                    vectorEffect="non-scaling-stroke"
                    className="gallery-cord-stroke"
                  />
                </svg>

                <div
                  data-testid={`polaroid-wall-card-${fp.id}`}
                  data-polaroid-style={cardStyle}
                  onClick={() => {
                    if (customEditing) {
                      setActiveCardPickerId((prev) => {
                        const nextId = prev === fp.id ? null : fp.id;
                        setOpenCardPickerCategory(
                          nextId ? getPolaroidStyleCategory(cardStyle) : null
                        );
                        return nextId;
                      });
                      return;
                    }
                    onSelectFootprint(fp);
                  }}
                  style={
                    {
                      '--card-tilt': `${deg}deg`,
                      transform: shouldAnimateEntrance ? undefined : `rotate(${deg}deg)`,
                      animationDelay: shouldAnimateEntrance ? `${baseDelayMs}ms` : undefined,
                    } as React.CSSProperties
                  }
                  className={`group relative z-10 polaroid ${tierStyle.cardClass} ${
                    hasTopLights && zoomTier === 'large' ? 'pt-5' : ''
                  } rounded-sm border border-line/70 hover:!rotate-0 hover:-translate-y-0.5 hover:shadow-xl transition-[transform,box-shadow] duration-200 text-left flex flex-col cursor-pointer ${
                    shouldAnimateEntrance ? 'polaroid-deal-card' : ''
                  } ${customEditing ? 'ring-2 ring-dashed ring-accent/70 ring-offset-2 ring-offset-canvas' : ''}`}
                >
                  {zoomTier !== 'small' && <PolaroidFrameOverlay styleId={cardStyle} />}
                  {zoomTier !== 'small' && (
                    <PolaroidTopDecor
                      styleId={cardStyle}
                      className={zoomTier === 'large' ? 'h-5' : 'h-3.5'}
                    />
                  )}
                  {/* Wooden Clothespin Clipping Top Edge of Polaroid onto Cord */}
                  <span
                    aria-hidden="true"
                    style={{
                      animationDelay: shouldAnimateEntrance ? `${baseDelayMs + 160}ms` : undefined,
                    }}
                    className={`polaroid-clip pointer-events-none absolute ${tierStyle.clipOffsetClass} z-20 ${
                      shouldAnimateEntrance ? 'polaroid-clip-anim' : ''
                    }`}
                  >
                    <svg
                      width={tierStyle.clipWidth}
                      height={tierStyle.clipHeight}
                      viewBox="0 0 20 28"
                      fill="none"
                    >
                      {/* Upper wooden handle */}
                      <rect x="6" y="1" width="8" height="10" rx="2" fill="#d6a774" stroke="#9c6f42" strokeWidth="0.9" />
                      {/* Subtle wood grain highlight */}
                      <line x1="8.5" y1="2.5" x2="8.5" y2="10" stroke="#e9c89f" strokeWidth="1" strokeLinecap="round" opacity="0.7" />
                      {/* Metal spring coil */}
                      <rect x="4.5" y="10" width="11" height="3.2" rx="1.2" fill="#94a3b8" stroke="#475569" strokeWidth="0.8" />
                      <line x1="6.5" y1="11.6" x2="13.5" y2="11.6" stroke="#e2e8f0" strokeWidth="0.8" strokeLinecap="round" />
                      {/* Lower wooden jaw gripping the Polaroid */}
                      <path d="M5.5 13.2 H14.5 L13.8 25.2 C13.7 26.2 12.9 27 11.9 27 H8.1 C7.1 27 6.3 26.2 6.2 25.2 Z" fill="#c9955f" stroke="#8c5f35" strokeWidth="0.9" />
                      {/* Center seam between clothespin jaws */}
                      <line x1="10" y1="14" x2="10" y2="25.5" stroke="#8c5f35" strokeWidth="0.7" opacity="0.55" />
                      {/* Soft highlight on lower jaw */}
                      <line x1="8" y1="15" x2="8.2" y2="24.5" stroke="#e9c89f" strokeWidth="0.9" strokeLinecap="round" opacity="0.55" />
                    </svg>
                  </span>
                  {onDeleteFootprint &&
                    (isConfirming ? (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className={`absolute ${tierStyle.confirmWrapClass} z-10 inline-flex items-center gap-1 bg-paper/95 border border-danger/40 rounded-full shadow-sm`}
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
                        className={`absolute ${tierStyle.deleteBtnClass} z-10 rounded-full bg-paper/90 text-paper-ink/70 hover:text-danger hover:bg-paper shadow-xs transition cursor-pointer`}
                      >
                        <Trash2 className={tierStyle.deleteIconClass} />
                      </button>
                    ))}
                  <div
                    data-polaroid-photo="true"
                    className={`aspect-[4/3] w-full bg-surface-2 rounded-xs overflow-hidden ${tierStyle.photoWrapClass} relative`}
                  >
                    {fp.photos[0] ? (
                      <img
                        src={fp.photos[0].url}
                        alt={fp.title}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-accent">
                        <Tent className={`${tierStyle.placeholderIconClass} text-accent/60`} />
                      </div>
                    )}
                    {fp.weather && (
                      <span
                        className={`absolute ${tierStyle.weatherClass} bg-paper/90 text-paper-ink font-medium rounded-full shadow-xs`}
                      >
                        {fp.weather.icon} {fp.weather.tempC}°C
                      </span>
                    )}
                  </div>
                  <div className={`font-display font-bold ${tierStyle.titleClass} text-paper-ink truncate`}>
                    {fp.title}
                  </div>
                  <div className={`${tierStyle.metaClass} text-paper-ink/65 truncate`}>
                    {fp.visitedAt.slice(0, 10)} · {fp.cityName || fp.countryCode || '已踩點'}
                  </div>

                  {zoomTier !== 'small' && cardStyle !== 'classic' && (
                    <PolaroidChinArt
                      styleId={cardStyle}
                      compact
                      className={zoomTier === 'large' ? 'h-9 mt-1' : 'h-6 mt-0.5'}
                    />
                  )}

                  {/* Per-Card Categorized Style Picker Popover (only accessible in Custom Editing mode) */}
                  {isPickerOpen && (
                    <div
                      data-testid={`polaroid-card-picker-${fp.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="absolute inset-1.5 z-30 rounded-md bg-surface/95 backdrop-blur-md border border-line shadow-lg p-2 flex flex-col justify-start gap-1 overflow-y-auto"
                    >
                      <div className="flex items-center justify-between text-[10px] font-bold text-ink-soft px-1 pb-0.5 border-b border-line shrink-0">
                        <span>選擇此張樣式</span>
                        <button
                          type="button"
                          aria-label="關閉單張樣式選單"
                          onClick={() => {
                            setActiveCardPickerId(null);
                            setOpenCardPickerCategory(null);
                          }}
                          className="text-ink-faint hover:text-ink cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>

                      <button
                        type="button"
                        data-testid={`polaroid-card-picker-option-${fp.id}-classic`}
                        onClick={() => {
                          setCardStyle(fp.id, 'classic');
                          setActiveCardPickerId(null);
                          setOpenCardPickerCategory(null);
                        }}
                        className={`flex items-center justify-between gap-1.5 px-2 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer shrink-0 ${
                          cardStyle === 'classic'
                            ? 'bg-accent text-on-accent'
                            : 'text-ink hover:bg-surface-2'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 truncate">
                          <span
                            aria-hidden="true"
                            className="w-2.5 h-2.5 rounded-full border border-black/20 shrink-0 dark:hidden"
                            style={{ backgroundColor: classicStyleMeta.swatchLight }}
                          />
                          <span
                            aria-hidden="true"
                            className="w-2.5 h-2.5 rounded-full border border-white/30 shrink-0 hidden dark:inline-block"
                            style={{ backgroundColor: classicStyleMeta.swatchDark }}
                          />
                          <span className="truncate">預設</span>
                        </span>
                        {cardStyle === 'classic' && <Check className="w-3 h-3 shrink-0" />}
                      </button>

                      {POLAROID_STYLE_CATEGORIES.map((category) => {
                        const isCatOpen = openCardPickerCategory === category.id;
                        const isCatActive = getPolaroidStyleCategory(cardStyle) === category.id;
                        return (
                          <div key={category.id} className="flex flex-col gap-0.5 shrink-0">
                            <button
                              type="button"
                              data-testid={`polaroid-card-picker-category-${fp.id}-${category.id}`}
                              aria-expanded={isCatOpen}
                              onClick={() =>
                                setOpenCardPickerCategory((prev) =>
                                  prev === category.id ? null : category.id
                                )
                              }
                              className={`flex items-center justify-between gap-1.5 px-2 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                                isCatOpen
                                  ? 'bg-surface-2 text-ink'
                                  : isCatActive
                                    ? 'bg-accent/14 text-ink'
                                    : 'text-ink hover:bg-surface-2'
                              }`}
                            >
                              <span className="flex items-center gap-1.5 truncate">
                                <span
                                  aria-hidden="true"
                                  className="w-2.5 h-2.5 rounded-full border border-black/20 shrink-0 dark:hidden"
                                  style={{ backgroundColor: category.swatchLight }}
                                />
                                <span
                                  aria-hidden="true"
                                  className="w-2.5 h-2.5 rounded-full border border-white/30 shrink-0 hidden dark:inline-block"
                                  style={{ backgroundColor: category.swatchDark }}
                                />
                                <span className="truncate">{category.name}</span>
                              </span>
                              <ChevronRight
                                className={`w-3 h-3 shrink-0 transition-transform duration-150 ${
                                  isCatOpen ? 'rotate-90' : ''
                                }`}
                              />
                            </button>

                            {isCatOpen && (
                              <div className="pl-2 ml-2 border-l border-line flex flex-col gap-0.5">
                                {getPolaroidStylesByCategory(category.id).map((style) => {
                                  const active = cardStyle === style.id;
                                  return (
                                    <button
                                      key={style.id}
                                      type="button"
                                      data-testid={`polaroid-card-picker-option-${fp.id}-${style.id}`}
                                      onClick={() => {
                                        setCardStyle(fp.id, style.id);
                                        setActiveCardPickerId(null);
                                        setOpenCardPickerCategory(null);
                                      }}
                                      className={`flex items-center justify-between gap-1.5 px-2 py-1 rounded-md text-[10.5px] font-semibold transition cursor-pointer ${
                                        active
                                          ? 'bg-accent text-on-accent'
                                          : 'text-ink hover:bg-surface-2'
                                      }`}
                                    >
                                      <span className="flex items-center gap-1.5 truncate">
                                        <span
                                          aria-hidden="true"
                                          className="w-2 h-2 rounded-full border border-black/20 shrink-0 dark:hidden"
                                          style={{ backgroundColor: style.swatchLight }}
                                        />
                                        <span
                                          aria-hidden="true"
                                          className="w-2 h-2 rounded-full border border-white/30 shrink-0 hidden dark:inline-block"
                                          style={{ backgroundColor: style.swatchDark }}
                                        />
                                        <span className="truncate">{style.name}</span>
                                      </span>
                                      {active && <Check className="w-3 h-3 shrink-0" />}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {remainingCount > 0 && (
        <div ref={loadMoreRef} className="mt-6 flex justify-center">
          <button
            type="button"
            onClick={() => setVisibleCount((prev) => prev + GALLERY_PAGE_SIZE)}
            className="btn-soft px-5 py-2 text-xs"
          >
            載入更多拍立得（還有 {remainingCount} 張）
          </button>
        </div>
      )}
    </div>
  );
}
