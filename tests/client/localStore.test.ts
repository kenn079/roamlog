// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readLocalStore, writeLocalStore, resetLocalStoreCache } from '../../src/client/lib/localStore';
import { api } from '../../src/client/lib/api';

function createMockIndexedDB() {
  const records = new Map<string, unknown>();

  const mockStore = {
    get(key: string) {
      const req: Record<string, any> = { result: records.get(key) };
      queueMicrotask(() => req.onsuccess?.());
      return req;
    },
    put(value: unknown, key: string) {
      records.set(key, structuredClone(value));
      const req: Record<string, any> = {};
      queueMicrotask(() => req.onsuccess?.());
      return req;
    },
    clear() {
      records.clear();
      const req: Record<string, any> = {};
      queueMicrotask(() => req.onsuccess?.());
      return req;
    },
  };

  const mockDb = {
    objectStoreNames: { contains: () => true },
    createObjectStore: vi.fn(),
    transaction() {
      const tx: Record<string, any> = {
        objectStore: () => mockStore,
      };
      queueMicrotask(() => tx.oncomplete?.());
      return tx;
    },
  };

  const factory = {
    open() {
      const req: Record<string, any> = { result: mockDb };
      queueMicrotask(() => {
        req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
    _records: records,
  };

  return factory;
}

describe('localStore IndexedDB migration & quota resilience', () => {
  beforeEach(() => {
    localStorage.clear();
    resetLocalStoreCache();
    delete (window as any).indexedDB;
  });

  it('migrates legacy localStorage data into IndexedDB and survives localStorage QuotaExceededError', async () => {
    const legacyData = {
      companions: [{ id: 'c1', name: 'Momo' }],
      footprints: [],
      trips: [],
      wishes: [],
    };
    localStorage.setItem('roamlog_static_store_v1', JSON.stringify(legacyData));

    const mockIdb = createMockIndexedDB();
    (window as any).indexedDB = mockIdb;

    const migrated = await readLocalStore();
    expect(migrated.companions).toHaveLength(1);
    expect(migrated.companions[0].name).toBe('Momo');
    expect(mockIdb._records.get('store_v1')).toBeDefined();

    // Simulate 5MB LocalStorage quota exceeded when saving large photo payload
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('QuotaExceededError', 'QuotaExceededError');
    });

    await writeLocalStore({
      ...migrated,
      footprints: [
        {
          id: 'fp-large',
          title: '合歡山武嶺',
          coordinates: { lat: 24.137, lng: 121.275 },
          countryCode: 'TW',
          countryName: '台灣',
          cityName: '南投',
          visitedAt: '2026-11-10',
          photos: [{ id: 'p-big', url: 'data:image/jpeg;base64,' + 'A'.repeat(20000) }],
          note: '銀河超清晰',
          rating: 5,
          weather: null,
          companions: [],
          tripId: null,
          tripDayId: null,
          extensions: {},
          createdAt: '2026-11-10T00:00:00Z',
        },
      ],
    });

    resetLocalStoreCache();
    const reloaded = await readLocalStore();
    expect(reloaded.footprints).toHaveLength(1);
    expect(reloaded.footprints[0].title).toBe('合歡山武嶺');
    expect(reloaded.footprints[0].photos[0].url.length).toBeGreaterThan(20000);

    setItemSpy.mockRestore();
  });

  it('stamps updatedAt when updating footprints, wishes, and trips in static fallback mode', async () => {
    const fp = await api.createFootprint({
      title: 'Original Title',
      coordinates: { lat: 25.03, lng: 121.56 },
      countryCode: 'TW',
      countryName: '台灣',
      cityName: '台北',
      visitedAt: '2026-10-01',
      weather: { conditionCode: 0, conditionText: '晴朗', tempC: 25, icon: '☀️' },
    });
    const updatedFp = await api.updateFootprint(fp.id, { title: 'Edited Title', rating: 4 });
    expect(updatedFp.title).toBe('Edited Title');
    expect(updatedFp.updatedAt).toBeTruthy();

    const wish = await api.createWish({
      title: 'Original Wish',
      coordinates: { lat: 35.0, lng: 135.7 },
      countryCode: 'JP',
      countryName: '日本',
      cityName: '京都',
    });
    const updatedWish = await api.updateWish(wish.id, { title: 'Edited Wish', note: 'Must go!' });
    expect(updatedWish.title).toBe('Edited Wish');
    expect(updatedWish.updatedAt).toBeTruthy();

    const trip = await api.createTrip({ title: 'Original Trip', dayCount: 2 });
    const updatedTrip = await api.updateTrip(trip.id, {
      title: 'Edited Trip',
      startDate: '2026-12-20',
      status: 'completed',
      summaryNote: 'Wonderful trip',
    });
    expect(updatedTrip.title).toBe('Edited Trip');
    expect(updatedTrip.startDate).toBe('2026-12-20');
    expect(updatedTrip.status).toBe('completed');
    expect(updatedTrip.updatedAt).toBeTruthy();
  });

  it('preserves latest write in non-IDB fallback mode when localStorage overflows after an earlier snapshot and rejects SVG uploadPhoto', async () => {
    await writeLocalStore({
      companions: [{ id: 'c-v1', name: 'Snapshot V1' }],
      footprints: [],
      trips: [],
      wishes: [],
    });

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('QuotaExceededError', 'QuotaExceededError');
    });

    await writeLocalStore({
      companions: [
        { id: 'c-v1', name: 'Snapshot V1' },
        { id: 'c-v2', name: 'Snapshot V2' },
      ],
      footprints: [],
      trips: [],
      wishes: [],
    });

    const readBack = await readLocalStore();
    expect(readBack.companions.map((c) => c.id)).toEqual(['c-v1', 'c-v2']);
    setItemSpy.mockRestore();

    await expect(
      api.uploadPhoto('data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9ImFsZXJ0KDEpIj48L3N2Zz4=')
    ).rejects.toThrow();
  });
});
