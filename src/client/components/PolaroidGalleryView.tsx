import React, { useMemo, useState } from 'react';
import { MapPin, Trash2, Tent, Search, ArrowUpDown, X } from 'lucide-react';
import { EmptyCamp, tiltFor } from './CampDecor';
import type { Footprint } from '../../shared/types';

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
  const [gallerySort, setGallerySort] = useState<'visited-desc' | 'visited-asc' | 'rating-desc'>(
    'visited-desc'
  );

  const displayedFootprints = useMemo(() => {
    const q = gallerySearch.trim().toLowerCase();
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
  }, [footprints, gallerySearch, gallerySort]);

  return (
    <div className="view-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 mb-4 px-1">
        <div className="flex items-center gap-2">
          <h3 className="font-display text-sm sm:text-base font-bold text-ink flex items-center gap-1.5">
            <MapPin className="w-4 h-4 text-accent" />
            已解鎖地標拍立得 ({displayedFootprints.length})
          </h3>
          <span className="text-xs text-ink-faint hidden md:inline">
            點擊卡片查看與編輯回憶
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
          <EmptyCamp message="尚未記錄符合條件的踩點足跡，點擊右下角「＋」打卡踩點或舊照補登，點亮你的第一張拍立得吧！" />
        </div>
      ) : displayedFootprints.length === 0 ? (
        <div className="panel p-6 text-center text-xs text-ink-soft">
          找不到符合「{gallerySearch}」的足跡回憶，試試其他關鍵字吧！
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-x-3 gap-y-5 sm:gap-x-4 sm:gap-y-6 pt-1">
          {displayedFootprints.map((fp, idx) => {
            const deg = tiltFor(fp.id);
            const isConfirming = confirmDeleteFpId === fp.id;
            const baseDelayMs = Math.min(idx, 20) * 65;
            return (
              <div key={fp.id} className="relative pt-4">
                {/* Seamless Continuous Draped Hanging Cord (C1-smooth, zero overlap at joints) */}
                <svg
                  aria-hidden="true"
                  viewBox="0 0 100 10"
                  preserveAspectRatio="none"
                  className="pointer-events-none absolute top-[2px] -left-1.5 sm:-left-2 w-[calc(100%+0.75rem)] sm:w-[calc(100%+1rem)] h-3 z-0"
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
                  onClick={() => onSelectFootprint(fp)}
                  style={
                    {
                      '--card-tilt': `${deg}deg`,
                      animationDelay: animateEntrance ? `${baseDelayMs}ms` : undefined,
                    } as React.CSSProperties
                  }
                  className={`group relative z-10 polaroid p-2 pt-3 pb-3.5 rounded-sm border border-line/70 hover:!rotate-0 hover:-translate-y-0.5 hover:shadow-xl transition-[transform,box-shadow] duration-200 text-left flex flex-col cursor-pointer ${
                    animateEntrance ? 'polaroid-deal-card' : ''
                  }`}
                >
                  {/* Wooden Clothespin Clipping Top Edge of Polaroid onto Cord */}
                  <span
                    aria-hidden="true"
                    style={{
                      animationDelay: animateEntrance ? `${baseDelayMs + 160}ms` : undefined,
                    }}
                    className={`polaroid-clip pointer-events-none absolute -top-[16px] z-20 ${
                      animateEntrance ? 'polaroid-clip-anim' : ''
                    }`}
                  >
                    <svg width="20" height="28" viewBox="0 0 20 28" fill="none">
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
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
