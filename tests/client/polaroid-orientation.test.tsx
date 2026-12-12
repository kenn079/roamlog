// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import {
  classifyPhotoAspectRatio,
  PORTRAIT_POLAROID_RATIO,
  SQUARE_POLAROID_RATIO,
  LANDSCAPE_POLAROID_RATIO,
} from '../../src/client/lib/photoOrientation';
import { PolaroidModal } from '../../src/client/components/PolaroidModal';
import type { Footprint } from '../../src/shared/types';

function setImageDimensions(img: HTMLImageElement, width: number, height: number) {
  Object.defineProperty(img, 'naturalWidth', { configurable: true, value: width });
  Object.defineProperty(img, 'naturalHeight', { configurable: true, value: height });
  fireEvent.load(img);
}

describe('photoOrientation & fixed 3-format PolaroidModal', () => {
  it('snaps any photo to one of three fixed Polaroid ratios (3:4 portrait, 1:1 square, 4:3 landscape)', () => {
    // 3:4 portrait and ultra-tall 9:21 both snap to fixed 3:4
    const p1 = classifyPhotoAspectRatio(960, 1280);
    expect(p1.orientation).toBe('portrait');
    expect(p1.frameRatio).toBe(PORTRAIT_POLAROID_RATIO);

    const pTall = classifyPhotoAspectRatio(540, 1280);
    expect(pTall.orientation).toBe('portrait');
    expect(pTall.frameRatio).toBe(PORTRAIT_POLAROID_RATIO);

    // 1:1 square snaps to fixed 1:1
    const sq = classifyPhotoAspectRatio(1080, 1080);
    expect(sq.orientation).toBe('square');
    expect(sq.frameRatio).toBe(SQUARE_POLAROID_RATIO);

    // 4:3 and ultra-wide 21:9 both snap to fixed 4:3
    const l1 = classifyPhotoAspectRatio(1280, 960);
    expect(l1.orientation).toBe('landscape');
    expect(l1.frameRatio).toBe(LANDSCAPE_POLAROID_RATIO);

    const lWide = classifyPhotoAspectRatio(2400, 800);
    expect(lWide.orientation).toBe('landscape');
    expect(lWide.frameRatio).toBe(LANDSCAPE_POLAROID_RATIO);

    // Unloaded / zero dimensions safely fall back to landscape 4:3
    const fallback = classifyPhotoAspectRatio(0, 0);
    expect(fallback.orientation).toBe('landscape');
    expect(fallback.frameRatio).toBe(LANDSCAPE_POLAROID_RATIO);
  });

  it('switches PolaroidModal cleanly between fixed 3:4 portrait, 1:1 square, and 4:3 landscape frames with object-cover', () => {
    const fp: Footprint = {
      id: 'fp-mixed',
      title: '東京晴空塔',
      coordinates: { lat: 35.71, lng: 139.81 },
      countryCode: 'JP',
      countryName: '日本',
      cityName: '東京',
      visitedAt: '2026-04-01',
      photos: [
        { id: 'p-portrait', url: '/uploads/portrait.jpg', caption: '超長直照' },
        { id: 'p-square', url: '/uploads/square.jpg', caption: '方圖' },
        { id: 'p-landscape', url: '/uploads/landscape.jpg', caption: '寬景橫照' },
      ],
      note: '不同比例的照片',
      rating: 5,
      weather: null,
      companions: [],
      tripId: null,
      tripDayId: null,
      extensions: {},
      createdAt: '2026-04-01T10:00:00Z',
    };

    render(<PolaroidModal footprint={fp} onClose={() => {}} onDelete={() => {}} />);

    const frame = screen.getByTestId('polaroid-photo-frame');
    const modalWrapper = screen.getByTestId('polaroid-modal-wrapper');

    // Photo 1: 9:16 portrait -> snapped to fixed 3:4 (0.75), compact width max-w-sm, clean object-cover
    const img1 = screen.getByAltText('東京晴空塔') as HTMLImageElement;
    setImageDimensions(img1, 720, 1280);
    expect(frame).toHaveAttribute('data-orientation', 'portrait');
    expect(frame.style.aspectRatio).toBe('0.75');
    expect(modalWrapper.className).toContain('max-w-sm');
    expect(img1.className).toContain('object-cover');

    // Photo 2: 1:1 square -> snapped to fixed 1:1 (1), compact width max-w-sm
    fireEvent.click(screen.getByRole('button', { name: /下一張照片/i }));
    const img2 = screen.getByAltText('東京晴空塔') as HTMLImageElement;
    setImageDimensions(img2, 1080, 1080);
    expect(frame).toHaveAttribute('data-orientation', 'square');
    expect(frame.style.aspectRatio).toBe('1');
    expect(modalWrapper.className).toContain('max-w-sm');
    expect(img2.className).toContain('object-cover');

    // Photo 3: 16:9 wide landscape -> snapped to fixed 4:3, wider max-w-md
    fireEvent.click(screen.getByRole('button', { name: /下一張照片/i }));
    const img3 = screen.getByAltText('東京晴空塔') as HTMLImageElement;
    setImageDimensions(img3, 1920, 1080);
    expect(frame).toHaveAttribute('data-orientation', 'landscape');
    expect(Number(frame.style.aspectRatio)).toBeCloseTo(4 / 3, 4);
    expect(modalWrapper.className).toContain('max-w-md');
    expect(img3.className).toContain('object-cover');
  });
});
