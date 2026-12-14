import type {
  BackupPayload,
  Companion,
  Coordinates,
  CreateFootprintInput,
  CreateTripInput,
  CreateWishInput,
  Footprint,
  FootprintFilter,
  FootprintStats,
  PhotoItem,
  Trip,
  TripDay,
  TripItem,
  WeatherInfo,
  Wish,
} from '../../shared/types';
import { compressImage } from './image';
import { readLocalStore, writeLocalStore, type StaticLocalStore } from './localStore';

type LocalStore = StaticLocalStore;

function uid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

async function localCreateWish(store: LocalStore, input: CreateWishInput): Promise<Wish> {
  const wish: Wish = {
    id: uid(),
    title: input.title.trim(),
    coordinates: input.coordinates,
    countryCode: (input.countryCode || '').toUpperCase(),
    countryName: input.countryName || '',
    cityName: input.cityName || '',
    category: input.category || 'other',
    note: input.note || '',
    fulfilledFootprintId: null,
    extensions: input.extensions ?? {},
    createdAt: new Date().toISOString(),
  };
  store.wishes.unshift(wish);
  await writeLocalStore(store);
  return wish;
}

function normalizeDate(visitedAt: string): string {
  const trimmed = (visitedAt || '').trim();
  if (/^\d{4}-\d{2}$/.test(trimmed)) return `${trimmed}-01`;
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  const d = new Date(trimmed);
  if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  return new Date().toISOString().slice(0, 10);
}

function wmoToWeather(code: number, tempC: number): WeatherInfo {
  const rounded = Math.round(tempC);
  if (code === 0) return { conditionCode: code, conditionText: '晴朗', tempC: rounded, icon: '☀️' };
  if (code === 1 || code === 2)
    return { conditionCode: code, conditionText: '晴時多雲', tempC: rounded, icon: '🌤️' };
  if (code === 3) return { conditionCode: code, conditionText: '陰天', tempC: rounded, icon: '☁️' };
  if (code >= 45 && code <= 48)
    return { conditionCode: code, conditionText: '起霧', tempC: rounded, icon: '🌫️' };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82))
    return { conditionCode: code, conditionText: '降雨', tempC: rounded, icon: '🌧️' };
  if ((code >= 71 && code <= 77) || (code >= 85 && code <= 86))
    return { conditionCode: code, conditionText: '降雪', tempC: rounded, icon: '❄️' };
  if (code >= 95) return { conditionCode: code, conditionText: '雷雨', tempC: rounded, icon: '⛈️' };
  return { conditionCode: code, conditionText: '多雲', tempC: rounded, icon: '⛅' };
}

async function browserEnrich(coordinates: Coordinates, visitedAt: string) {
  const dateStr = normalizeDate(visitedAt);
  let weather: WeatherInfo | null = null;
  let geo: {
    countryCode: string;
    countryName: string;
    cityName: string;
    displayName: string;
  } | null = null;

  try {
    const visitMs = new Date(`${dateStr}T00:00:00Z`).getTime();
    const daysAgo = (Date.now() - visitMs) / (1000 * 60 * 60 * 24);
    const baseUrl =
      daysAgo > 5
        ? 'https://archive-api.open-meteo.com/v1/archive'
        : 'https://api.open-meteo.com/v1/forecast';
    const wRes = await fetch(
      `${baseUrl}?latitude=${coordinates.lat}&longitude=${coordinates.lng}&start_date=${dateStr}&end_date=${dateStr}&daily=weather_code,temperature_2m_max&timezone=auto`
    );
    if (wRes.ok) {
      const wData = await wRes.json();
      const code = wData.daily?.weather_code?.[0];
      const temp = wData.daily?.temperature_2m_max?.[0];
      if (code !== undefined && code !== null && temp !== undefined && temp !== null) {
        weather = wmoToWeather(Number(code), Number(temp));
      }
    }
  } catch {
    // Ignore weather error
  }

  try {
    const gRes = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${coordinates.lat}&lon=${coordinates.lng}&zoom=14&addressdetails=1&accept-language=zh-TW,zh,en`
    );
    if (gRes.ok) {
      const gData = await gRes.json();
      const addr = gData.address ?? {};
      const countryCode = (addr.country_code || '').toUpperCase();
      const countryName = addr.country || '';
      const cityName =
        addr.city || addr.town || addr.county || addr.state || addr.village || '';
      geo = {
        countryCode,
        countryName,
        cityName,
        displayName: gData.display_name || cityName || countryName,
      };
    }
  } catch {
    // Ignore reverse geocode error
  }

  return { weather, geo };
}

async function browserSearchPlaces(query: string) {
  const q = query.trim();
  if (!q) return [];
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=6&accept-language=zh-TW,zh,en&q=${encodeURIComponent(q)}`
    );
    if (!res.ok) return [];
    const items = (await res.json()) as Array<{
      name?: string;
      display_name?: string;
      lat: string;
      lon: string;
      address?: Record<string, string>;
    }>;
    return items.map((item) => {
      const addr = item.address ?? {};
      const firstSegment = (item.display_name || '').split(',')[0]?.trim();
      return {
        title: item.name || firstSegment || q,
        displayName: item.display_name || q,
        coordinates: { lat: Number(item.lat), lng: Number(item.lon) },
        countryCode: (addr.country_code || '').toUpperCase(),
        countryName: addr.country || '',
        cityName:
          addr.city || addr.town || addr.county || addr.state || addr.village || '',
      };
    });
  } catch {
    return [];
  }
}

function isStaticHost(): boolean {
  return (
    typeof window !== 'undefined' &&
    (window.location.hostname.endsWith('github.io') || window.location.protocol === 'file:')
  );
}

export function isSafePhotoUrl(url: string): boolean {
  if (!url || typeof url !== 'string') return false;
  if (/^data:/i.test(url)) {
    return /^data:image\/(jpeg|jpg|png|webp|gif|avif|heic|heif);base64,[a-z0-9+/=\s]+$/i.test(
      url
    );
  }
  return /^(\/uploads\/|https?:\/\/|blob:)/i.test(url);
}

async function requestOrFallback<T>(
  url: string,
  init: RequestInit | undefined,
  fallbackFn: () => T | Promise<T>
): Promise<T> {
  if (isStaticHost()) {
    return fallbackFn();
  }
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
      ...init,
    });
  } catch {
    return fallbackFn();
  }

  if (!res.ok) {
    const contentType = res.headers.get('content-type') || '';
    // Fallback to static browser store when served on a static host or Vite dev server without Express running
    if (!contentType.includes('application/json') && (res.status === 404 || res.status >= 500)) {
      return fallbackFn();
    }
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error || `Request failed: ${res.status}`);
  }

  try {
    return (await res.json()) as T;
  } catch {
    return fallbackFn();
  }
}

async function localCreateFootprint(store: LocalStore, input: CreateFootprintInput): Promise<Footprint> {
  const comps = store.companions.filter((c) => (input.companionIds ?? []).includes(c.id));
  const fp: Footprint = {
    id: uid(),
    title: input.title,
    coordinates: input.coordinates,
    countryCode: (input.countryCode || '').toUpperCase(),
    countryName: input.countryName || '',
    cityName: input.cityName || '',
    visitedAt: input.visitedAt,
    photos: input.photos ?? [],
    note: input.note ?? '',
    rating: input.rating ?? null,
    weather: input.weather ?? null,
    companions: comps,
    tripId: input.tripId ?? null,
    tripDayId: input.tripDayId ?? null,
    extensions: input.extensions ?? {},
    createdAt: new Date().toISOString(),
  };
  store.footprints.unshift(fp);
  await writeLocalStore(store);
  return fp;
}

export const api = {
  getStats(): Promise<FootprintStats> {
    return requestOrFallback('/api/stats', undefined, async () => {
      const store = await readLocalStore();
      const countrySet = new Set<string>();
      const citySet = new Set<string>();
      const yearSet = new Set<string>();
      for (const f of store.footprints) {
        if (f.countryCode?.trim()) countrySet.add(f.countryCode.trim().toUpperCase());
        if (f.cityName?.trim()) citySet.add(`${f.countryCode}:${f.cityName.trim()}`);
        const yr = f.visitedAt?.slice(0, 4) || '';
        if (/^\d{4}$/.test(yr)) yearSet.add(yr);
      }
      const visitedCountryCodes = Array.from(countrySet).sort();
      const years = Array.from(yearSet).sort((a, b) => b.localeCompare(a));
      return {
        countryCount: visitedCountryCodes.length,
        cityCount: citySet.size,
        visitedCountryCodes,
        years,
      };
    });
  },

  listCompanions(): Promise<Companion[]> {
    return requestOrFallback('/api/companions', undefined, async () => (await readLocalStore()).companions);
  },

  createCompanion(name: string, avatarColor: string = '#f59e0b'): Promise<Companion> {
    return requestOrFallback(
      '/api/companions',
      { method: 'POST', body: JSON.stringify({ name, avatarColor }) },
      async () => {
        const store = await readLocalStore();
        const c: Companion = { id: uid(), name: name.trim(), avatarColor };
        store.companions.push(c);
        await writeLocalStore(store);
        return c;
      }
    );
  },

  listFootprints(filter?: FootprintFilter): Promise<Footprint[]> {
    const params = new URLSearchParams();
    if (filter?.year) params.set('year', filter.year);
    if (filter?.countryCode) params.set('countryCode', filter.countryCode);
    if (filter?.companionId) params.set('companionId', filter.companionId);
    if (filter?.tripId) params.set('tripId', filter.tripId);
    const qs = params.toString();
    return requestOrFallback(`/api/footprints${qs ? `?${qs}` : ''}`, undefined, async () => {
      const store = await readLocalStore();
      return store.footprints.filter((f) => {
        if (filter?.year && f.visitedAt.slice(0, 4) !== filter.year) return false;
        if (filter?.countryCode && f.countryCode.toUpperCase() !== filter.countryCode.toUpperCase())
          return false;
        if (filter?.tripId && f.tripId !== filter.tripId) return false;
        if (filter?.companionId && !f.companions.some((c) => c.id === filter.companionId))
          return false;
        return true;
      });
    });
  },

  createFootprint(input: CreateFootprintInput): Promise<Footprint> {
    return requestOrFallback(
      '/api/footprints',
      { method: 'POST', body: JSON.stringify(input) },
      async () => {
        let enrichedInput = { ...input };
        if (!enrichedInput.countryCode || !enrichedInput.weather) {
          const enriched = await browserEnrich(enrichedInput.coordinates, enrichedInput.visitedAt);
          if (!enrichedInput.weather && enriched.weather) {
            enrichedInput.weather = enriched.weather;
          }
          if (enriched.geo) {
            if (!enrichedInput.countryCode) enrichedInput.countryCode = enriched.geo.countryCode;
            if (!enrichedInput.countryName) enrichedInput.countryName = enriched.geo.countryName;
            if (!enrichedInput.cityName) enrichedInput.cityName = enriched.geo.cityName;
          }
        }
        const store = await readLocalStore();
        return localCreateFootprint(store, enrichedInput);
      }
    );
  },

  updateFootprint(id: string, patch: Partial<CreateFootprintInput>): Promise<Footprint> {
    return requestOrFallback(
      `/api/footprints/${id}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
      async () => {
        const store = await readLocalStore();
        const idx = store.footprints.findIndex((f) => f.id === id);
        if (idx === -1) throw new Error('Footprint not found');
        const prev = store.footprints[idx];
        const now = new Date().toISOString();
        const nextTripId = patch.tripId !== undefined ? patch.tripId : prev.tripId;
        let nextTripDayId = patch.tripDayId !== undefined ? patch.tripDayId : prev.tripDayId;
        if (!nextTripId) {
          nextTripDayId = null;
        } else if (!nextTripDayId) {
          const targetTrip = store.trips.find((t) => t.id === nextTripId);
          nextTripDayId = targetTrip?.days[0]?.id ?? null;
        }

        const updated: Footprint = {
          ...prev,
          title: patch.title ?? prev.title,
          coordinates: patch.coordinates ?? prev.coordinates,
          countryCode: patch.countryCode !== undefined ? patch.countryCode.toUpperCase() : prev.countryCode,
          countryName: patch.countryName ?? prev.countryName,
          cityName: patch.cityName ?? prev.cityName,
          visitedAt: patch.visitedAt ?? prev.visitedAt,
          photos: patch.photos ?? prev.photos,
          note: patch.note ?? prev.note,
          rating: patch.rating !== undefined ? patch.rating : prev.rating,
          weather: patch.weather !== undefined ? patch.weather : prev.weather,
          companions:
            patch.companionIds !== undefined
              ? store.companions.filter((c) => patch.companionIds!.includes(c.id))
              : prev.companions,
          tripId: nextTripId ?? null,
          tripDayId: nextTripDayId ?? null,
          extensions: patch.extensions !== undefined ? patch.extensions : prev.extensions,
          updatedAt: now,
        };
        store.footprints[idx] = updated;

        const tripLinkChanged =
          (patch.tripId !== undefined || patch.tripDayId !== undefined) &&
          (updated.tripId !== prev.tripId || updated.tripDayId !== prev.tripDayId);

        if (tripLinkChanged) {
          // Remove from any previous trip days
          for (const t of store.trips) {
            let changed = false;
            for (const d of t.days) {
              const before = d.items.length;
              d.items = d.items.filter((it) => it.footprintId !== id);
              if (d.items.length !== before) changed = true;
            }
            if (changed) t.updatedAt = now;
          }
          // Attach to the new trip day if assigned
          if (updated.tripId && updated.tripDayId) {
            const targetTrip = store.trips.find((t) => t.id === updated.tripId);
            const targetDay = targetTrip?.days.find((d) => d.id === updated.tripDayId);
            if (targetTrip && targetDay) {
              targetDay.items.push({
                id: uid(),
                tripId: targetTrip.id,
                tripDayId: targetDay.id,
                title: updated.title,
                sortOrder: targetDay.items.length,
                coordinates: updated.coordinates,
                note: updated.note,
                footprintId: updated.id,
                footprint: null,
                extensions: {},
              });
              targetTrip.updatedAt = now;
            }
          }
        } else {
          for (const t of store.trips) {
            for (const d of t.days) {
              for (const it of d.items) {
                if (it.footprintId === id) {
                  it.title = updated.title;
                  it.coordinates = updated.coordinates;
                  it.note = updated.note;
                  it.footprint = null;
                }
              }
            }
          }
        }
        await writeLocalStore(store);
        return updated;
      }
    );
  },

  deleteFootprint(id: string): Promise<void> {
    const cleanLocal = async () => {
      const now = new Date().toISOString();
      const store = await readLocalStore();
      store.footprints = store.footprints.filter((f) => f.id !== id);
      for (const t of store.trips) {
        let changed = false;
        for (const d of t.days) {
          const before = d.items.length;
          d.items = d.items.filter((item) => item.footprintId !== id);
          if (d.items.length !== before) changed = true;
        }
        if (changed) t.updatedAt = now;
      }
      for (const w of store.wishes) {
        if (w.fulfilledFootprintId === id) {
          w.fulfilledFootprintId = null;
          w.updatedAt = now;
        }
      }
      await writeLocalStore(store);
      return { ok: true };
    };
    return requestOrFallback(`/api/footprints/${id}`, { method: 'DELETE' }, cleanLocal).then(
      async () => {
        await cleanLocal();
      }
    );
  },

  deleteTripItem(itemId: string, options?: { keepFootprint?: boolean }): Promise<void> {
    const keepFootprint = Boolean(options?.keepFootprint);
    const cleanLocal = async () => {
      const now = new Date().toISOString();
      const store = await readLocalStore();
      let linkedFootprintId: string | null = null;
      for (const t of store.trips) {
        let changed = false;
        for (const d of t.days) {
          const found = d.items.find((item) => item.id === itemId);
          if (found) {
            changed = true;
            if (found.footprintId) {
              linkedFootprintId = found.footprintId;
            }
          }
          d.items = d.items.filter((item) => item.id !== itemId);
        }
        if (changed) t.updatedAt = now;
      }
      if (linkedFootprintId) {
        if (keepFootprint) {
          for (const f of store.footprints) {
            if (f.id === linkedFootprintId) {
              f.tripId = null;
              f.tripDayId = null;
              f.updatedAt = now;
            }
          }
        } else {
          store.footprints = store.footprints.filter((f) => f.id !== linkedFootprintId);
          for (const w of store.wishes) {
            if (w.fulfilledFootprintId === linkedFootprintId) {
              w.fulfilledFootprintId = null;
              w.updatedAt = now;
            }
          }
        }
      }
      await writeLocalStore(store);
      return { ok: true };
    };
    const url = keepFootprint
      ? `/api/trip-items/${itemId}?keepFootprint=1`
      : `/api/trip-items/${itemId}`;
    return requestOrFallback(url, { method: 'DELETE' }, cleanLocal).then(
      async () => {
        await cleanLocal();
      }
    );
  },

  listTrips(): Promise<Trip[]> {
    return requestOrFallback('/api/trips', undefined, async () => {
      const store = await readLocalStore();
      const fpById = new Map(store.footprints.map((f) => [f.id, f]));
      return store.trips.map((t) => ({
        ...t,
        days: (t.days || []).map((d) => ({
          ...d,
          items: (d.items || []).map((it) => ({
            ...it,
            footprint: it.footprintId ? fpById.get(it.footprintId) ?? it.footprint ?? null : null,
          })),
        })),
      }));
    });
  },

  getTrip(id: string): Promise<Trip> {
    return requestOrFallback(`/api/trips/${id}`, undefined, async () => {
      const store = await readLocalStore();
      const found = store.trips.find((t) => t.id === id);
      if (!found) throw new Error('Trip not found');
      const fpById = new Map(store.footprints.map((f) => [f.id, f]));
      return {
        ...found,
        days: (found.days || []).map((d) => ({
          ...d,
          items: (d.items || []).map((it) => ({
            ...it,
            footprint: it.footprintId ? fpById.get(it.footprintId) ?? it.footprint ?? null : null,
          })),
        })),
      };
    });
  },

  createTrip(input: CreateTripInput): Promise<Trip> {
    return requestOrFallback(
      '/api/trips',
      { method: 'POST', body: JSON.stringify(input) },
      async () => {
        const store = await readLocalStore();
        const tripId = uid();
        const dayCount = Math.max(1, input.dayCount ?? 1);
        const days: TripDay[] = [];
        for (let i = 1; i <= dayCount; i++) {
          let dayDate: string | null = null;
          if (input.startDate && /^\d{4}-\d{2}-\d{2}$/.test(input.startDate)) {
            const dt = new Date(`${input.startDate}T00:00:00Z`);
            dt.setUTCDate(dt.getUTCDate() + (i - 1));
            dayDate = dt.toISOString().slice(0, 10);
          }
          days.push({
            id: uid(),
            tripId,
            dayNumber: i,
            date: dayDate,
            title: `Day ${i}`,
            items: [],
          });
        }
        const trip: Trip = {
          id: tripId,
          title: input.title,
          coverPhoto: input.coverPhoto ?? null,
          startDate: input.startDate ?? null,
          endDate: input.endDate ?? null,
          status: input.status ?? 'planning',
          companions: store.companions.filter((c) => (input.companionIds ?? []).includes(c.id)),
          summaryNote: input.summaryNote ?? '',
          days,
          extensions: input.extensions ?? {},
          createdAt: new Date().toISOString(),
        };
        store.trips.unshift(trip);
        await writeLocalStore(store);
        return trip;
      }
    );
  },

  updateTrip(id: string, patch: Partial<CreateTripInput>): Promise<Trip> {
    return requestOrFallback(
      `/api/trips/${id}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
      async () => {
        const store = await readLocalStore();
        const idx = store.trips.findIndex((t) => t.id === id);
        if (idx === -1) throw new Error('Trip not found');
        const prev = store.trips[idx];
        const nextStartDate = patch.startDate !== undefined ? patch.startDate : prev.startDate;
        const nextDays =
          patch.startDate !== undefined && patch.startDate !== prev.startDate
            ? prev.days.map((d) => {
                if (nextStartDate && /^\d{4}-\d{2}-\d{2}$/.test(nextStartDate)) {
                  const dt = new Date(`${nextStartDate}T00:00:00Z`);
                  dt.setUTCDate(dt.getUTCDate() + (d.dayNumber - 1));
                  return { ...d, date: dt.toISOString().slice(0, 10) };
                }
                return { ...d, date: null };
              })
            : prev.days;
        store.trips[idx] = {
          ...prev,
          title: patch.title ?? prev.title,
          coverPhoto: patch.coverPhoto !== undefined ? patch.coverPhoto : prev.coverPhoto,
          startDate: nextStartDate,
          endDate: patch.endDate !== undefined ? patch.endDate : prev.endDate,
          status: patch.status ?? prev.status,
          companions:
            patch.companionIds !== undefined
              ? store.companions.filter((c) => patch.companionIds!.includes(c.id))
              : prev.companions,
          summaryNote: patch.summaryNote ?? prev.summaryNote,
          days: nextDays,
          updatedAt: new Date().toISOString(),
        };
        await writeLocalStore(store);
        return store.trips[idx];
      }
    );
  },

  deleteTrip(id: string): Promise<void> {
    return requestOrFallback(
      `/api/trips/${id}`,
      { method: 'DELETE' },
      async () => {
        const now = new Date().toISOString();
        const store = await readLocalStore();
        store.trips = store.trips.filter((t) => t.id !== id);
        for (const f of store.footprints) {
          if (f.tripId === id) {
            f.tripId = null;
            f.tripDayId = null;
            f.updatedAt = now;
          }
        }
        await writeLocalStore(store);
        return { ok: true };
      }
    ).then(() => undefined);
  },

  addTripDay(
    tripId: string,
    input: { dayNumber?: number; date?: string | null; title?: string }
  ): Promise<TripDay> {
    return requestOrFallback(
      `/api/trips/${tripId}/days`,
      { method: 'POST', body: JSON.stringify(input) },
      async () => {
        const store = await readLocalStore();
        const trip = store.trips.find((t) => t.id === tripId);
        if (!trip) throw new Error('Trip not found');
        const nextNum = input.dayNumber ?? trip.days.length + 1;
        const day: TripDay = {
          id: uid(),
          tripId,
          dayNumber: nextNum,
          date: input.date ?? null,
          title: input.title ?? `Day ${nextNum}`,
          items: [],
        };
        trip.days.push(day);
        trip.updatedAt = new Date().toISOString();
        await writeLocalStore(store);
        return day;
      }
    );
  },

  addTripItem(
    dayId: string,
    input: {
      title: string;
      coordinates?: Coordinates | null;
      plannedTime?: string;
      note?: string;
    }
  ): Promise<TripItem> {
    return requestOrFallback(
      `/api/trip-days/${dayId}/items`,
      { method: 'POST', body: JSON.stringify(input) },
      async () => {
        const store = await readLocalStore();
        for (const trip of store.trips) {
          const day = trip.days.find((d) => d.id === dayId);
          if (day) {
            const item: TripItem = {
              id: uid(),
              tripId: trip.id,
              tripDayId: day.id,
              title: input.title,
              coordinates: input.coordinates ?? null,
              sortOrder: day.items.length + 1,
              plannedTime: input.plannedTime,
              note: input.note,
              footprintId: null,
              footprint: null,
              extensions: {},
            };
            day.items.push(item);
            trip.updatedAt = new Date().toISOString();
            await writeLocalStore(store);
            return item;
          }
        }
        throw new Error('TripDay not found');
      }
    );
  },

  reorderTripItems(dayId: string, orderedItemIds: string[]): Promise<TripItem[]> {
    return requestOrFallback(
      `/api/trip-days/${dayId}/reorder`,
      { method: 'PUT', body: JSON.stringify({ orderedItemIds }) },
      async () => {
        const store = await readLocalStore();
        for (const trip of store.trips) {
          const day = trip.days.find((d) => d.id === dayId);
          if (day) {
            day.items.sort(
              (a, b) => orderedItemIds.indexOf(a.id) - orderedItemIds.indexOf(b.id)
            );
            day.items.forEach((it, idx) => {
              it.sortOrder = idx + 1;
            });
            trip.updatedAt = new Date().toISOString();
            await writeLocalStore(store);
            return day.items;
          }
        }
        return [];
      }
    );
  },

  checkInTripItem(
    itemId: string,
    input: Partial<CreateFootprintInput> & { coordinates: Coordinates; visitedAt: string }
  ): Promise<{ tripItem: TripItem; footprint: Footprint }> {
    return requestOrFallback(
      `/api/trip-items/${itemId}/checkin`,
      { method: 'POST', body: JSON.stringify(input) },
      async () => {
        const store = await readLocalStore();
        for (const trip of store.trips) {
          for (const day of trip.days) {
            const item = day.items.find((i) => i.id === itemId);
            if (item) {
              const enriched = await browserEnrich(input.coordinates, input.visitedAt);
              const fp = await localCreateFootprint(store, {
                title: input.title ?? item.title,
                coordinates: input.coordinates,
                countryCode: input.countryCode || enriched.geo?.countryCode,
                countryName: input.countryName || enriched.geo?.countryName,
                cityName: input.cityName || enriched.geo?.cityName,
                visitedAt: input.visitedAt,
                photos: input.photos ?? [],
                note: input.note ?? item.note ?? '',
                rating: input.rating ?? 5,
                weather: input.weather ?? enriched.weather,
                companionIds:
                  input.companionIds ?? trip.companions.map((c) => c.id),
                tripId: trip.id,
                tripDayId: day.id,
              });
              item.footprintId = fp.id;
              item.footprint = null;
              item.coordinates = input.coordinates;
              trip.updatedAt = new Date().toISOString();
              await writeLocalStore(store);
              return { tripItem: { ...item, footprint: fp }, footprint: fp };
            }
          }
        }
        throw new Error('TripItem not found');
      }
    );
  },

  addLiveTripCheckIn(
    dayId: string,
    input: CreateFootprintInput
  ): Promise<{ tripItem: TripItem; footprint: Footprint }> {
    return requestOrFallback(
      `/api/trip-days/${dayId}/live-checkin`,
      { method: 'POST', body: JSON.stringify(input) },
      async () => {
        const store = await readLocalStore();
        for (const trip of store.trips) {
          const day = trip.days.find((d) => d.id === dayId);
          if (day) {
            const enriched = await browserEnrich(input.coordinates, input.visitedAt);
            const fp = await localCreateFootprint(store, {
              ...input,
              countryCode: input.countryCode || enriched.geo?.countryCode,
              countryName: input.countryName || enriched.geo?.countryName,
              cityName: input.cityName || enriched.geo?.cityName,
              weather: input.weather ?? enriched.weather,
              companionIds:
                input.companionIds ?? trip.companions.map((c) => c.id),
              tripId: trip.id,
              tripDayId: day.id,
            });
            const item: TripItem = {
              id: uid(),
              tripId: trip.id,
              tripDayId: day.id,
              title: input.title,
              coordinates: input.coordinates,
              sortOrder: day.items.length + 1,
              note: input.note,
              footprintId: fp.id,
              footprint: null,
              extensions: {},
            };
            day.items.push(item);
            trip.updatedAt = new Date().toISOString();
            await writeLocalStore(store);
            return { tripItem: { ...item, footprint: fp }, footprint: fp };
          }
        }
        throw new Error('TripDay not found');
      }
    );
  },

  enrich(
    coordinates: Coordinates,
    visitedAt: string
  ): Promise<{
    weather: WeatherInfo | null;
    geo: {
      countryCode: string;
      countryName: string;
      cityName: string;
      displayName: string;
    } | null;
  }> {
    return requestOrFallback(
      '/api/enrich',
      { method: 'POST', body: JSON.stringify({ coordinates, visitedAt }) },
      () => browserEnrich(coordinates, visitedAt)
    );
  },

  searchPlaces(
    query: string
  ): Promise<
    Array<{
      title: string;
      displayName: string;
      coordinates: Coordinates;
      countryCode: string;
      countryName: string;
      cityName: string;
    }>
  > {
    return requestOrFallback(
      `/api/places/search?q=${encodeURIComponent(query)}`,
      undefined,
      () => browserSearchPlaces(query)
    );
  },

  uploadPhoto(dataUrl: string, caption?: string, takenAt?: string): Promise<PhotoItem> {
    if (!isSafePhotoUrl(dataUrl)) {
      return Promise.reject(new Error('Unsupported image format'));
    }
    return requestOrFallback(
      '/api/photos',
      { method: 'POST', body: JSON.stringify({ dataUrl, caption, takenAt }) },
      async () => {
        const compressed = await compressImage(dataUrl);
        const finalUrl = compressed || dataUrl;
        if (!isSafePhotoUrl(finalUrl)) {
          throw new Error('Unsupported image format');
        }
        return {
          id: uid(),
          url: finalUrl,
          caption,
          takenAt,
        };
      }
    );
  },

  exportBackup(): Promise<BackupPayload> {
    return requestOrFallback('/api/backup/export', undefined, async () => {
      const store = await readLocalStore();
      return {
        version: 1,
        exportedAt: new Date().toISOString(),
        companions: store.companions,
        footprints: store.footprints,
        trips: store.trips,
        wishes: store.wishes,
      };
    });
  },

  importBackup(payload: BackupPayload): Promise<void> {
    return requestOrFallback(
      '/api/backup/import',
      { method: 'POST', body: JSON.stringify(payload) },
      async () => {
        await writeLocalStore({
          companions: payload.companions ?? [],
          footprints: payload.footprints ?? [],
          trips: payload.trips ?? [],
          wishes: payload.wishes ?? [],
        });
        return { ok: true };
      }
    ).then(() => undefined);
  },

  listWishes(includeFulfilled: boolean = false): Promise<Wish[]> {
    return requestOrFallback(
      `/api/wishes${includeFulfilled ? '?includeFulfilled=true' : ''}`,
      undefined,
      async () => {
        const store = await readLocalStore();
        return includeFulfilled
          ? store.wishes
          : store.wishes.filter((w) => !w.fulfilledFootprintId);
      }
    );
  },

  getWishStats(): Promise<{ totalCount: number; unfulfilledCount: number }> {
    return requestOrFallback('/api/wishes/stats', undefined, async () => {
      const store = await readLocalStore();
      const unfulfilled = store.wishes.filter((w) => !w.fulfilledFootprintId).length;
      return {
        totalCount: store.wishes.length,
        unfulfilledCount: unfulfilled,
      };
    });
  },

  createWish(input: CreateWishInput): Promise<Wish> {
    return requestOrFallback(
      '/api/wishes',
      { method: 'POST', body: JSON.stringify(input) },
      async () => {
        let enrichedInput = { ...input };
        if (!enrichedInput.countryCode || !enrichedInput.cityName) {
          const enriched = await browserEnrich(
            enrichedInput.coordinates,
            new Date().toISOString().slice(0, 10)
          );
          if (enriched.geo) {
            if (!enrichedInput.countryCode) enrichedInput.countryCode = enriched.geo.countryCode;
            if (!enrichedInput.countryName) enrichedInput.countryName = enriched.geo.countryName;
            if (!enrichedInput.cityName) enrichedInput.cityName = enriched.geo.cityName;
          }
        }
        const store = await readLocalStore();
        return localCreateWish(store, enrichedInput);
      }
    );
  },

  updateWish(id: string, patch: Partial<CreateWishInput>): Promise<Wish> {
    return requestOrFallback(
      `/api/wishes/${id}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
      async () => {
        const store = await readLocalStore();
        const idx = store.wishes.findIndex((w) => w.id === id);
        if (idx === -1) throw new Error('Wish not found');
        const prev = store.wishes[idx];
        const updated: Wish = {
          ...prev,
          title: patch.title !== undefined ? patch.title.trim() : prev.title,
          coordinates: patch.coordinates ?? prev.coordinates,
          countryCode:
            patch.countryCode !== undefined ? patch.countryCode.toUpperCase() : prev.countryCode,
          countryName: patch.countryName ?? prev.countryName,
          cityName: patch.cityName ?? prev.cityName,
          category: patch.category ?? prev.category,
          note: patch.note !== undefined ? patch.note : prev.note,
          updatedAt: new Date().toISOString(),
        };
        store.wishes[idx] = updated;
        await writeLocalStore(store);
        return updated;
      }
    );
  },

  deleteWish(id: string): Promise<void> {
    const cleanLocal = async () => {
      const store = await readLocalStore();
      store.wishes = store.wishes.filter((w) => w.id !== id);
      await writeLocalStore(store);
      return { ok: true };
    };
    return requestOrFallback(`/api/wishes/${id}`, { method: 'DELETE' }, cleanLocal).then(
      async () => {
        await cleanLocal();
      }
    );
  },

  fulfillWish(wishId: string, footprintId: string): Promise<Wish> {
    return requestOrFallback(
      `/api/wishes/${wishId}/fulfill`,
      { method: 'POST', body: JSON.stringify({ footprintId }) },
      async () => {
        const store = await readLocalStore();
        const wish = store.wishes.find((w) => w.id === wishId);
        if (!wish) throw new Error('Wish not found');
        wish.fulfilledFootprintId = footprintId;
        wish.updatedAt = new Date().toISOString();
        await writeLocalStore(store);
        return wish;
      }
    );
  },
};

