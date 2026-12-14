// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

const batchSetSpy = vi.fn();
const batchCommitSpy = vi.fn().mockResolvedValue(undefined);

vi.mock('firebase/app', () => ({
  initializeApp: vi.fn().mockReturnValue({}),
  getApps: vi.fn().mockReturnValue([]),
  getApp: vi.fn(),
}));
vi.mock('firebase/auth', () => ({
  getAuth: vi.fn().mockReturnValue({}),
  GoogleAuthProvider: vi.fn(),
  signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(),
  getRedirectResult: vi.fn(),
  signOut: vi.fn(),
  onAuthStateChanged: vi.fn(),
}));
vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn().mockReturnValue({}),
  collection: vi.fn().mockReturnValue({}),
  doc: vi.fn((_db, ...segments: string[]) => ({ path: segments.join('/') })),
  getDocs: vi.fn(),
  getDoc: vi.fn(),
  setDoc: vi.fn(),
  deleteDoc: vi.fn(),
  writeBatch: vi.fn(() => ({ set: batchSetSpy, commit: batchCommitSpy })),
  onSnapshot: vi.fn(),
}));

import { uploadToFirebase } from '../../src/client/lib/firebaseSync';
import {
  clearCityBoundaryCache,
  fetchCityBoundary,
  getCityBoundaryKey,
} from '../../src/client/lib/cityBoundaries';
import { PolaroidGalleryView } from '../../src/client/components/PolaroidGalleryView';
import { StampCabinetModal } from '../../src/client/components/StampCabinetModal';
import * as badgesMod from '../../src/client/lib/badges';
import { extractPhotoMetadata } from '../../src/client/lib/exif';
import type { BackupPayload, Footprint } from '../../src/shared/types';

function makeFp(id: string, overrides: Partial<Footprint> = {}): Footprint {
  return {
    id,
    title: `地點 ${id}`,
    coordinates: { lat: 25.03, lng: 121.56 },
    countryCode: 'TW',
    countryName: '台灣',
    cityName: '台北市',
    visitedAt: '2026-01-01',
    photos: [{ id: `p-${id}`, url: 'data:image/jpeg;base64,AA==' }],
    note: '',
    rating: 5,
    weather: null,
    companions: [],
    tripId: null,
    tripDayId: null,
    extensions: {},
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('Phase 3 Health Check: Scale, Incremental Sync & Performance', () => {
  beforeEach(() => {
    localStorage.clear();
    clearCityBoundaryCache();
    batchSetSpy.mockClear();
    batchCommitSpy.mockClear();
  });

  it('uploads only changed documents to Firestore when previous remote snapshot is provided', async () => {
    const unchanged = makeFp('fp-same');
    const oldChanged = makeFp('fp-diff', { note: 'v1', updatedAt: '2026-01-01T00:00:00Z' });
    const newChanged = makeFp('fp-diff', { note: 'v2', updatedAt: '2026-01-02T00:00:00Z' });

    const remote: BackupPayload = {
      version: 1,
      exportedAt: '2026-01-01T00:00:00Z',
      companions: [],
      footprints: [unchanged, oldChanged],
      trips: [],
      wishes: [],
      trails: [],
    };
    const merged: BackupPayload = {
      version: 1,
      exportedAt: '2026-01-02T00:00:00Z',
      companions: [],
      footprints: [unchanged, newChanged],
      trips: [],
      wishes: [],
      trails: [],
    };

    await uploadToFirebase('u-1', merged, remote);

    const writtenPaths = batchSetSpy.mock.calls.map((c) => c[0]?.path);
    expect(writtenPaths).toContain('users/u-1/footprints/fp-diff');
    expect(writtenPaths).not.toContain('users/u-1/footprints/fp-same');
  });

  it('negative-caches Nominatim city boundary misses so missing polygons are not re-fetched repeatedly', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ geojson: { type: 'Point', coordinates: [121.5, 25.0] } }),
    });

    const target = {
      key: getCityBoundaryKey('未知小村', 'TW'),
      name: '未知小村',
      countryCode: 'TW',
      center: { lat: 24.1, lng: 121.1 },
    };

    const first = await fetchCityBoundary(target, mockFetch as unknown as typeof fetch);
    expect(first).toBeNull();
    const callsAfterFirst = mockFetch.mock.calls.length;
    expect(callsAfterFirst).toBeGreaterThan(0);

    const second = await fetchCityBoundary(target, mockFetch as unknown as typeof fetch);
    expect(second).toBeNull();
    expect(mockFetch.mock.calls.length).toBe(callsAfterFirst);
  });

  it('renders lazy-loaded gallery images and paginates large 100+ polaroid walls with a Load More button', () => {
    const manyFootprints = Array.from({ length: 100 }, (_, i) =>
      makeFp(`fp-${i + 1}`, { visitedAt: `2026-01-${String((i % 28) + 1).padStart(2, '0')}` })
    );

    render(
      <PolaroidGalleryView
        footprints={manyFootprints}
        onSelectFootprint={vi.fn()}
        animateEntrance={false}
      />
    );

    const initialImgs = screen.getAllByRole('img');
    expect(initialImgs.length).toBeLessThan(100);
    expect(initialImgs[0]).toHaveAttribute('loading', 'lazy');
    expect(initialImgs[0]).toHaveAttribute('decoding', 'async');

    const loadMoreBtn = screen.getByRole('button', { name: /載入更多/ });
    fireEvent.click(loadMoreBtn);
    expect(screen.getAllByRole('img').length).toBe(100);
  });

  it('skips evaluateBadges computation while StampCabinetModal is closed', () => {
    const evalSpy = vi.spyOn(badgesMod, 'evaluateBadges');
    const fps = [makeFp('fp-closed')];

    const { rerender } = render(
      <StampCabinetModal isOpen={false} onClose={vi.fn()} footprints={fps} trails={[]} />
    );
    expect(evalSpy).not.toHaveBeenCalled();

    rerender(<StampCabinetModal isOpen={true} onClose={vi.fn()} footprints={fps} trails={[]} />);
    expect(evalSpy).toHaveBeenCalledTimes(1);
    evalSpy.mockRestore();
  });

  it('does not double-count a single island when both name and coordinates match, does not negative-cache transport errors, and propagates HEIC_UNSUPPORTED from extractPhotoMetadata', async () => {
    // 1. Single Penghu visit with both name AND Penghu coordinates must count as 1 island, not 2
    const penghuFp = makeFp('fp-penghu', {
      title: '澎湖花火節',
      cityName: '澎湖縣',
      coordinates: { lat: 23.57, lng: 119.57 },
    });
    const badges = badgesMod.evaluateBadges([penghuFp], [], []);
    const islandHopper = badges.find((b) => b.badgeId === 'b-island-hopper')!;
    expect(islandHopper.unlocked).toBe(false);
    expect(islandHopper.progress).toBeCloseTo(0.5);

    // 2. Transient HTTP 429 / network failure MUST NOT be negative-cached
    const flakyFetch = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 429 })
      .mockResolvedValueOnce({ ok: false, status: 429 })
      .mockResolvedValueOnce({ ok: false, status: 429 })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          addresstype: 'city',
          geojson: {
            type: 'Polygon',
            coordinates: [[[121.4, 24.9], [121.6, 24.9], [121.6, 25.1], [121.4, 25.1], [121.4, 24.9]]],
          },
        }),
      });
    const target = {
      key: getCityBoundaryKey('暫時失敗城市', 'TW'),
      name: '暫時失敗城市',
      countryCode: 'TW',
      center: { lat: 25.0, lng: 121.5 },
    };
    expect(await fetchCityBoundary(target, flakyFetch as unknown as typeof fetch)).toBeNull();
    const recovered = await fetchCityBoundary(target, flakyFetch as unknown as typeof fetch);
    expect(recovered?.type).toBe('Polygon');

    // 3. HEIC_UNSUPPORTED propagates out of extractPhotoMetadata for RetroImportModal warning
    const fakeHeic = new File(['bad'], 'IMG_001.heic', { type: 'image/heic' });
    await expect(
      extractPhotoMetadata(
        fakeHeic,
        'IMG_001.heic',
        async () => null,
        async () => {
          throw new Error('HEIC_UNSUPPORTED');
        }
      )
    ).rejects.toThrow('HEIC_UNSUPPORTED');
  });
});
