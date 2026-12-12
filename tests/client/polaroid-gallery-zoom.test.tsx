// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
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

  it('renders clean heading "已解鎖拍立得" without subtitle hint or toolbar zoom buttons', () => {
    render(
      <PolaroidGalleryView
        footprints={makeFootprints(6)}
        onSelectFootprint={() => {}}
      />
    );

    expect(screen.getByText(/已解鎖拍立得 \(6\)/)).toBeInTheDocument();
    expect(screen.queryByText(/點擊卡片查看/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /縮小拍立得排版/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /放大拍立得排版/i })).not.toBeInTheDocument();
  });

  it('supports two steps of zoom-out and two steps of zoom-in via Ctrl+wheel anywhere on page while preserving polaroid frames and clothespins', () => {
    render(
      <PolaroidGalleryView
        footprints={makeFootprints(6)}
        onSelectFootprint={() => {}}
      />
    );

    const grid = screen.getByTestId('polaroid-gallery-grid');
    expect(grid).toHaveAttribute('data-zoom-tier', 'large');
    expect(grid.className).toContain('grid-cols-2');

    // Normal wheel (no ctrlKey) must NOT change zoom tier
    act(() => {
      document.body.dispatchEvent(
        new WheelEvent('wheel', { deltaY: 120, ctrlKey: false, bubbles: true, cancelable: true })
      );
    });
    expect(grid).toHaveAttribute('data-zoom-tier', 'large');

    let fakeNow = Date.now() + 1000;
    const origNow = Date.now;
    Date.now = () => fakeNow;
    try {
      // Zoom out step 1 (large -> medium) on surrounding background
      const e1 = new WheelEvent('wheel', { deltaY: 120, ctrlKey: true, bubbles: true, cancelable: true });
      act(() => {
        document.body.dispatchEvent(e1);
      });
      expect(e1.defaultPrevented).toBe(true);
      expect(grid).toHaveAttribute('data-zoom-tier', 'medium');
      expect(grid.className).toContain('grid-cols-3');

      // Zoom out step 2 (medium -> small)
      fakeNow += 400;
      const e2 = new WheelEvent('wheel', { deltaY: 120, ctrlKey: true, bubbles: true, cancelable: true });
      act(() => {
        document.body.dispatchEvent(e2);
      });
      expect(grid).toHaveAttribute('data-zoom-tier', 'small');
      expect(grid.className).toContain('grid-cols-4');
      expect(grid.querySelectorAll('.polaroid').length).toBe(6);
      expect(grid.querySelectorAll('.polaroid-clip').length).toBe(6);

      // Zoom in step 1 (small -> medium)
      fakeNow += 400;
      const e3 = new WheelEvent('wheel', { deltaY: -120, ctrlKey: true, bubbles: true, cancelable: true });
      act(() => {
        window.dispatchEvent(e3);
      });
      expect(grid).toHaveAttribute('data-zoom-tier', 'medium');

      // Zoom in step 2 (medium -> large)
      fakeNow += 400;
      const e4 = new WheelEvent('wheel', { deltaY: -120, ctrlKey: true, bubbles: true, cancelable: true });
      act(() => {
        window.dispatchEvent(e4);
      });
      expect(grid).toHaveAttribute('data-zoom-tier', 'large');
    } finally {
      Date.now = origNow;
    }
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
    fireEvent.touchStart(window, {
      touches: [
        { clientX: 0, clientY: 0 },
        { clientX: 200, clientY: 0 },
      ],
    });
    fireEvent.touchMove(window, {
      touches: [
        { clientX: 40, clientY: 0 },
        { clientX: 160, clientY: 0 },
      ],
    });
    fireEvent.touchEnd(window, { touches: [] });
    expect(grid).toHaveAttribute('data-zoom-tier', 'medium');

    // Pinch out: distance 100 -> 170 (ratio 1.7 > 1.28) => medium -> large
    fireEvent.touchStart(window, {
      touches: [
        { clientX: 0, clientY: 0 },
        { clientX: 100, clientY: 0 },
      ],
    });
    fireEvent.touchMove(window, {
      touches: [
        { clientX: 0, clientY: 0 },
        { clientX: 170, clientY: 0 },
      ],
    });
    fireEvent.touchEnd(window, { touches: [] });
    expect(grid).toHaveAttribute('data-zoom-tier', 'large');
  });

  it('persists zoom tier in localStorage across re-mounts', () => {
    const { unmount } = render(
      <PolaroidGalleryView
        footprints={makeFootprints(3)}
        onSelectFootprint={() => {}}
      />
    );

    let fakeNow = Date.now() + 1000;
    const origNow = Date.now;
    Date.now = () => fakeNow;
    try {
      act(() => {
        window.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, ctrlKey: true, bubbles: true, cancelable: true }));
      });
      fakeNow += 400;
      act(() => {
        window.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, ctrlKey: true, bubbles: true, cancelable: true }));
      });
    } finally {
      Date.now = origNow;
    }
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
