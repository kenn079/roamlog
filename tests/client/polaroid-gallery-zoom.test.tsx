// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { PolaroidGalleryView } from '../../src/client/components/PolaroidGalleryView';
import type { Footprint } from '../../src/shared/types';

function makeFootprints(count: number): Footprint[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `fp-${i + 1}`,
    title: `地標 ${i + 1}`,
    coordinates: { lat: 25 + i * 0.01, lng: 121.5 + i * 0.01 },
    countryCode: 'TW',
    countryName: '台灣',
    cityName: '台北',
    visitedAt: `2026-01-${String(i + 1).padStart(2, '0')}`,
    photos: [],
    note: '',
    rating: 5,
    weather: null,
    companions: [],
    tripId: null,
    tripDayId: null,
    extensions: {},
    createdAt: `2026-01-${String(i + 1).padStart(2, '0')}T00:00:00Z`,
  }));
}

describe('PolaroidGalleryView 3-tier zoomable layout', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('supports two steps of zoom-out and two steps of zoom-in across 3 tiers while preserving polaroid frames and clothespins', () => {
    render(
      <PolaroidGalleryView
        footprints={makeFootprints(6)}
        onSelectFootprint={() => {}}
      />
    );

    const grid = screen.getByTestId('polaroid-gallery-grid');
    const zoomOutBtn = screen.getByRole('button', { name: /縮小拍立得排版/i });
    const zoomInBtn = screen.getByRole('button', { name: /放大拍立得排版/i });

    // Default tier: large
    expect(grid).toHaveAttribute('data-zoom-tier', 'large');
    expect(grid.className).toContain('grid-cols-2');
    expect(zoomInBtn).toBeDisabled();
    expect(zoomOutBtn).not.toBeDisabled();

    // Zoom out step 1 -> medium
    fireEvent.click(zoomOutBtn);
    expect(grid).toHaveAttribute('data-zoom-tier', 'medium');
    expect(grid.className).toContain('grid-cols-3');
    expect(zoomInBtn).not.toBeDisabled();
    expect(zoomOutBtn).not.toBeDisabled();

    // Zoom out step 2 -> small (densest, still polaroid cards + clothespins)
    fireEvent.click(zoomOutBtn);
    expect(grid).toHaveAttribute('data-zoom-tier', 'small');
    expect(grid.className).toContain('grid-cols-4');
    expect(zoomOutBtn).toBeDisabled();
    expect(zoomInBtn).not.toBeDisabled();
    expect(grid.querySelectorAll('.polaroid').length).toBe(6);
    expect(grid.querySelectorAll('.polaroid-clip').length).toBe(6);

    // Zoom in step 1 -> medium
    fireEvent.click(zoomInBtn);
    expect(grid).toHaveAttribute('data-zoom-tier', 'medium');

    // Zoom in step 2 -> large
    fireEvent.click(zoomInBtn);
    expect(grid).toHaveAttribute('data-zoom-tier', 'large');
    expect(zoomInBtn).toBeDisabled();
  });

  it('supports pinch-in to zoom out and pinch-out to zoom in on touch devices', () => {
    render(
      <PolaroidGalleryView
        footprints={makeFootprints(4)}
        onSelectFootprint={() => {}}
      />
    );

    const grid = screen.getByTestId('polaroid-gallery-grid');
    expect(grid).toHaveAttribute('data-zoom-tier', 'large');

    // Pinch in: distance 200 -> 120 (ratio 0.6 < 0.78) => large -> medium
    fireEvent.touchStart(grid, {
      touches: [
        { clientX: 0, clientY: 0 },
        { clientX: 200, clientY: 0 },
      ],
    });
    fireEvent.touchMove(grid, {
      touches: [
        { clientX: 40, clientY: 0 },
        { clientX: 160, clientY: 0 },
      ],
    });
    fireEvent.touchEnd(grid, { touches: [] });
    expect(grid).toHaveAttribute('data-zoom-tier', 'medium');

    // Pinch out: distance 100 -> 170 (ratio 1.7 > 1.28) => medium -> large
    fireEvent.touchStart(grid, {
      touches: [
        { clientX: 0, clientY: 0 },
        { clientX: 100, clientY: 0 },
      ],
    });
    fireEvent.touchMove(grid, {
      touches: [
        { clientX: 0, clientY: 0 },
        { clientX: 170, clientY: 0 },
      ],
    });
    fireEvent.touchEnd(grid, { touches: [] });
    expect(grid).toHaveAttribute('data-zoom-tier', 'large');
  });

  it('persists zoom tier in localStorage across re-mounts', () => {
    const { unmount } = render(
      <PolaroidGalleryView
        footprints={makeFootprints(3)}
        onSelectFootprint={() => {}}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /縮小拍立得排版/i }));
    fireEvent.click(screen.getByRole('button', { name: /縮小拍立得排版/i }));
    expect(localStorage.getItem('roamlog_gallery_zoom')).toBe('small');

    unmount();

    render(
      <PolaroidGalleryView
        footprints={makeFootprints(3)}
        onSelectFootprint={() => {}}
      />
    );
    expect(screen.getByTestId('polaroid-gallery-grid')).toHaveAttribute('data-zoom-tier', 'small');
  });
});
