import { describe, it, expect } from 'vitest';
import { mergeBackupStores } from '../../src/client/lib/syncEngine';
import type { BackupPayload, Footprint, Wish } from '../../src/shared/types';

describe('mergeBackupStores', () => {
  it('combines items from both local and remote without losing either (union)', () => {
    const localFp: Footprint = {
      id: 'fp-1',
      title: 'Local Place',
      coordinates: { lat: 25.033, lng: 121.565 },
      countryCode: 'TW',
      countryName: 'Taiwan',
      cityName: 'Taipei',
      visitedAt: '2026-10-21',
      photos: [],
      note: 'Local note',
      rating: 5,
      weather: null,
      companions: [],
      tripId: null,
      tripDayId: null,
      extensions: {},
      createdAt: '2026-10-21T00:00:00Z',
    };

    const remoteFp: Footprint = {
      id: 'fp-2',
      title: 'Remote Place',
      coordinates: { lat: 35.676, lng: 139.650 },
      countryCode: 'JP',
      countryName: 'Japan',
      cityName: 'Tokyo',
      visitedAt: '2026-10-21',
      photos: [],
      note: 'Remote note',
      rating: 4,
      weather: null,
      companions: [],
      tripId: null,
      tripDayId: null,
      extensions: {},
      createdAt: '2026-10-21T01:00:00Z',
    };

    const local: BackupPayload = {
      version: 1,
      exportedAt: '2026-10-21T00:00:00Z',
      companions: [],
      footprints: [localFp],
      trips: [],
      wishes: [],
    };

    const remote: BackupPayload = {
      version: 1,
      exportedAt: '2026-10-21T01:00:00Z',
      companions: [],
      footprints: [remoteFp],
      trips: [],
      wishes: [],
    };

    const { merged, localChanged, remoteChanged } = mergeBackupStores(local, remote);
    expect(merged.footprints.length).toBe(2);
    expect(merged.footprints.map((f) => f.id)).toContain('fp-1');
    expect(merged.footprints.map((f) => f.id)).toContain('fp-2');
    expect(localChanged).toBe(true);
    expect(remoteChanged).toBe(true);
  });

  it('preserves fulfilledFootprintId on wishes when merging', () => {
    const localWish: Wish = {
      id: 'w1',
      title: '清水寺',
      coordinates: { lat: 34.994, lng: 135.785 },
      countryCode: 'JP',
      countryName: 'Japan',
      cityName: 'Kyoto',
      category: 'attraction',
      note: '想去踩點',
      fulfilledFootprintId: 'fp-fulfilled-1',
      extensions: {},
      createdAt: '2026-10-20T00:00:00Z',
    };

    const remoteWish: Wish = {
      id: 'w1',
      title: '清水寺',
      coordinates: { lat: 34.994, lng: 135.785 },
      countryCode: 'JP',
      countryName: 'Japan',
      cityName: 'Kyoto',
      category: 'attraction',
      note: '想去踩點',
      fulfilledFootprintId: null,
      extensions: {},
      createdAt: '2026-10-20T00:00:00Z',
    };

    const local: BackupPayload = {
      version: 1,
      exportedAt: '2026-10-21T00:00:00Z',
      companions: [],
      footprints: [],
      trips: [],
      wishes: [localWish],
    };

    const remote: BackupPayload = {
      version: 1,
      exportedAt: '2026-10-21T00:00:00Z',
      companions: [],
      footprints: [],
      trips: [],
      wishes: [remoteWish],
    };

    const { merged } = mergeBackupStores(local, remote);
    expect(merged.wishes?.[0]?.fulfilledFootprintId).toBe('fp-fulfilled-1');
  });

  it('merges footprint photos without dropping distinct photos', () => {
    const localFp: Footprint = {
      id: 'fp-same',
      title: 'Tokyo Tower',
      coordinates: { lat: 35, lng: 139 },
      countryCode: 'JP',
      countryName: 'Japan',
      cityName: 'Tokyo',
      visitedAt: '2026-10-21',
      photos: [{ id: 'p1', url: 'data:image/jpeg;base64,aaa' }],
      note: '',
      rating: 5,
      weather: null,
      companions: [],
      tripId: null,
      tripDayId: null,
      extensions: {},
      createdAt: '2026-10-21T00:00:00Z',
    };

    const remoteFp: Footprint = {
      id: 'fp-same',
      title: 'Tokyo Tower',
      coordinates: { lat: 35, lng: 139 },
      countryCode: 'JP',
      countryName: 'Japan',
      cityName: 'Tokyo',
      visitedAt: '2026-10-21',
      photos: [{ id: 'p2', url: 'data:image/jpeg;base64,bbb' }],
      note: 'Added notes from phone',
      rating: 5,
      weather: null,
      companions: [],
      tripId: null,
      tripDayId: null,
      extensions: {},
      createdAt: '2026-10-21T00:00:00Z',
    };

    const local: BackupPayload = {
      version: 1,
      exportedAt: '2026-10-21T00:00:00Z',
      companions: [],
      footprints: [localFp],
      trips: [],
      wishes: [],
    };

    const remote: BackupPayload = {
      version: 1,
      exportedAt: '2026-10-21T00:00:00Z',
      companions: [],
      footprints: [remoteFp],
      trips: [],
      wishes: [],
    };

    const { merged } = mergeBackupStores(local, remote);
    expect(merged.footprints.length).toBe(1);
    expect(merged.footprints[0].photos.length).toBe(2);
    expect(merged.footprints[0].note).toBe('Added notes from phone');
  });

  it('excludes deleted item IDs so deleted records are never resurrected', () => {
    const localFp: Footprint = {
      id: 'fp-deleted-1',
      title: 'Deleted Place',
      coordinates: { lat: 25, lng: 121 },
      countryCode: 'TW',
      countryName: 'Taiwan',
      cityName: 'Taipei',
      visitedAt: '2026-10-21',
      photos: [],
      note: '',
      rating: 5,
      weather: null,
      companions: [],
      tripId: null,
      tripDayId: null,
      extensions: {},
      createdAt: '2026-10-21T00:00:00Z',
    };

    const local: BackupPayload = {
      version: 1,
      exportedAt: '2026-10-21T00:00:00Z',
      companions: [],
      footprints: [],
      trips: [],
      wishes: [],
    };

    const remote: BackupPayload = {
      version: 1,
      exportedAt: '2026-10-21T00:00:00Z',
      companions: [],
      footprints: [localFp],
      trips: [],
      wishes: [],
    };

    const deletedIds = new Set(['fp-deleted-1']);
    const { merged } = mergeBackupStores(local, remote, deletedIds);
    expect(merged.footprints.length).toBe(0);
  });

  it('detects note and rating edits via updatedAt and marks remoteChanged when local is newer', () => {
    const baseFp: Footprint = {
      id: 'fp-edit-1',
      title: 'Arashiyama',
      coordinates: { lat: 35.0094, lng: 135.667 },
      countryCode: 'JP',
      countryName: 'Japan',
      cityName: 'Kyoto',
      visitedAt: '2026-10-20',
      photos: [],
      note: 'Initial short note',
      rating: 5,
      weather: null,
      companions: [],
      tripId: null,
      tripDayId: null,
      extensions: {},
      createdAt: '2026-10-20T10:00:00Z',
      updatedAt: '2026-10-20T10:00:00Z',
    };

    const editedLocalFp: Footprint = {
      ...baseFp,
      note: 'Updated detailed travel reflection',
      rating: 4,
      updatedAt: '2026-10-22T15:30:00Z',
    };

    const local: BackupPayload = {
      version: 1,
      exportedAt: '2026-10-22T15:31:00Z',
      companions: [],
      footprints: [editedLocalFp],
      trips: [],
      wishes: [],
    };
    const remote: BackupPayload = {
      version: 1,
      exportedAt: '2026-10-20T10:01:00Z',
      companions: [],
      footprints: [baseFp],
      trips: [],
      wishes: [],
    };

    const { merged, localChanged, remoteChanged } = mergeBackupStores(local, remote);
    expect(merged.footprints[0].note).toBe('Updated detailed travel reflection');
    expect(merged.footprints[0].rating).toBe(4);
    expect(localChanged).toBe(false);
    expect(remoteChanged).toBe(true);
  });

  it('deep-merges Trip days and TripItems across devices while filtering tombstoned item IDs', () => {
    const local: BackupPayload = {
      version: 1,
      exportedAt: '2026-10-22T00:00:00Z',
      companions: [],
      footprints: [],
      wishes: [],
      trips: [
        {
          id: 'trip-1',
          title: 'Kyoto Autumn',
          coverPhoto: null,
          startDate: '2026-11-01',
          endDate: null,
          status: 'active',
          companions: [],
          summaryNote: 'Desktop summary',
          createdAt: '2026-10-20T00:00:00Z',
          updatedAt: '2026-10-22T09:00:00Z',
          extensions: {},
          days: [
            {
              id: 'day-1',
              tripId: 'trip-1',
              dayNumber: 1,
              date: '2026-11-01',
              title: 'Day 1',
              items: [
                {
                  id: 'item-1',
                  tripId: 'trip-1',
                  tripDayId: 'day-1',
                  title: 'Fushimi Inari',
                  coordinates: null,
                  sortOrder: 1,
                  footprintId: null,
                  extensions: {},
                },
                {
                  id: 'item-local-new',
                  tripId: 'trip-1',
                  tripDayId: 'day-1',
                  title: 'Uji Matcha Cafe',
                  coordinates: null,
                  sortOrder: 2,
                  footprintId: null,
                  extensions: {},
                },
              ],
            },
          ],
        },
      ],
    };

    const remote: BackupPayload = {
      version: 1,
      exportedAt: '2026-10-22T00:00:00Z',
      companions: [],
      footprints: [],
      wishes: [],
      trips: [
        {
          id: 'trip-1',
          title: 'Kyoto Autumn',
          coverPhoto: null,
          startDate: '2026-11-01',
          endDate: null,
          status: 'active',
          companions: [],
          summaryNote: '',
          createdAt: '2026-10-20T00:00:00Z',
          updatedAt: '2026-10-21T09:00:00Z',
          extensions: {},
          days: [
            {
              id: 'day-1',
              tripId: 'trip-1',
              dayNumber: 1,
              date: '2026-11-01',
              title: 'Day 1',
              items: [
                {
                  id: 'item-1',
                  tripId: 'trip-1',
                  tripDayId: 'day-1',
                  title: 'Fushimi Inari',
                  coordinates: { lat: 34.9671, lng: 135.7727 },
                  sortOrder: 1,
                  footprintId: 'fp-checkin-1',
                  extensions: {},
                },
                {
                  id: 'item-remote-new',
                  tripId: 'trip-1',
                  tripDayId: 'day-1',
                  title: 'Kiyomizu-dera',
                  coordinates: null,
                  sortOrder: 3,
                  footprintId: null,
                  extensions: {},
                },
                {
                  id: 'item-deleted',
                  tripId: 'trip-1',
                  tripDayId: 'day-1',
                  title: 'Cancelled Stop',
                  coordinates: null,
                  sortOrder: 4,
                  footprintId: null,
                  extensions: {},
                },
              ],
            },
          ],
        },
      ],
    };

    const deletedIds = new Set(['item-deleted']);
    const { merged, localChanged, remoteChanged } = mergeBackupStores(local, remote, deletedIds);
    const day1Items = merged.trips[0].days[0].items;

    expect(merged.trips[0].summaryNote).toBe('Desktop summary');
    expect(day1Items.map((i) => i.id)).toEqual(['item-1', 'item-local-new', 'item-remote-new']);
    expect(day1Items[0].footprintId).toBe('fp-checkin-1');
    expect(day1Items[0].coordinates).toEqual({ lat: 34.9671, lng: 135.7727 });
    expect(localChanged).toBe(true);
    expect(remoteChanged).toBe(true);
  });

  it('sanitizes dangling foreign keys when trips or footprints are deleted across devices', () => {
    const local: BackupPayload = {
      version: 1,
      exportedAt: '2026-10-22T00:00:00Z',
      companions: [],
      footprints: [
        {
          id: 'fp-survivor',
          title: 'Detached Footprint',
          coordinates: { lat: 25.0, lng: 121.5 },
          countryCode: 'TW',
          countryName: 'Taiwan',
          cityName: 'Taipei',
          visitedAt: '2026-10-20',
          photos: [
            { id: 'p-keep', url: 'https://example.com/1.jpg' },
            { id: 'p-removed', url: 'https://example.com/2.jpg' },
          ],
          note: '',
          rating: 5,
          weather: null,
          companions: [],
          tripId: 'trip-deleted',
          tripDayId: 'day-deleted',
          extensions: {},
          createdAt: '2026-10-20T00:00:00Z',
        },
      ],
      wishes: [
        {
          id: 'w-dangling',
          title: 'Dangling Wish',
          coordinates: { lat: 25.0, lng: 121.5 },
          countryCode: 'TW',
          countryName: 'Taiwan',
          cityName: 'Taipei',
          category: 'attraction',
          note: '',
          fulfilledFootprintId: 'fp-deleted',
          extensions: {},
          createdAt: '2026-10-19T00:00:00Z',
        },
      ],
      trips: [
        {
          id: 'trip-alive',
          title: 'Alive Trip',
          coverPhoto: null,
          startDate: null,
          endDate: null,
          status: 'active',
          companions: [],
          summaryNote: '',
          extensions: {},
          createdAt: '2026-10-20T00:00:00Z',
          days: [
            {
              id: 'day-alive',
              tripId: 'trip-alive',
              dayNumber: 1,
              date: null,
              title: 'Day 1',
              items: [
                {
                  id: 'item-with-deleted-fp',
                  tripId: 'trip-alive',
                  tripDayId: 'day-alive',
                  title: 'Deleted Check-In Stop',
                  coordinates: null,
                  sortOrder: 1,
                  footprintId: 'fp-deleted',
                  extensions: {},
                },
              ],
            },
          ],
        },
      ],
    };

    const deletedIds = new Set(['trip-deleted', 'fp-deleted', 'p-removed']);
    const { merged } = mergeBackupStores(local, local, deletedIds);

    expect(merged.footprints[0].tripId).toBeNull();
    expect(merged.footprints[0].tripDayId).toBeNull();
    expect(merged.footprints[0].photos.map((p) => p.id)).toEqual(['p-keep']);
    expect(merged.wishes?.[0].fulfilledFootprintId).toBeNull();
    expect(merged.trips[0].days[0].items).toHaveLength(0);
  });

  it('normalizes missing companions and visitedAt on legacy records without throwing', () => {
    const legacyLocal = {
      version: 1,
      exportedAt: '2026-10-20T00:00:00Z',
      companions: [],
      footprints: [
        {
          id: 'fp-legacy',
          title: 'Old Entry',
          coordinates: { lat: 25, lng: 121 },
          countryCode: 'TW',
          countryName: 'Taiwan',
          cityName: 'Taipei',
          visitedAt: undefined as unknown as string,
          photos: [],
          note: '',
          rating: 5,
          weather: null,
          companions: undefined as unknown as [],
          tripId: null,
          tripDayId: null,
          extensions: {},
          createdAt: '2026-10-01T00:00:00Z',
        },
      ],
      trips: [],
      wishes: [],
    } satisfies BackupPayload;

    const newerRemote: BackupPayload = {
      ...legacyLocal,
      footprints: [
        {
          ...legacyLocal.footprints[0],
          note: 'Updated on newer client',
          updatedAt: '2026-10-05T00:00:00Z',
        },
      ],
    };

    const { merged } = mergeBackupStores(legacyLocal, newerRemote);
    expect(Array.isArray(merged.footprints[0].companions)).toBe(true);
    expect(merged.footprints[0].visitedAt).toBe('');
  });
});
