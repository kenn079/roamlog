// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { Footprint } from '../../src/shared/types';

vi.mock('maplibre-gl', () => ({
  default: {
    Map: vi.fn(),
    Marker: vi.fn(),
    NavigationControl: vi.fn(),
  },
}));

function makeFootprint(
  id: string,
  title: string,
  visitedAt: string,
  lat: number,
  lng: number
): Footprint {
  return {
    id,
    title,
    visitedAt,
    coordinates: { lat, lng },
    countryCode: 'JP',
    countryName: '日本',
    cityName: title,
    photos: [],
    note: `${title}筆記`,
    rating: 5,
    weather: null,
    companions: [],
    tripId: null,
    tripDayId: null,
    extensions: {},
    createdAt: `${visitedAt}T10:00:00Z`,
  };
}

describe('WorldMapView Journey Replay integration', () => {
  let WorldMapView: any;

  beforeAll(async () => {
    const mod = await import('../../src/client/components/WorldMapView');
    WorldMapView = mod.WorldMapView;
  });

  it('hides replay trigger when fewer than 2 footprints exist', () => {
    render(
      <WorldMapView
        footprints={[makeFootprint('f1', '台北101', '2024-03-05', 25.03, 121.56)]}
        visitedCountryCodes={['TW']}
        onSelectFootprint={() => {}}
      />
    );

    expect(screen.queryByRole('button', { name: /開始旅程飛行回放/i })).not.toBeInTheDocument();
  });

  it('starts chronological replay, steps through stops, pauses on card inspect, and cleanly exits', () => {
    const onSelectFootprint = vi.fn();
    const onReplayActiveChange = vi.fn();
    const unsortedFootprints = [
      makeFootprint('f2', '清水寺', '2025-11-10', 34.99, 135.78),
      makeFootprint('f3', '晴空塔', '2026-01-20', 35.71, 139.81),
      makeFootprint('f1', '台北101', '2024-03-05', 25.03, 121.56),
    ];

    render(
      <WorldMapView
        footprints={unsortedFootprints}
        visitedCountryCodes={['TW', 'JP']}
        onSelectFootprint={onSelectFootprint}
        onReplayActiveChange={onReplayActiveChange}
      />
    );

    // Start replay
    fireEvent.click(screen.getByRole('button', { name: /開始旅程飛行回放/i }));
    expect(onReplayActiveChange).toHaveBeenCalledWith(true);

    // Must begin chronologically at earliest footprint (2024-03-05 台北101)
    expect(screen.getByTestId('journey-replay-overlay')).toBeInTheDocument();
    expect(screen.getByTestId('replay-arrival-card')).toHaveTextContent('台北101');
    expect(screen.getByTestId('replay-arrival-card')).toHaveTextContent('1 / 3');

    // Step forward to stop 2 (2025-11-10 清水寺)
    fireEvent.click(screen.getByRole('button', { name: /下一站/i }));
    expect(screen.getByTestId('replay-arrival-card')).toHaveTextContent('清水寺');
    expect(screen.getByTestId('replay-arrival-card')).toHaveTextContent('2 / 3');

    // Click arrival card -> opens full polaroid AND pauses auto-advance
    fireEvent.click(screen.getByTestId('replay-arrival-card'));
    expect(onSelectFootprint).toHaveBeenCalledWith(unsortedFootprints[0]);
    expect(screen.getByRole('button', { name: /繼續回放/i })).toBeInTheDocument();

    // Exit replay -> restores normal map state
    fireEvent.click(screen.getByRole('button', { name: /結束飛行回放/i }));
    expect(screen.queryByTestId('journey-replay-overlay')).not.toBeInTheDocument();
    expect(onReplayActiveChange).toHaveBeenLastCalledWith(false);
  });
});
