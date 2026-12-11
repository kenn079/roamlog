import React, { useState } from 'react';
import { Tent, Trees, SlidersHorizontal, Star, ChevronDown } from 'lucide-react';
import type { Companion, FootprintFilter, FootprintStats } from '../../shared/types';

export interface StatsBarProps {
  stats: FootprintStats;
  wishCount?: number;
  companions: Companion[];
  filter: FootprintFilter;
  onFilterChange: (nextFilter: FootprintFilter) => void;
  onOpenCheckIn?: () => void;
  onOpenRetroImport?: () => void;
  onOpenAddWish?: () => void;
}

const REGION_DISPLAY =
  typeof Intl !== 'undefined' && typeof Intl.DisplayNames !== 'undefined'
    ? new Intl.DisplayNames(['zh-Hant', 'en'], { type: 'region' })
    : null;

function formatCountryOption(code: string): string {
  try {
    const name = REGION_DISPLAY?.of(code.toUpperCase());
    if (name && name.toUpperCase() !== code.toUpperCase()) {
      return `${name} (${code})`;
    }
  } catch {
    // Fallback to raw code
  }
  return code;
}

export function StatsBar({
  stats,
  wishCount = 0,
  companions,
  filter,
  onFilterChange,
}: StatsBarProps): React.ReactElement {
  const [filtersExpanded, setFiltersExpanded] = useState(false);

  const activeFilterCount =
    (filter.year ? 1 : 0) +
    (filter.countryCode ? 1 : 0) +
    (filter.companionId ? 1 : 0) +
    (filter.tripId ? 1 : 0);

  const showFilters = filtersExpanded || Boolean(filter.tripId);

  return (
    <div className="space-y-2">
      {/* Slim Minimalist Stats & Filter Toggle Bar */}
      <div className="liquid-glass rounded-2xl px-3 sm:px-4 py-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 sm:gap-5 min-w-0 overflow-x-auto">
          <div className="flex items-center gap-1.5 shrink-0">
            <Tent className="w-3.5 h-3.5 text-accent shrink-0" />
            <span className="text-[11px] sm:text-xs font-medium text-ink-soft whitespace-nowrap">國家</span>
            <span
              data-testid="stat-countries"
              className="font-display text-sm sm:text-base font-black text-accent leading-none"
            >
              {stats.countryCount}
            </span>
          </div>

          <span className="text-line/70 text-xs select-none">·</span>

          <div className="flex items-center gap-1.5 shrink-0">
            <Trees className="w-3.5 h-3.5 text-moss shrink-0" />
            <span className="text-[11px] sm:text-xs font-medium text-ink-soft whitespace-nowrap">城市</span>
            <span
              data-testid="stat-cities"
              className="font-display text-sm sm:text-base font-black text-ink leading-none"
            >
              {stats.cityCount}
            </span>
          </div>

          <span className="text-line/70 text-xs select-none">·</span>

          <div className="flex items-center gap-1.5 shrink-0">
            <Star className="w-3.5 h-3.5 text-sun fill-sun/35 shrink-0" />
            <span className="text-[11px] sm:text-xs font-medium text-ink-soft whitespace-nowrap">心願</span>
            <span
              data-testid="stat-wishes"
              className="font-display text-sm sm:text-base font-black text-ink leading-none"
            >
              {wishCount}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setFiltersExpanded((v) => !v)}
          aria-expanded={showFilters}
          className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full text-xs font-semibold transition cursor-pointer shrink-0 ${
            showFilters || activeFilterCount > 0
              ? 'bg-accent/15 text-accent border border-accent/30'
              : 'bg-surface-2/80 text-ink-soft hover:text-ink border border-line/80'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>篩選</span>
          {activeFilterCount > 0 && (
            <span className="w-4 h-4 rounded-full bg-accent text-on-accent text-[10px] font-bold inline-flex items-center justify-center leading-none">
              {activeFilterCount}
            </span>
          )}
          <ChevronDown
            className={`w-3 h-3 transition-transform duration-200 ${showFilters ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {/* Collapsible Filter Drawer */}
      <div
        className={`transition-all duration-300 ease-out overflow-hidden ${
          showFilters ? 'max-h-32 opacity-100' : 'max-h-0 opacity-0 pointer-events-none'
        }`}
      >
        <div className="liquid-glass rounded-2xl px-3 py-2 flex items-center gap-1.5 sm:gap-2 flex-wrap sm:flex-nowrap text-xs text-ink">
          <select
            aria-label="篩選年份"
            value={filter.year ?? ''}
            onChange={(e) =>
              onFilterChange({ ...filter, year: e.target.value || undefined })
            }
            className="min-w-0 flex-1 sm:flex-none bg-surface-2/70 border border-line/70 rounded-full px-2.5 py-1.5 text-ink focus:outline-none cursor-pointer text-xs font-semibold truncate"
          >
            <option value="">所有年份</option>
            {stats.years.map((y) => (
              <option key={y} value={y}>
                {y} 年
              </option>
            ))}
          </select>

          <select
            aria-label="篩選國家"
            value={filter.countryCode ?? ''}
            onChange={(e) =>
              onFilterChange({ ...filter, countryCode: e.target.value || undefined })
            }
            className="min-w-0 flex-1 sm:flex-none bg-surface-2/70 border border-line/70 rounded-full px-2.5 py-1.5 text-ink focus:outline-none cursor-pointer text-xs font-semibold truncate"
          >
            <option value="">所有國家</option>
            {stats.visitedCountryCodes.map((code) => (
              <option key={code} value={code}>
                {formatCountryOption(code)}
              </option>
            ))}
          </select>

          <select
            aria-label="篩選旅伴"
            value={filter.companionId ?? ''}
            onChange={(e) =>
              onFilterChange({ ...filter, companionId: e.target.value || undefined })
            }
            className="min-w-0 flex-1 sm:flex-none bg-surface-2/70 border border-line/70 rounded-full px-2.5 py-1.5 text-ink focus:outline-none cursor-pointer text-xs font-semibold truncate"
          >
            <option value="">所有旅伴</option>
            {companions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          {activeFilterCount > 0 && !filter.tripId && (
            <button
              type="button"
              onClick={() => onFilterChange({})}
              className="px-2.5 py-1.5 rounded-full bg-surface-2 text-ink-soft hover:text-ink text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              重置
            </button>
          )}

          {filter.tripId && (
            <button
              type="button"
              onClick={() => onFilterChange({ ...filter, tripId: undefined })}
              className="px-2.5 py-1.5 rounded-full bg-accent/15 hover:bg-accent/25 text-xs text-accent font-semibold cursor-pointer whitespace-nowrap"
            >
              清除旅程篩選 ×
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
