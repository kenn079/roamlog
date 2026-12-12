import React, { useEffect } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  RotateCcw,
  X,
  MapPin,
  Tent,
  Plane,
} from 'lucide-react';
import type { Footprint } from '../../shared/types';
import type { ReplaySpeed } from '../lib/journeyReplay';

export interface JourneyReplayOverlayProps {
  stops: Footprint[];
  currentIndex: number;
  isPlaying: boolean;
  isFinished: boolean;
  speed: ReplaySpeed;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (index: number) => void;
  onCycleSpeed: () => void;
  onInspectStop: (footprint: Footprint) => void;
  onExit: () => void;
}

export function JourneyReplayOverlay({
  stops,
  currentIndex,
  isPlaying,
  isFinished,
  speed,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onCycleSpeed,
  onInspectStop,
  onExit,
}: JourneyReplayOverlayProps): React.ReactElement | null {
  const currentStop = stops[currentIndex] ?? null;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.querySelector('[data-testid="polaroid-modal-card"]')) return;
        onExit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onExit]);

  if (!currentStop) return null;

  const locationText = [
    currentStop.cityName?.split(';')[0]?.trim(),
    currentStop.countryName?.split(';')[0]?.trim() || currentStop.countryCode,
  ]
    .filter(Boolean)
    .join(' · ');

  const progressPct =
    stops.length <= 1 ? 100 : Math.round((currentIndex / (stops.length - 1)) * 100);

  return (
    <div
      data-testid="journey-replay-overlay"
      className="pointer-events-none absolute inset-x-3 bottom-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:bottom-5 z-30 flex flex-col items-center gap-2.5 w-auto sm:w-[420px] max-w-full"
    >
      {/* Floating Mini-Polaroid Arrival Preview Card */}
      <button
        key={currentStop.id}
        type="button"
        data-testid="replay-arrival-card"
        onClick={() => onInspectStop(currentStop)}
        className="pointer-events-auto view-fade-in w-full polaroid rounded-xl p-2.5 border border-line/90 shadow-lg hover:shadow-xl transition flex items-center gap-3 text-left cursor-pointer group"
      >
        <div className="w-16 h-16 sm:w-[72px] sm:h-[72px] rounded-md bg-surface-2 overflow-hidden shrink-0 border border-line/60 flex items-center justify-center relative">
          {currentStop.photos[0]?.url ? (
            <img
              src={currentStop.photos[0].url}
              alt={currentStop.title}
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
            />
          ) : (
            <Tent className="w-6 h-6 text-accent/70" />
          )}
        </div>

        <div className="flex-1 min-w-0 space-y-0.5">
          <div className="flex items-center justify-between gap-2 text-[11px] text-paper-ink/65">
            <span className="inline-flex items-center gap-1 font-bold text-accent">
              <Plane className="w-3 h-3" />
              <span>
                {currentIndex + 1} / {stops.length}
              </span>
            </span>
            <span className="tabular-nums">{currentStop.visitedAt.slice(0, 10)}</span>
          </div>

          <div className="font-display font-bold text-sm sm:text-base text-paper-ink truncate">
            {currentStop.title}
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px] text-paper-ink/70">
            <span className="inline-flex items-center gap-1 truncate">
              <MapPin className="w-3 h-3 text-accent shrink-0" />
              <span className="truncate">{locationText || '已解鎖足跡'}</span>
            </span>
            {currentStop.weather && (
              <span className="shrink-0 font-medium text-paper-ink/80">
                {currentStop.weather.icon} {currentStop.weather.tempC}°C
              </span>
            )}
          </div>

          {currentStop.note && (
            <p className="text-[11px] text-paper-ink/65 truncate pt-0.5">{currentStop.note}</p>
          )}
        </div>
      </button>

      {/* Liquid-Glass Transport Control Bar */}
      <div className="pointer-events-auto liquid-glass w-full rounded-full px-2.5 py-1.5 flex items-center gap-2 shadow-lg">
        <button
          type="button"
          aria-label="上一站"
          title="上一站"
          disabled={currentIndex <= 0}
          onClick={onPrev}
          className="p-2 rounded-full text-ink-soft hover:text-ink hover:bg-surface-2/80 disabled:opacity-35 disabled:cursor-not-allowed transition cursor-pointer shrink-0"
        >
          <SkipBack className="w-4 h-4" />
        </button>

        <button
          type="button"
          aria-label={isFinished ? '重新播放旅程' : isPlaying ? '暫停回放' : '繼續回放'}
          title={isFinished ? '重新播放' : isPlaying ? '暫停' : '播放'}
          onClick={onTogglePlay}
          className="btn-primary w-9 h-9 rounded-full flex items-center justify-center shrink-0 shadow-xs"
        >
          {isFinished ? (
            <RotateCcw className="w-4 h-4" />
          ) : isPlaying ? (
            <Pause className="w-4 h-4" />
          ) : (
            <Play className="w-4 h-4 ml-0.5" />
          )}
        </button>

        <button
          type="button"
          aria-label="下一站"
          title="下一站"
          disabled={currentIndex >= stops.length - 1}
          onClick={onNext}
          className="p-2 rounded-full text-ink-soft hover:text-ink hover:bg-surface-2/80 disabled:opacity-35 disabled:cursor-not-allowed transition cursor-pointer shrink-0"
        >
          <SkipForward className="w-4 h-4" />
        </button>

        {/* Interactive Scrubber */}
        <div className="flex-1 flex items-center gap-1.5 min-w-0 px-1">
          <div className="relative flex-1 h-5 flex items-center">
            <div className="w-full h-1.5 rounded-full bg-line overflow-hidden">
              <div
                className="h-full bg-accent rounded-full transition-[width] duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <input
              type="range"
              aria-label="回放進度"
              min={0}
              max={Math.max(0, stops.length - 1)}
              value={currentIndex}
              onChange={(e) => onSeek(Number(e.target.value))}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
          </div>
        </div>

        <button
          type="button"
          aria-label="切換回放速度"
          title="切換飛行回放速度"
          onClick={onCycleSpeed}
          className="px-2 py-1 rounded-full bg-surface-2/90 hover:bg-surface text-ink font-bold text-[11px] tabular-nums transition cursor-pointer shrink-0 min-w-[38px]"
        >
          {speed}x
        </button>

        <button
          type="button"
          aria-label="結束飛行回放"
          title="結束飛行回放 (Esc)"
          onClick={onExit}
          className="p-1.5 rounded-full text-ink-soft hover:text-danger hover:bg-danger/10 transition cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
