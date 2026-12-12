// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { JourneyReplayOverlay } from '../../src/client/components/JourneyReplayOverlay';
import type { Footprint } from '../../src/shared/types';

function makeStop(id: string, title: string, visitedAt: string, cityName: string): Footprint {
  return {
    id,
    title,
    visitedAt,
    coordinates: { lat: 35.0, lng: 135.0 },
    countryCode: 'JP',
    countryName: '日本',
    cityName,
    photos: [{ id: `p-${id}`, url: `/uploads/${id}.jpg` }],
    note: `${title}的難忘回憶`,
    rating: 5,
    weather: { conditionCode: 0, conditionText: '晴朗', tempC: 21, icon: '☀️' },
    companions: [],
    tripId: null,
    tripDayId: null,
    extensions: {},
    createdAt: `${visitedAt}T10:00:00Z`,
  };
}

describe('JourneyReplayOverlay', () => {
  const stops = [
    makeStop('s1', '台北101', '2024-03-05', '台北'),
    makeStop('s2', '清水寺', '2025-11-10', '京都'),
    makeStop('s3', '晴空塔', '2026-01-20', '東京'),
  ];

  it('displays current stop details and triggers playback, speed, step, inspect, and exit callbacks', () => {
    const onTogglePlay = vi.fn();
    const onPrev = vi.fn();
    const onNext = vi.fn();
    const onSeek = vi.fn();
    const onCycleSpeed = vi.fn();
    const onInspectStop = vi.fn();
    const onExit = vi.fn();

    render(
      <JourneyReplayOverlay
        stops={stops}
        currentIndex={1}
        isPlaying={true}
        isFinished={false}
        speed={1}
        onTogglePlay={onTogglePlay}
        onPrev={onPrev}
        onNext={onNext}
        onSeek={onSeek}
        onCycleSpeed={onCycleSpeed}
        onInspectStop={onInspectStop}
        onExit={onExit}
      />
    );

    expect(screen.getByText('清水寺')).toBeInTheDocument();
    expect(screen.getByText(/2 \/ 3/)).toBeInTheDocument();
    expect(screen.getByText(/2025-11-10/)).toBeInTheDocument();
    expect(screen.getByText(/21°C/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /暫停回放/i }));
    expect(onTogglePlay).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /上一站/i }));
    expect(onPrev).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /下一站/i }));
    expect(onNext).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /切換回放速度/i }));
    expect(onCycleSpeed).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('replay-arrival-card'));
    expect(onInspectStop).toHaveBeenCalledWith(stops[1]);

    fireEvent.click(screen.getByRole('button', { name: /結束飛行回放/i }));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('shows restart action when finished and exits on Escape key', () => {
    const onTogglePlay = vi.fn();
    const onExit = vi.fn();

    render(
      <JourneyReplayOverlay
        stops={stops}
        currentIndex={2}
        isPlaying={false}
        isFinished={true}
        speed={1.5}
        onTogglePlay={onTogglePlay}
        onPrev={() => {}}
        onNext={() => {}}
        onSeek={() => {}}
        onCycleSpeed={() => {}}
        onInspectStop={() => {}}
        onExit={onExit}
      />
    );

    expect(screen.getByText('1.5x')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /重新播放旅程/i }));
    expect(onTogglePlay).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onExit).toHaveBeenCalledTimes(1);
  });
});
