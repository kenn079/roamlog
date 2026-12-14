// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import {
  clusterFootprints,
  compareFootprintRecency,
  getClusterThresholdPx,
} from '../../src/client/lib/markerClusters';
import { PolaroidModal } from '../../src/client/components/PolaroidModal';
import type { Footprint } from '../../src/shared/types';

function makeFootprint(overrides: Partial<Footprint> & { id: string; title: string }): Footprint {
  return {
    coordinates: { lat: 25.0339, lng: 121.5645 },
    countryCode: 'TW',
    countryName: '台灣',
    cityName: '台北',
    visitedAt: '2025-01-01',
    photos: [],
    note: '',
    rating: 5,
    weather: null,
    companions: [],
    tripId: null,
    tripDayId: null,
    extensions: {},
    createdAt: '2025-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('Dynamic Zoom-Aware Polaroid Clustering', () => {
  it('merges footprints at the exact same location with the newest footprint on top regardless of zoom', () => {
    const older = makeFootprint({
      id: 'fp-old',
      title: '台北101 舊照',
      visitedAt: '2024-05-01',
      coordinates: { lat: 25.0339, lng: 121.5645 },
    });
    const newest = makeFootprint({
      id: 'fp-new',
      title: '台北101 最新',
      visitedAt: '2026-03-10',
      coordinates: { lat: 25.0339, lng: 121.5645 },
    });
    const mid = makeFootprint({
      id: 'fp-mid',
      title: '台北101 中間',
      visitedAt: '2025-08-20',
      coordinates: { lat: 25.0339, lng: 121.5645 },
    });

    const clustersFar = clusterFootprints([older, newest, mid], 2.5);
    expect(clustersFar).toHaveLength(1);
    expect(clustersFar[0].primary.id).toBe('fp-new');
    expect(clustersFar[0].footprints.map((f) => f.id)).toEqual(['fp-new', 'fp-mid', 'fp-old']);

    const clustersNear = clusterFootprints([older, newest, mid], 18);
    expect(clustersNear).toHaveLength(1);
    expect(clustersNear[0].primary.id).toBe('fp-new');
  });

  it('automatically merges nearby footprints when zoomed out and splits them when zoomed in', () => {
    // Taipei 101 and Xiangshan (~1.3 km apart)
    const fp1 = makeFootprint({
      id: 'fp-101',
      title: '台北101',
      visitedAt: '2025-01-01',
      coordinates: { lat: 25.0339, lng: 121.5645 },
    });
    const fp2 = makeFootprint({
      id: 'fp-xiangshan',
      title: '象山步道',
      visitedAt: '2026-02-01',
      coordinates: { lat: 25.0273, lng: 121.5761 },
    });

    // Zoomed out (city/country scale) -> merged into one stack with newest on top
    const zoomedOut = clusterFootprints([fp1, fp2], 8);
    expect(zoomedOut).toHaveLength(1);
    expect(zoomedOut[0].primary.id).toBe('fp-xiangshan');
    expect(zoomedOut[0].footprints).toHaveLength(2);

    // Zoomed in (street scale) -> split into two separate markers
    const zoomedIn = clusterFootprints([fp1, fp2], 15);
    expect(zoomedIn).toHaveLength(2);
  });

  it('sorts footprints newest-first by visitedAt then createdAt', () => {
    const a = makeFootprint({ id: 'a', title: 'A', visitedAt: '2025-05-01', createdAt: '2025-05-01T08:00:00Z' });
    const b = makeFootprint({ id: 'b', title: 'B', visitedAt: '2025-05-01', createdAt: '2025-05-01T12:00:00Z' });
    expect(compareFootprintRecency(a, b)).toBeGreaterThan(0);
    expect(getClusterThresholdPx(2)).toBeGreaterThan(0);
  });

  it('renders a stack count badge on map marker when cluster contains multiple footprints and invokes cluster callback', async () => {
    if (!window.URL.createObjectURL) {
      window.URL.createObjectURL = () => 'blob:mock';
    }
    const { createFootprintMarkerElement } = await import('../../src/client/components/WorldMapView');
    const newest = makeFootprint({ id: 'fp-2', title: '最新打卡', visitedAt: '2026-04-01' });
    const older = makeFootprint({ id: 'fp-1', title: '先前打卡', visitedAt: '2025-01-01' });
    const onSelect = vi.fn();
    const onSelectCluster = vi.fn();

    const el = createFootprintMarkerElement(newest, onSelect, [newest, older], onSelectCluster);
    expect(el.textContent).toContain('最新打卡');
    expect(el.textContent).toContain('2');
    expect(el.querySelector('[data-testid="map-cluster-badge"]')).toBeTruthy();

    fireEvent.click(el);
    expect(onSelectCluster).toHaveBeenCalledWith([newest, older]);
    expect(onSelect).not.toHaveBeenCalled();
  });
});

describe('PolaroidModal swipeable stack', () => {
  const stack: Footprint[] = [
    makeFootprint({ id: 's1', title: '最新拍立得', visitedAt: '2026-04-10', note: '第三張回憶' }),
    makeFootprint({ id: 's2', title: '第二拍立得', visitedAt: '2025-11-05', note: '第二張回憶' }),
    makeFootprint({ id: 's3', title: '最早拍立得', visitedAt: '2024-06-01', note: '第一張回憶' }),
  ];

  it('allows navigating left/right via buttons and touch swipe across stacked polaroids', () => {
    const onSelectStackFootprint = vi.fn();
    render(
      <PolaroidModal
        footprint={stack[0]}
        stack={stack}
        onSelectStackFootprint={onSelectStackFootprint}
        onClose={() => {}}
        onDelete={() => {}}
      />
    );

    expect(screen.getByRole('heading', { name: '最新拍立得' })).toBeInTheDocument();
    expect(screen.getByTestId('polaroid-stack-counter')).toHaveTextContent('1 / 3');

    // Click next polaroid button
    fireEvent.click(screen.getByRole('button', { name: /^下一張拍立得$/ }));
    expect(screen.getByRole('heading', { name: '第二拍立得' })).toBeInTheDocument();
    expect(screen.getByTestId('polaroid-stack-counter')).toHaveTextContent('2 / 3');
    expect(onSelectStackFootprint).toHaveBeenLastCalledWith(stack[1]);

    // Click dot indicator to jump to third polaroid
    fireEvent.click(screen.getByRole('button', { name: '切換至第 3 張：最早拍立得' }));
    expect(screen.getByRole('heading', { name: '最早拍立得' })).toBeInTheDocument();
    expect(screen.getByTestId('polaroid-stack-counter')).toHaveTextContent('3 / 3');

    // Click previous polaroid button to return to second polaroid
    fireEvent.click(screen.getByRole('button', { name: /^上一張拍立得$/ }));
    expect(screen.getByRole('heading', { name: '第二拍立得' })).toBeInTheDocument();
    expect(screen.getByTestId('polaroid-stack-counter')).toHaveTextContent('2 / 3');

    // Horizontal touch swipe on the card body flips the active polaroid in 3D to its back
    const card = screen.getByTestId('polaroid-modal-card');
    fireEvent.touchStart(card, { touches: [{ clientX: 260, clientY: 120 }] });
    fireEvent.touchMove(card, { touches: [{ clientX: 160, clientY: 125 }] });
    fireEvent.touchEnd(card, { changedTouches: [{ clientX: 160, clientY: 125 }] });
    expect(screen.getByTestId('polaroid-3d-rotator')).toHaveAttribute('data-face', 'back');
  });
});
