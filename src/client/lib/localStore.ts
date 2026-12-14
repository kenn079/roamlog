import type { Companion, Footprint, Trip, Wish } from '../../shared/types';

export const STATIC_STORAGE_KEY = 'roamlog_static_store_v1';
const DB_NAME = 'roamlog_static_db';
const DB_STORE = 'kv';
const DB_RECORD_KEY = 'store_v1';

export interface StaticLocalStore {
  companions: Companion[];
  footprints: Footprint[];
  trips: Trip[];
  wishes: Wish[];
}

let idbCache: StaticLocalStore | null = null;
let nonIdbOverflowCache: StaticLocalStore | null = null;
let dbPromise: Promise<IDBDatabase | null> | null = null;

function emptyStore(): StaticLocalStore {
  return { companions: [], footprints: [], trips: [], wishes: [] };
}

function dehydrateTrips(trips: Trip[]): Trip[] {
  return trips.map((t) => ({
    ...t,
    days: (t.days || []).map((d) => ({
      ...d,
      items: (d.items || []).map((it) => (it.footprint ? { ...it, footprint: null } : it)),
    })),
  }));
}

function normalizeStore(parsed: Partial<StaticLocalStore> | null | undefined): StaticLocalStore {
  if (!parsed || typeof parsed !== 'object') return emptyStore();
  return {
    companions: Array.isArray(parsed.companions) ? parsed.companions : [],
    footprints: Array.isArray(parsed.footprints) ? parsed.footprints : [],
    trips: Array.isArray(parsed.trips) ? dehydrateTrips(parsed.trips) : [],
    wishes: Array.isArray(parsed.wishes) ? parsed.wishes : [],
  };
}

export function resetLocalStoreCache(): void {
  if (dbPromise) {
    dbPromise.then((db) => {
      try {
        db?.close?.();
      } catch {
        // ignore
      }
    });
    dbPromise = null;
  }
  idbCache = null;
  nonIdbOverflowCache = null;
}

function openStaticDB(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return Promise.resolve(null);
  }
  if (dbPromise) {
    return dbPromise;
  }
  dbPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DB_STORE)) {
          db.createObjectStore(DB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

function readLegacyLocalStorage(): StaticLocalStore | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STATIC_STORAGE_KEY);
    if (!raw) return null;
    return normalizeStore(JSON.parse(raw) as Partial<StaticLocalStore>);
  } catch {
    return null;
  }
}

export async function readLocalStore(): Promise<StaticLocalStore> {
  const db = await openStaticDB();
  if (db) {
    if (idbCache) {
      return idbCache;
    }
    const fromIdb = await new Promise<StaticLocalStore | null>((resolve) => {
      try {
        const tx = db.transaction(DB_STORE, 'readonly');
        const store = tx.objectStore(DB_STORE);
        const req = store.get(DB_RECORD_KEY);
        req.onsuccess = () => {
          resolve(req.result ? normalizeStore(req.result as Partial<StaticLocalStore>) : null);
        };
        req.onerror = () => resolve(null);
        tx.onabort = () => resolve(null);
      } catch {
        resolve(null);
      }
    });

    if (fromIdb) {
      idbCache = fromIdb;
      return fromIdb;
    }

    // Migrate existing localStorage store into IndexedDB on first run
    const legacy = readLegacyLocalStorage();
    if (legacy) {
      idbCache = legacy;
      await writeToIdb(db, legacy);
      return legacy;
    }

    const fresh = emptyStore();
    idbCache = fresh;
    return fresh;
  }

  // Fallback when IndexedDB is unavailable: prefer newer overflow snapshot over stale localStorage
  if (nonIdbOverflowCache) {
    return nonIdbOverflowCache;
  }
  const fromLs = readLegacyLocalStorage();
  if (fromLs) {
    return fromLs;
  }
  return emptyStore();
}

function writeToIdb(db: IDBDatabase, store: StaticLocalStore): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DB_STORE, 'readwrite');
      const objStore = tx.objectStore(DB_STORE);
      objStore.put(store, DB_RECORD_KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function writeLocalStore(store: StaticLocalStore): Promise<void> {
  const normalized = normalizeStore(store);
  const db = await openStaticDB();
  if (db) {
    idbCache = normalized;
    await writeToIdb(db, normalized);
    // Avoid blocking main thread with giant JSON.stringify once store grows beyond small footprints
    if (typeof localStorage !== 'undefined' && normalized.footprints.length <= 25) {
      try {
        const serialized = JSON.stringify(normalized);
        if (serialized.length < 1_500_000) {
          localStorage.setItem(STATIC_STORAGE_KEY, serialized);
        }
      } catch {
        // IndexedDB holds the authoritative copy; ignore localStorage quota limits
      }
    }
    return;
  }

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(STATIC_STORAGE_KEY, JSON.stringify(normalized));
      nonIdbOverflowCache = null;
    } catch {
      nonIdbOverflowCache = normalized;
      try {
        localStorage.removeItem(STATIC_STORAGE_KEY);
      } catch {
        // ignore
      }
    }
  } else {
    nonIdbOverflowCache = normalized;
  }
}
