// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { RetroImportModal } from '../../src/client/components/RetroImportModal';
import { PolaroidModal } from '../../src/client/components/PolaroidModal';
import { api } from '../../src/client/lib/api';
import type { Footprint } from '../../src/shared/types';

vi.mock('../../src/client/lib/exif', () => ({
  extractPhotoMetadata: vi.fn().mockResolvedValue({
    id: 'draft-1',
    suggestedTitle: 'IMG_001',
    coordinates: { lat: 25.0339, lng: 121.5645 },
    visitedAt: '2025-10-01',
    dataUrl: 'data:image/jpeg;base64,/9j/4AAQ',
  }),
}));

vi.mock('../../src/client/lib/api', () => ({
  isSafePhotoUrl: vi.fn().mockReturnValue(true),
  api: {
    searchPlaces: vi.fn(),
    enrich: vi.fn(),
    uploadPhoto: vi.fn().mockResolvedValue({
      id: 'photo-1',
      url: '/uploads/p1.jpg',
      caption: 'IMG_001',
    }),
    createFootprint: vi.fn().mockResolvedValue({ id: 'fp-created' }),
    addLiveTripCheckIn: vi.fn(),
  },
}));

describe('Location re-search after adding photos', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('allows changing an already-located photo location via place search in RetroImportModal', async () => {
    vi.mocked(api.enrich)
      .mockResolvedValueOnce({
        weather: { conditionCode: 0, conditionText: '晴朗', tempC: 28, icon: '☀️' },
        geo: { countryCode: 'TW', countryName: '台灣', cityName: '台北', displayName: '台北, 台灣' },
      })
      .mockResolvedValueOnce({
        weather: { conditionCode: 1, conditionText: '晴時多雲', tempC: 20, icon: '🌤️' },
        geo: { countryCode: 'JP', countryName: '日本', cityName: '東京', displayName: '東京, 日本' },
      });

    vi.mocked(api.searchPlaces).mockResolvedValue([
      {
        title: '東京鐵塔',
        displayName: 'Tokyo Tower, Minato, Tokyo, Japan',
        coordinates: { lat: 35.6586, lng: 139.7454 },
        countryCode: 'JP',
        countryName: '日本',
        cityName: '東京',
      },
    ]);

    const onImported = vi.fn();
    const { container } = render(
      <RetroImportModal
        companions={[]}
        trips={[]}
        onImported={onImported}
        onClose={() => {}}
      />
    );

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['img'], 'photo.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByText(/已定位：台北/)).toBeInTheDocument();
    });

    // Click "更改定位" button to re-search location
    fireEvent.click(screen.getByRole('button', { name: /更改定位/i }));

    const searchInput = screen.getByLabelText(/重新搜尋地點/i);
    fireEvent.change(searchInput, { target: { value: '東京鐵塔' } });
    fireEvent.click(screen.getByRole('button', { name: /^搜尋$/ }));

    await waitFor(() => {
      expect(screen.getByText(/Tokyo Tower, Minato, Tokyo, Japan/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText(/Tokyo Tower, Minato, Tokyo, Japan/));

    await waitFor(() => {
      expect(screen.getByText(/已定位：東京/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /一鍵匯入已定位照片/i }));

    await waitFor(() => {
      expect(api.createFootprint).toHaveBeenCalledWith(
        expect.objectContaining({
          coordinates: { lat: 35.6586, lng: 139.7454 },
          countryCode: 'JP',
          countryName: '日本',
          cityName: '東京',
        })
      );
      expect(onImported).toHaveBeenCalled();
    });
  });

  it('allows changing coordinates via place search inside PolaroidModal edit mode', async () => {
    vi.mocked(api.searchPlaces).mockResolvedValue([
      {
        title: '大阪城',
        displayName: 'Osaka Castle, Osaka, Japan',
        coordinates: { lat: 34.6873, lng: 135.5262 },
        countryCode: 'JP',
        countryName: '日本',
        cityName: '大阪',
      },
    ]);
    vi.mocked(api.enrich).mockResolvedValue({
      weather: { conditionCode: 0, conditionText: '晴朗', tempC: 22, icon: '☀️' },
      geo: { countryCode: 'JP', countryName: '日本', cityName: '大阪', displayName: '大阪, 日本' },
    });

    const fp: Footprint = {
      id: 'fp-loc-edit',
      title: '京都小旅行',
      coordinates: { lat: 35.0116, lng: 135.7681 },
      countryCode: 'JP',
      countryName: '日本',
      cityName: '京都',
      visitedAt: '2025-11-10',
      photos: [],
      note: '',
      rating: 5,
      weather: null,
      companions: [],
      tripId: null,
      tripDayId: null,
      extensions: {},
      createdAt: '2025-11-10T00:00:00Z',
    };

    const onUpdate = vi.fn().mockResolvedValue({
      ...fp,
      coordinates: { lat: 34.6873, lng: 135.5262 },
      cityName: '大阪',
    });

    render(
      <PolaroidModal
        footprint={fp}
        onClose={() => {}}
        onDelete={() => {}}
        onUpdate={onUpdate}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /編輯足跡/i }));

    const locInput = screen.getByLabelText(/重新搜尋定位地名/i);
    fireEvent.change(locInput, { target: { value: '大阪城' } });
    fireEvent.click(screen.getByRole('button', { name: /搜尋定位/i }));

    await waitFor(() => {
      expect(screen.getByText(/Osaka Castle, Osaka, Japan/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText(/Osaka Castle, Osaka, Japan/));

    await waitFor(() => {
      expect(screen.getByLabelText(/編輯城市名稱/i)).toHaveValue('大阪');
      expect(screen.getByText(/34\.6873, 135\.5262/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /儲存變更/i }));

    await waitFor(() => {
      expect(onUpdate).toHaveBeenCalledWith(
        'fp-loc-edit',
        expect.objectContaining({
          coordinates: { lat: 34.6873, lng: 135.5262 },
          countryCode: 'JP',
          countryName: '日本',
          cityName: '大阪',
        })
      );
    });
  });
});
