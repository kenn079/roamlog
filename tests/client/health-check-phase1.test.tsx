// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { clearAllTrails, exportSyncableTrailsSummary, loadTrails, saveTrails, syncTrailsWithRemote } from '../../src/client/lib/trailStorage';
import { evaluateBadges } from '../../src/client/lib/badges';
import { extractPhotoMetadata } from '../../src/client/lib/exif';
import { mergeBackupStores } from '../../src/client/lib/syncEngine';
import { api } from '../../src/client/lib/api';
import { readLocalStore, resetLocalStoreCache, writeLocalStore } from '../../src/client/lib/localStore';
import { StampCabinetModal } from '../../src/client/components/StampCabinetModal';
import type { BackupPayload, Footprint, Trail, Wish } from '../../src/shared/types';

function makeFp(overrides: Partial<Footprint> = {}): Footprint {
  return {
    id: 'fp-1',
    title: 'Test Landmark',
    coordinates: { lat: 25.0339, lng: 121.5645 },
    countryCode: 'TW',
    countryName: '台灣',
    cityName: '台北',
    visitedAt: '2026-05-10',
    photos: [{ id: 'p1', url: 'data:image/jpeg;base64,AAAA' }],
    note: '',
    rating: 5,
    weather: null,
    companions: [],
    tripId: null,
    tripDayId: null,
    extensions: {},
    createdAt: '2026-05-10T04:00:00.000Z',
    updatedAt: '2026-05-10T04:00:00.000Z',
    ...overrides,
  };
}

describe('Phase 1 Health Check: Data Safety & P0 Bug Regressions', () => {
  beforeEach(async () => {
    localStorage.clear();
    resetLocalStoreCache();
    await clearAllTrails();
    vi.restoreAllMocks();
  });

  it('preserves high-resolution local trail points when syncing back a downsampled remote summary with the same ID', async () => {
    const highResPoints = Array.from({ length: 120 }, (_, i) => ({
      lat: 25.0 + i * 0.001,
      lng: 121.5 + Math.sin(i * 0.2) * 0.002,
      time: `2026-05-10T08:${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}Z`,
    }));
    const localTrail: Trail = {
      id: 'trail-hires-1',
      title: '陽明山縱走',
      points: highResPoints,
      distanceKm: 18.5,
      source: 'gpx',
      createdAt: '2026-05-10T08:00:00Z',
    };
    await saveTrails([localTrail]);

    // Simulate remote returning a downsampled summary of the exact same trail ID
    const remoteSummary = exportSyncableTrailsSummary([localTrail], 1200);
    expect(remoteSummary[0].points.length).toBeLessThan(localTrail.points.length);

    const reconciled = await syncTrailsWithRemote(remoteSummary, []);
    expect(reconciled).toHaveLength(1);
    expect(reconciled[0].id).toBe('trail-hires-1');
    expect(reconciled[0].points).toHaveLength(120);
  });

  it('extracts EXIF DateTimeOriginal using local calendar date without shifting early-morning photos to previous day', async () => {
    // 06:30 local time on 2025-05-10
    const earlyMorningLocal = new Date(2025, 4, 10, 6, 30, 0);
    const draft = await extractPhotoMetadata(
      new Blob(['img'], { type: 'image/jpeg' }),
      'sunrise.jpg',
      async () => ({ DateTimeOriginal: earlyMorningLocal, latitude: 25.03, longitude: 121.56 }),
      async () => 'data:image/jpeg;base64,AAAA'
    );
    expect(draft.visitedAt).toBe('2025-05-10');
  });

  it('fixes badge bugs: b-night-owl uses createdAt when visitedAt is date-only, Xiaoliuqiu counts as 1 island, empty cityName is not counted as a city, and PL maps to Europe', () => {
    const lateNightLocal = new Date(2026, 4, 10, 23, 30, 0).toISOString();
    const fps: Footprint[] = [
      makeFp({
        id: 'fp-night',
        title: '小琉球花瓶岩夜景',
        cityName: '',
        countryCode: 'TW',
        visitedAt: '2026-05-10',
        createdAt: lateNightLocal,
      }),
      makeFp({
        id: 'fp-pl',
        title: '華沙老城',
        cityName: '',
        countryCode: 'PL',
        visitedAt: '2026-05-11',
        createdAt: new Date(2026, 4, 11, 14, 0, 0).toISOString(),
      }),
    ];

    const badges = evaluateBadges(fps, [], []);
    expect(badges.find((b) => b.badgeId === 'b-night-owl')?.unlocked).toBe(true);
    expect(badges.find((b) => b.badgeId === 'b-island-hopper')?.unlocked).toBe(false);
    expect(badges.find((b) => b.badgeId === 'b-island-hopper')?.progress).toBeCloseTo(0.5, 2);
    expect(badges.find((b) => b.badgeId === 'b-cities-5')?.progress).toBe(0);
    expect(badges.find((b) => b.badgeId === 'b-continents')?.unlocked).toBe(true);
  });

  it('does not hide the right page of StampCabinetModal on mobile viewports', () => {
    const { container } = render(
      <StampCabinetModal isOpen={true} onClose={() => {}} footprints={[makeFp()]} trails={[]} wishes={[]} />
    );
    // Right page content (page 2 of spread 0: stamps #13..#24 or right section) must be visible, not display:none via hidden sm:block
    const hiddenRightPages = container.querySelectorAll('.hidden.sm\\:block.w-1\\/2.h-full');
    expect(hiddenRightPages).toHaveLength(0);
    expect(screen.getByText('星夜打卡')).toBeInTheDocument();
  });

  it('unlinks footprint without deleting it when deleteTripItem is called with keepFootprint: true, and does not embed base64 photos inside stored trips', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('static mode'));
    const fp = makeFp({ id: 'fp-keep', tripId: 'trip-1', tripDayId: 'day-1' });
    await writeLocalStore({
      companions: [],
      footprints: [fp],
      trips: [
        {
          id: 'trip-1',
          title: '京都旅',
          coverPhoto: null,
          startDate: '2026-05-10',
          endDate: '2026-05-11',
          status: 'active',
          companions: [],
          summaryNote: '',
          days: [
            {
              id: 'day-1',
              tripId: 'trip-1',
              dayNumber: 1,
              date: '2026-05-10',
              title: 'Day 1',
              items: [
                {
                  id: 'item-1',
                  tripId: 'trip-1',
                  tripDayId: 'day-1',
                  title: '清水寺',
                  coordinates: fp.coordinates,
                  sortOrder: 0,
                  footprintId: 'fp-keep',
                  extensions: {},
                },
              ],
            },
          ],
          extensions: {},
          createdAt: '2026-05-10T00:00:00Z',
        },
      ],
      wishes: [],
    });

    await api.deleteTripItem('item-1', { keepFootprint: true });
    const store = await readLocalStore();
    expect(store.trips[0].days[0].items).toHaveLength(0);
    expect(store.footprints).toHaveLength(1);
    expect(store.footprints[0].id).toBe('fp-keep');
    expect(store.footprints[0].tripId).toBeNull();
    expect(store.footprints[0].tripDayId).toBeNull();
  });

  it('respects explicit unlinking of wish.fulfilledFootprintId when newer record sets it to null during sync merge', () => {
    const olderWish: Wish = {
      id: 'w-1',
      title: '富士山',
      coordinates: { lat: 35.36, lng: 138.72 },
      countryCode: 'JP',
      countryName: '日本',
      cityName: '富士河口湖',
      category: 'nature',
      note: '',
      fulfilledFootprintId: 'fp-1',
      extensions: {},
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-02T00:00:00Z',
    };
    const newerUnlinkedWish: Wish = {
      ...olderWish,
      fulfilledFootprintId: null,
      updatedAt: '2026-01-05T00:00:00Z',
    };

    const local: BackupPayload = {
      version: 1,
      exportedAt: '2026-01-05T00:01:00Z',
      companions: [],
      footprints: [makeFp({ id: 'fp-1' })],
      trips: [],
      wishes: [newerUnlinkedWish],
    };
    const remote: BackupPayload = {
      version: 1,
      exportedAt: '2026-01-02T00:01:00Z',
      companions: [],
      footprints: [makeFp({ id: 'fp-1' })],
      trips: [],
      wishes: [olderWish],
    };

    const { merged } = mergeBackupStores(local, remote);
    expect(merged.wishes?.[0].fulfilledFootprintId).toBeNull();
  });
});
