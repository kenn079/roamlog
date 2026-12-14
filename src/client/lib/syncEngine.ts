/**
 * Non-destructive Bidirectional Sync Reconciliation Engine for RoamLog
 * Performs timestamp-aware union reconciliation across Footprints, Wishes, Trips, Companions, and Trails
 * ensuring no data or photos are lost between mobile and desktop devices,
 * while respecting tombstones (deletedIds) so deleted items are never resurrected.
 */

import type {
  BackupPayload,
  Companion,
  Footprint,
  PhotoItem,
  PolaroidPreferences,
  Trip,
  TripDay,
  TripItem,
  Wish,
  Trail,
} from '../../shared/types';

export interface MergeResult {
  merged: BackupPayload;
  hasChanges: boolean;
  localChanged: boolean;
  remoteChanged: boolean;
}

function getRecordTimestamp(item: { updatedAt?: string; createdAt?: string }): string {
  return item.updatedAt || item.createdAt || '';
}

export function mergeBackupStores(
  local: BackupPayload,
  remote: BackupPayload,
  deletedIds?: Set<string>
): MergeResult {
  const isDeleted = (id: string) => Boolean(deletedIds && deletedIds.has(id));

  const localCompanions = (local.companions || []).filter((c) => !isDeleted(c.id));
  const remoteCompanions = (remote.companions || []).filter((c) => !isDeleted(c.id));
  const mergedCompanions = mergeCompanions(localCompanions, remoteCompanions);

  const localFootprints = (local.footprints || []).filter((f) => !isDeleted(f.id));
  const remoteFootprints = (remote.footprints || []).filter((f) => !isDeleted(f.id));
  const rawMergedFootprints = mergeFootprints(localFootprints, remoteFootprints, isDeleted);

  const localWishes = (local.wishes || []).filter((w) => !isDeleted(w.id));
  const remoteWishes = (remote.wishes || []).filter((w) => !isDeleted(w.id));
  const rawMergedWishes = mergeWishes(localWishes, remoteWishes);

  const localTrips = (local.trips || []).filter((t) => !isDeleted(t.id));
  const remoteTrips = (remote.trips || []).filter((t) => !isDeleted(t.id));
  const rawMergedTrips = mergeTrips(localTrips, remoteTrips, isDeleted);

  const localTrails = (local.trails || []).filter((t) => !isDeleted(t.id));
  const remoteTrails = (remote.trails || []).filter((t) => !isDeleted(t.id));
  const mergedTrails = mergeTrails(localTrails, remoteTrails);

  // Referential integrity pass: strip any foreign keys pointing to tombstoned/deleted entities
  const validTripIds = new Set(rawMergedTrips.map((t) => t.id));
  const validTripDayIds = new Set(
    rawMergedTrips.flatMap((t) => (t.days || []).map((d) => d.id))
  );

  const mergedFootprints: Footprint[] = rawMergedFootprints.map((f) => ({
    ...f,
    tripId:
      f.tripId && !isDeleted(f.tripId) && validTripIds.has(f.tripId) ? f.tripId : null,
    tripDayId:
      f.tripDayId && !isDeleted(f.tripDayId) && validTripDayIds.has(f.tripDayId)
        ? f.tripDayId
        : null,
  }));

  const mergedWishes: Wish[] = rawMergedWishes.map((w) => ({
    ...w,
    fulfilledFootprintId:
      w.fulfilledFootprintId && !isDeleted(w.fulfilledFootprintId)
        ? w.fulfilledFootprintId
        : null,
  }));

  const mergedFpById = new Map(mergedFootprints.map((f) => [f.id, f]));
  const mergedTrips: Trip[] = rawMergedTrips.map((t) => ({
    ...t,
    days: (t.days || []).map((d) => ({
      ...d,
      items: (d.items || []).map((it) => {
        const validFpId =
          it.footprintId && !isDeleted(it.footprintId) ? it.footprintId : null;
        return {
          ...it,
          footprintId: validFpId,
          footprint: validFpId ? mergedFpById.get(validFpId) ?? it.footprint ?? null : null,
        };
      }),
    })),
  }));

  const mergedPolaroidPreferences = mergePolaroidPreferences(
    local.polaroidPreferences,
    remote.polaroidPreferences,
    isDeleted
  );

  const merged: BackupPayload = {
    version: Math.max(local.version || 1, remote.version || 1),
    exportedAt: new Date().toISOString(),
    companions: mergedCompanions,
    footprints: mergedFootprints,
    trips: mergedTrips,
    wishes: mergedWishes,
    trails: mergedTrails,
    ...(mergedPolaroidPreferences ? { polaroidPreferences: mergedPolaroidPreferences } : {}),
  };

  const localSerialized = serializeForDiff(local);
  const remoteSerialized = serializeForDiff(remote);
  const mergedSerialized = serializeForDiff(merged);

  const localChanged = localSerialized !== mergedSerialized;
  const remoteChanged = remoteSerialized !== mergedSerialized;

  return {
    merged,
    hasChanges: localChanged || remoteChanged,
    localChanged,
    remoteChanged,
  };
}

function canonicalizeJson(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeJson(item));
  }
  if (value !== null && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = canonicalizeJson((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

function serializeForDiff(payload: BackupPayload): string {
  return JSON.stringify({
    companions: (payload.companions || [])
      .map((c) => ({
        id: c.id,
        name: c.name,
        avatarColor: c.avatarColor || '',
        updatedAt: c.updatedAt || '',
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    footprints: (payload.footprints || [])
      .map((f) => ({
        id: f.id,
        title: f.title,
        lat: f.coordinates?.lat ?? 0,
        lng: f.coordinates?.lng ?? 0,
        countryCode: f.countryCode || '',
        cityName: f.cityName || '',
        visitedAt: f.visitedAt,
        note: f.note || '',
        rating: f.rating ?? null,
        tripId: f.tripId ?? null,
        tripDayId: f.tripDayId ?? null,
        updatedAt: f.updatedAt || '',
        photoIds: (f.photos || []).map((p) => p.id).sort(),
        companionIds: (f.companions || [])
          .map((c) => (typeof c === 'string' ? c : c.id))
          .sort(),
        extensions: canonicalizeJson(f.extensions || {}),
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    wishes: (payload.wishes || [])
      .map((w) => ({
        id: w.id,
        title: w.title,
        category: w.category,
        note: w.note || '',
        countryCode: w.countryCode || '',
        cityName: w.cityName || '',
        fulfilledFootprintId: w.fulfilledFootprintId || null,
        updatedAt: w.updatedAt || '',
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    trips: (payload.trips || [])
      .map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        startDate: t.startDate || null,
        endDate: t.endDate || null,
        summaryNote: t.summaryNote || '',
        updatedAt: t.updatedAt || '',
        days: (t.days || [])
          .map((d) => ({
            id: d.id,
            dayNumber: d.dayNumber,
            date: d.date || null,
            title: d.title,
            items: (d.items || []).map((it) => ({
              id: it.id,
              title: it.title,
              sortOrder: it.sortOrder,
              plannedTime: it.plannedTime || '',
              note: it.note || '',
              footprintId: it.footprintId || null,
              lat: it.coordinates?.lat ?? null,
              lng: it.coordinates?.lng ?? null,
            })),
          }))
          .sort((a, b) => a.dayNumber - b.dayNumber || a.id.localeCompare(b.id)),
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    trails: (payload.trails || [])
      .map((t) => ({
        id: t.id,
        title: t.title,
        distanceKm: t.distanceKm,
        pointsCount: (t.points || []).length,
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    polaroidPreferences: payload.polaroidPreferences
      ? {
          wallMode: payload.polaroidPreferences.wallMode || 'classic',
          customStyles: Object.entries(payload.polaroidPreferences.customStyles || {}).sort(
            ([a], [b]) => a.localeCompare(b)
          ),
        }
      : null,
  });
}

function mergePolaroidPreferences(
  local: PolaroidPreferences | undefined,
  remote: PolaroidPreferences | undefined,
  isDeleted: (id: string) => boolean
): PolaroidPreferences | undefined {
  if (!local && !remote) return undefined;

  const filterCustom = (map: Record<string, string> | undefined): Record<string, string> => {
    const out: Record<string, string> = {};
    if (!map) return out;
    for (const [k, v] of Object.entries(map)) {
      if (!isDeleted(k) && typeof v === 'string') {
        out[k] = v;
      }
    }
    return out;
  };

  if (!local && remote) {
    return {
      wallMode: remote.wallMode || 'classic',
      customStyles: filterCustom(remote.customStyles),
      updatedAt: remote.updatedAt || '',
    };
  }
  if (local && !remote) {
    return {
      wallMode: local.wallMode || 'classic',
      customStyles: filterCustom(local.customStyles),
      updatedAt: local.updatedAt || '',
    };
  }

  const localTs = local!.updatedAt || '';
  const remoteTs = remote!.updatedAt || '';
  const remoteWins = remoteTs > localTs;

  const localCustom = filterCustom(local!.customStyles);
  const remoteCustom = filterCustom(remote!.customStyles);
  const mergedCustom = remoteWins
    ? { ...localCustom, ...remoteCustom }
    : { ...remoteCustom, ...localCustom };

  return {
    wallMode: remoteWins ? remote!.wallMode || 'classic' : local!.wallMode || 'classic',
    customStyles: mergedCustom,
    updatedAt: remoteWins ? remoteTs : localTs,
  };
}

function mergeCompanions(local: Companion[], remote: Companion[]): Companion[] {
  const map = new Map<string, Companion>();

  for (const c of local) {
    map.set(c.id, { ...c });
  }

  for (const c of remote) {
    if (!map.has(c.id)) {
      map.set(c.id, { ...c });
    } else {
      const existing = map.get(c.id)!;
      const remoteNewer = (c.updatedAt || '') > (existing.updatedAt || '');
      const primary = remoteNewer ? c : existing;
      const secondary = remoteNewer ? existing : c;
      map.set(c.id, {
        ...secondary,
        ...primary,
        name: primary.name || secondary.name,
        avatarColor: primary.avatarColor || secondary.avatarColor,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
}

function mergeFootprints(
  local: Footprint[],
  remote: Footprint[],
  isDeleted: (id: string) => boolean
): Footprint[] {
  const map = new Map<string, Footprint>();

  for (const f of local) {
    map.set(f.id, {
      ...f,
      visitedAt: f.visitedAt || '',
      companions: Array.isArray(f.companions) ? f.companions : [],
      photos: (f.photos || []).filter((p) => !isDeleted(p.id)),
    });
  }

  for (const f of remote) {
    if (!map.has(f.id)) {
      map.set(f.id, {
        ...f,
        visitedAt: f.visitedAt || '',
        companions: Array.isArray(f.companions) ? f.companions : [],
        photos: (f.photos || []).filter((p) => !isDeleted(p.id)),
      });
    } else {
      const existing = map.get(f.id)!;
      const localTs = getRecordTimestamp(existing);
      const remoteTs = getRecordTimestamp(f);

      const photoMap = new Map<string, PhotoItem>();
      if (remoteTs > localTs) {
        for (const p of f.photos || []) {
          if (!isDeleted(p.id)) photoMap.set(p.id, p);
        }
        for (const p of existing.photos || []) {
          if (!isDeleted(p.id) && !photoMap.has(p.id)) {
            photoMap.set(p.id, p);
          }
        }
      } else {
        for (const p of existing.photos || []) {
          if (!isDeleted(p.id)) photoMap.set(p.id, p);
        }
        for (const p of f.photos || []) {
          if (!isDeleted(p.id) && !photoMap.has(p.id)) {
            photoMap.set(p.id, p);
          }
        }
      }

      if (localTs !== remoteTs) {
        const newer = remoteTs > localTs ? f : existing;
        const older = remoteTs > localTs ? existing : f;
        map.set(f.id, {
          ...older,
          ...newer,
          visitedAt: newer.visitedAt ?? older.visitedAt ?? '',
          companions: Array.isArray(newer.companions)
            ? newer.companions
            : Array.isArray(older.companions)
              ? older.companions
              : [],
          photos: Array.from(photoMap.values()),
          weather: newer.weather ?? older.weather ?? null,
          extensions: {
            ...(older.extensions || {}),
            ...(newer.extensions || {}),
          },
        });
      } else {
        const companionIds = Array.from(
          new Set([
            ...(existing.companions || []).map((c) => (typeof c === 'string' ? c : c.id)),
            ...(f.companions || []).map((c) => (typeof c === 'string' ? c : c.id)),
          ])
        ).map((id) => {
          const found =
            (existing.companions || []).find((c) => typeof c !== 'string' && c.id === id) ||
            (f.companions || []).find((c) => typeof c !== 'string' && c.id === id);
          return found || { id, name: id };
        });

        const existingBack = (existing.extensions?.polaroidBack ?? null) as { updatedAt?: string } | null;
        const remoteBack = (f.extensions?.polaroidBack ?? null) as { updatedAt?: string } | null;
        const mergedExtensions: Record<string, unknown> = {
          ...(f.extensions || {}),
          ...(existing.extensions || {}),
        };
        if (remoteBack && (!existingBack || (remoteBack.updatedAt || '') > (existingBack.updatedAt || ''))) {
          mergedExtensions.polaroidBack = remoteBack;
        }

        map.set(f.id, {
          ...existing,
          ...f,
          visitedAt: f.visitedAt ?? existing.visitedAt ?? '',
          photos: Array.from(photoMap.values()),
          companions: companionIds,
          note: f.note || existing.note,
          rating: existing.rating ?? f.rating ?? null,
          weather: existing.weather ?? f.weather ?? null,
          extensions: mergedExtensions,
        });
      }
    }
  }

  return Array.from(map.values()).sort((a, b) =>
    (b.visitedAt || '').localeCompare(a.visitedAt || '')
  );
}

function mergeWishes(local: Wish[], remote: Wish[]): Wish[] {
  const map = new Map<string, Wish>();

  for (const w of local) {
    map.set(w.id, { ...w });
  }

  for (const w of remote) {
    if (!map.has(w.id)) {
      map.set(w.id, { ...w });
    } else {
      const existing = map.get(w.id)!;
      const localTs = getRecordTimestamp(existing);
      const remoteTs = getRecordTimestamp(w);
      const isRemoteNewer = remoteTs > localTs;
      const fulfilledFootprintId =
        localTs !== remoteTs
          ? (isRemoteNewer ? w.fulfilledFootprintId : existing.fulfilledFootprintId) ?? null
          : existing.fulfilledFootprintId || w.fulfilledFootprintId || null;

      map.set(w.id, {
        ...(isRemoteNewer ? w : existing),
        fulfilledFootprintId,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

function mergeTripItems(
  localItems: TripItem[],
  remoteItems: TripItem[],
  remoteTripNewer: boolean,
  isDeleted: (id: string) => boolean
): TripItem[] {
  const itemMap = new Map<string, TripItem>();

  for (const item of localItems) {
    if (!isDeleted(item.id) && !(item.footprintId && isDeleted(item.footprintId))) {
      itemMap.set(item.id, { ...item });
    }
  }

  for (const rItem of remoteItems) {
    if (isDeleted(rItem.id) || (rItem.footprintId && isDeleted(rItem.footprintId))) continue;
    const existing = itemMap.get(rItem.id);
    if (!existing) {
      itemMap.set(rItem.id, { ...rItem });
    } else {
      const primary = remoteTripNewer ? rItem : existing;
      const secondary = remoteTripNewer ? existing : rItem;
      itemMap.set(rItem.id, {
        ...secondary,
        ...primary,
        coordinates: primary.coordinates ?? secondary.coordinates ?? null,
        plannedTime: primary.plannedTime || secondary.plannedTime,
        note: primary.note || secondary.note,
        footprintId: existing.footprintId || rItem.footprintId || null,
        footprint: existing.footprint ?? rItem.footprint ?? null,
      });
    }
  }

  return Array.from(itemMap.values()).sort(
    (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.id.localeCompare(b.id)
  );
}

function mergeTripDays(
  localDays: TripDay[],
  remoteDays: TripDay[],
  remoteTripNewer: boolean,
  isDeleted: (id: string) => boolean
): TripDay[] {
  const daysMap = new Map<string, TripDay>();

  for (const d of localDays) {
    if (isDeleted(d.id)) continue;
    daysMap.set(d.id, {
      ...d,
      items: (d.items || []).filter(
        (it) => !isDeleted(it.id) && !(it.footprintId && isDeleted(it.footprintId))
      ),
    });
  }

  for (const rd of remoteDays) {
    if (isDeleted(rd.id)) continue;
    const existing = daysMap.get(rd.id);
    if (!existing) {
      daysMap.set(rd.id, {
        ...rd,
        items: (rd.items || []).filter(
          (it) => !isDeleted(it.id) && !(it.footprintId && isDeleted(it.footprintId))
        ),
      });
    } else {
      const primary = remoteTripNewer ? rd : existing;
      const secondary = remoteTripNewer ? existing : rd;
      daysMap.set(rd.id, {
        ...secondary,
        ...primary,
        date: primary.date ?? secondary.date ?? null,
        items: mergeTripItems(existing.items || [], rd.items || [], remoteTripNewer, isDeleted),
      });
    }
  }

  return Array.from(daysMap.values()).sort((a, b) => a.dayNumber - b.dayNumber);
}

function mergeTrips(
  local: Trip[],
  remote: Trip[],
  isDeleted: (id: string) => boolean
): Trip[] {
  const map = new Map<string, Trip>();

  for (const t of local) {
    map.set(t.id, {
      ...t,
      days: mergeTripDays(t.days || [], [], false, isDeleted),
    });
  }

  for (const t of remote) {
    if (!map.has(t.id)) {
      map.set(t.id, {
        ...t,
        days: mergeTripDays([], t.days || [], true, isDeleted),
      });
    } else {
      const existing = map.get(t.id)!;
      const localTs = getRecordTimestamp(existing);
      const remoteTs = getRecordTimestamp(t);
      const remoteNewer = remoteTs > localTs;
      const primary = remoteNewer ? t : existing;
      const secondary = remoteNewer ? existing : t;

      map.set(t.id, {
        ...secondary,
        ...primary,
        summaryNote:
          localTs !== remoteTs
            ? primary.summaryNote
            : primary.summaryNote || secondary.summaryNote || '',
        days: mergeTripDays(existing.days || [], t.days || [], remoteNewer, isDeleted),
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

function mergeTrails(local: Trail[], remote: Trail[]): Trail[] {
  const map = new Map<string, Trail>();
  for (const t of local) map.set(t.id, { ...t });
  for (const t of remote) {
    if (!map.has(t.id)) {
      map.set(t.id, { ...t });
    }
  }
  return Array.from(map.values()).sort((a, b) => a.id.localeCompare(b.id));
}
