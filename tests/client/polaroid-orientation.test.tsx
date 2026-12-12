// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import {
  classifyPhotoAspectRatio,
  DEFAULT_POLAROID_RATIO,
  MIN_POLAROID_RATIO,
  MAX_POLAROID_RATIO,
} from '../../src/client/lib/photoOrientation';
import { PolaroidModal } from '../../src/client/components/PolaroidModal';
import type { Footprint } from '../../src/shared/types';

function setImageDimensions(img: HTMLImageElement, width: number, height: number) {
  Object.defineProperty(img, 'naturalWidth', { configurable: true, value: width });
  Object.defineProperty(img, 'naturalHeight', { configurable: true, value: height });
  fireEvent.load(img);
}

describe('photoOrientation & adaptive PolaroidModal', () => {
  it('classifies portrait, landscape, square, extreme tall/wide, and unloaded dimensions safely', () => {
    // 3:4 portrait phone photo
    const portrait = classifyPhotoAspectRatio(960, 1280);
    expect(portrait.orientation).toBe('portrait');
    expect(portrait.clampedRatio).toBeCloseTo(0.75, 3);
    expect(portrait.needsContainBackdrop).toBe(false);

    // 4:3 landscape
    const landscape = classifyPhotoAspectRatio(1280, 960);
    expect(landscape.orientation).toBe('landscape');
    expect(landscape.clampedRatio).toBeCloseTo(4 / 3, 3);
    expect(landscape.needsContainBackdrop).toBe(false);

    // 1:1 square
    const square = classifyPhotoAspectRatio(1080, 1080);
    expect(square.orientation).toBe('square');
    expect(square.clampedRatio).toBe(1);
    expect(square.needsContainBackdrop).toBe(false);

    // Ultra-tall 9:21
    const ultraTall = classifyPhotoAspectRatio(540, 1280);
    expect(ultraTall.orientation).toBe('portrait');
    expect(ultraTall.clampedRatio).toBe(MIN_POLAROID_RATIO);
    expect(ultraTall.needsContainBackdrop).toBe(true);

    // Ultra-wide panorama
    const ultraWide = classifyPhotoAspectRatio(2400, 800);
    expect(ultraWide.orientation).toBe('landscape');
    expect(ultraWide.clampedRatio).toBe(MAX_POLAROID_RATIO);
    expect(ultraWide.needsContainBackdrop).toBe(true);

    // Unloaded / zero dimensions fallback
    const fallback = classifyPhotoAspectRatio(0, 0);
    expect(fallback.orientation).toBe('landscape');
    expect(fallback.clampedRatio).toBeCloseTo(DEFAULT_POLAROID_RATIO, 3);
    expect(fallback.needsContainBackdrop).toBe(false);
  });

  it('dynamically adapts PolaroidModal frame when switching between portrait, landscape, and ultra-tall photos', () => {
    const fp: Footprint = {
      id: 'fp-mixed',
      title: '東京晴空塔',
      coordinates: { lat: 35.71, lng: 139.81 },
      countryCode: 'JP',
      countryName: '日本',
      cityName: '東京',
      visitedAt: '2026-04-01',
      photos: [
        { id: 'p-portrait', url: '/uploads/portrait.jpg', caption: '直式晴空塔' },
        { id: 'p-landscape', url: '/uploads/landscape.jpg', caption: '橫式夜景' },
        { id: 'p-ultratall', url: '/uploads/ultratall.jpg', caption: '超長直圖' },
      ],
      note: '不同角度拍的晴空塔',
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

    // Photo 1: 3:4 portrait -> portrait orientation, narrower card width (max-w-sm), no backdrop needed
    const img1 = screen.getByAltText('東京晴空塔') as HTMLImageElement;
    setImageDimensions(img1, 900, 1200);

    expect(frame).toHaveAttribute('data-orientation', 'portrait');
    expect(frame.style.aspectRatio).toBe('0.75');
    expect(modalWrapper.className).toContain('max-w-sm');
    expect(screen.queryByTestId('polaroid-photo-backdrop')).not.toBeInTheDocument();

    // Switch to Photo 2: 16:10 landscape -> expands to max-w-md and updates aspectRatio
    fireEvent.click(screen.getByRole('button', { name: /下一張照片/i }));
    const img2 = screen.getByAltText('東京晴空塔') as HTMLImageElement;
    setImageDimensions(img2, 1600, 1000);

    expect(frame).toHaveAttribute('data-orientation', 'landscape');
    expect(frame.style.aspectRatio).toBe('1.6');
    expect(modalWrapper.className).toContain('max-w-md');

    // Switch to Photo 3: ultra-tall 500x1200 -> uses object-contain + blurred backdrop so 0% is cropped
    fireEvent.click(screen.getByRole('button', { name: /下一張照片/i }));
    const img3 = screen.getByAltText('東京晴空塔') as HTMLImageElement;
    setImageDimensions(img3, 500, 1200);

    expect(frame).toHaveAttribute('data-orientation', 'portrait');
    expect(img3.className).toContain('object-contain');
    expect(screen.getByTestId('polaroid-photo-backdrop')).toBeInTheDocument();
  });
});
