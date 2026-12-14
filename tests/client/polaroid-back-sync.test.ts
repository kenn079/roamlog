// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { api } from '../../src/client/lib/api';
import { resetLocalStoreCache, writeLocalStore } from '../../src/client/lib/localStore';
import { mergeBackupStores } from '../../src/client/lib/syncEngine';
import { fitFootprintForFirestore } from '../../src/client/lib/firebaseSync';
import type { BackupPayload, Footprint } from '../../src/shared/types';

function makeFp(overrides: Partial<Footprint> = {}): Footprint {
  return {
    id: 'fp-sync-1',
    title: '鎌倉海邊',
    coordinates: { lat: 35.306, lng: 139.502 },
    countryCode: 'JP',
    countryName: '日本',
    cityName: '鎌倉',
    visitedAt: '2026-12-14',
    photos: [],
    note: '',
    rating: 5,
    weather: null,
    companions: [],
    tripId: null,
    tripDayId: null,
    extensions: { polaroidStyle: 'classic' },
    createdAt: '2026-12-14T08:00:00.000Z',
    updatedAt: '2026-12-14T08:00:00.000Z',
    ...overrides,
  };
}

describe('Polaroid back persistence & cloud sync', () => {
  beforeEach(async () => {
    localStorage.clear();
    resetLocalStoreCache();
    vi.restoreAllMocks();
  });

  it('persists patch.extensions in api.updateFootprint static fallback without dropping unpatched fields', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline static mode'));
    const initial = makeFp();
    await writeLocalStore({ companions: [], footprints: [initial], trips: [], wishes: [] });

    const nextExtensions = {
      polaroidStyle: 'classic',
      polaroidBack: {
        strokes: [{ color: '#262320', widthRatio: 0.014, path: 'M0.2000,0.3000 L0.4000,0.3500' }],
        ambientAudio: null,
        updatedAt: '2026-12-14T09:00:00.000Z',
      },
    };
    const updated = await api.updateFootprint(initial.id, { extensions: nextExtensions });
    expect(updated.extensions).toEqual(nextExtensions);

    const reloaded = await api.listFootprints();
    expect(reloaded[0].extensions).toEqual(nextExtensions);
  });

  it('detects diff and merges polaroidBack in mergeBackupStores even if front fields are unchanged', () => {
    const base = makeFp();
    const withBack = makeFp({
      updatedAt: '2026-12-14T09:00:00.000Z',
      extensions: {
        polaroidStyle: 'classic',
        polaroidBack: {
          strokes: [{ color: '#c93b2b', widthRatio: 0.014, path: 'M0.1000,0.1000 L0.5000,0.5000' }],
          ambientAudio: {
            dataUrl: 'data:audio/webm;base64,AAAA',
            mimeType: 'audio/webm',
            durationSec: 4.8,
            recordedAt: '2026-12-14T09:00:00.000Z',
          },
          updatedAt: '2026-12-14T09:00:00.000Z',
        },
      },
    });

    const localPayload: BackupPayload = {
      version: 1,
      exportedAt: '2026-12-14T09:01:00.000Z',
      companions: [],
      footprints: [withBack],
      trips: [],
    };
    const remotePayload: BackupPayload = {
      version: 1,
      exportedAt: '2026-12-14T08:01:00.000Z',
      companions: [],
      footprints: [base],
      trips: [],
    };

    const result = mergeBackupStores(localPayload, remotePayload);
    expect(result.remoteChanged).toBe(true);
    expect(result.merged.footprints[0].extensions).toEqual(withBack.extensions);
  });

  it('detects diff when only extensions.polaroidBack changes with identical timestamps', () => {
    const base = makeFp({ updatedAt: '2026-12-14T09:00:00.000Z' });
    const withBack = makeFp({
      updatedAt: '2026-12-14T09:00:00.000Z',
      extensions: {
        polaroidStyle: 'classic',
        polaroidBack: {
          strokes: [{ color: '#264b82', widthRatio: 0.014, path: 'M0.2000,0.2000 L0.3000,0.3000' }],
          ambientAudio: null,
          updatedAt: '2026-12-14T09:00:00.000Z',
        },
      },
    });

    const localPayload: BackupPayload = {
      version: 1,
      exportedAt: '2026-12-14T09:01:00.000Z',
      companions: [],
      footprints: [withBack],
      trips: [],
    };
    const remotePayload: BackupPayload = {
      version: 1,
      exportedAt: '2026-12-14T09:01:00.000Z',
      companions: [],
      footprints: [base],
      trips: [],
    };

    const result = mergeBackupStores(localPayload, remotePayload);
    expect(result.remoteChanged).toBe(true);
    expect(result.merged.footprints[0].extensions).toEqual(withBack.extensions);
  });

  it('keeps Firestore document under 850 KB even when a photo-less footprint carries oversized extensions', async () => {
    const hugeAudio = 'data:audio/webm;base64,' + 'A'.repeat(900_000);
    const oversized = makeFp({
      photos: [],
      extensions: {
        polaroidBack: {
          strokes: [{ color: '#262320', widthRatio: 0.014, path: 'M0.1000,0.1000 L0.2000,0.2000' }],
          ambientAudio: {
            dataUrl: hugeAudio,
            mimeType: 'audio/webm',
            durationSec: 5,
            recordedAt: '2026-12-14T09:00:00.000Z',
          },
          updatedAt: '2026-12-14T09:00:00.000Z',
        },
      },
    });

    const fitted = await fitFootprintForFirestore(oversized);
    expect(JSON.stringify(fitted).length).toBeLessThan(850_000);
    expect((fitted.extensions.polaroidBack as any).strokes).toHaveLength(1);
    expect((fitted.extensions.polaroidBack as any).ambientAudio).toBeNull();
  });
});
