import type { Trail } from '../../shared/types';
import { simplifyTrailPoints, getTrailFingerprint } from './trailParser';

const STORAGE_KEY = 'roamlog_trails_store_v1';
const DB_NAME = 'roamlog_db';
const DB_STORE = 'trails';

// In-memory cache for fast synchronous reads and Node/test environments
let memoryTrails: Trail[] = [];
let dbPromise: Promise<IDBDatabase | null> | null = null;

/**
 * Open IndexedDB store safely (cached singleton handle to prevent leaked connections)
 */
function openDB(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return Promise.resolve(null);
  }
  if (dbPromise) {
    return dbPromise;
  }

  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(DB_STORE)) {
          db.createObjectStore(DB_STORE, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      request.onblocked = () => {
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

/**
 * Save multiple trails to IndexedDB / LocalStorage fallback.
 * Deduplicates by ID first (always preserving higher-resolution point arrays) and then by geographic/temporal fingerprint.
 */
export async function saveTrails(newTrails: Trail[]): Promise<void> {
  if (memoryTrails.length === 0) {
    await loadTrails();
  }

  const byId = new Map<string, Trail>();
  const fingerprintSet = new Set<string>();
  for (const t of memoryTrails) {
    byId.set(t.id, t);
    fingerprintSet.add(getTrailFingerprint(t));
  }

  const toPersist: Trail[] = [];
  for (const incoming of newTrails) {
    const existingById = byId.get(incoming.id);
    if (existingById) {
      // Preserve higher-resolution local points; only upgrade if incoming has strictly more points
      if ((incoming.points?.length || 0) > (existingById.points?.length || 0)) {
        byId.set(incoming.id, incoming);
        fingerprintSet.add(getTrailFingerprint(incoming));
        toPersist.push(incoming);
      }
      continue;
    }

    const fp = getTrailFingerprint(incoming);
    if (!fingerprintSet.has(fp)) {
      byId.set(incoming.id, incoming);
      fingerprintSet.add(fp);
      toPersist.push(incoming);
    }
  }

  memoryTrails = Array.from(byId.values());

  const db = await openDB();
  let persistedToIdb = false;
  if (db) {
    if (toPersist.length > 0) {
      persistedToIdb = await new Promise<boolean>((resolve) => {
        try {
          const tx = db.transaction(DB_STORE, 'readwrite');
          const store = tx.objectStore(DB_STORE);
          for (const trail of toPersist) {
            store.put(trail);
          }
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        } catch {
          resolve(false);
        }
      });
    } else {
      persistedToIdb = true;
    }
  }
  if (!persistedToIdb && typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryTrails));
    } catch (e) {
      console.warn('LocalStorage quota exceeded for trails, stored in memory only', e);
    }
  }
}

/**
 * Load all stored trails
 */
export async function loadTrails(): Promise<Trail[]> {
  const db = await openDB();
  if (db) {
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(DB_STORE, 'readonly');
        const store = tx.objectStore(DB_STORE);
        const req = store.getAll();
        req.onsuccess = () => {
          const result = (req.result || []) as Trail[];
          memoryTrails = result;
          resolve(result);
        };
        req.onerror = () => resolve(memoryTrails);
        tx.onabort = () => resolve(memoryTrails);
      } catch {
        resolve(memoryTrails);
      }
    });
  }

  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        memoryTrails = JSON.parse(raw);
        return memoryTrails;
      }
    } catch {}
  }

  return memoryTrails;
}

/**
 * Delete a trail by ID
 */
export async function deleteTrail(id: string): Promise<void> {
  memoryTrails = memoryTrails.filter((t) => t.id !== id);

  const db = await openDB();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(DB_STORE, 'readwrite');
        const store = tx.objectStore(DB_STORE);
        store.delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  } else if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryTrails));
    } catch {}
  }
}

/**
 * Clear all trails (for testing or reset)
 */
export async function clearAllTrails(): Promise<void> {
  memoryTrails = [];

  const db = await openDB();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(DB_STORE, 'readwrite');
        const store = tx.objectStore(DB_STORE);
        store.clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  } else if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {}
  }
}

/**
 * Reconcile local stored trails against merged remote trails and tombstoned deleted IDs.
 * Prunes any tombstoned trail IDs while preserving full-resolution local points for surviving trails.
 */
export async function syncTrailsWithRemote(
  remoteTrails: Trail[],
  deletedIds?: Iterable<string>
): Promise<Trail[]> {
  const deletedSet = new Set(deletedIds ?? []);
  const current = await loadTrails();

  for (const existing of current) {
    if (deletedSet.has(existing.id)) {
      await deleteTrail(existing.id);
    }
  }

  const survivingRemote = (remoteTrails || []).filter((t) => !deletedSet.has(t.id));
  if (survivingRemote.length > 0) {
    await saveTrails(survivingRemote);
  }

  return loadTrails();
}

/**
 * Prepare a sync-safe summary of trails that fits within Firestore 1MB / LocalStorage 5MB limits.
 * Downsamples point density if the serialized JSON exceeds maxBytes.
 */
export function exportSyncableTrailsSummary(trails: Trail[], maxBytes = 450000): Trail[] {
  let serialized = JSON.stringify(trails);
  if (serialized.length <= maxBytes) {
    return trails;
  }

  // Iteratively simplify with increasing tolerance
  let tolerance = 25;
  let simplifiedTrails = trails.map((t) => ({ ...t }));

  while (serialized.length > maxBytes && tolerance <= 500) {
    simplifiedTrails = simplifiedTrails.map((t) => {
      if (t.points.length <= 4) return t;
      return {
        ...t,
        points: simplifyTrailPoints(t.points, tolerance),
      };
    });
    serialized = JSON.stringify(simplifiedTrails);
    tolerance *= 2;
  }

  // If still too large, step sample points
  if (serialized.length > maxBytes) {
    let step = 2;
    while (serialized.length > maxBytes && step <= 20) {
      simplifiedTrails = simplifiedTrails.map((t) => {
        if (t.points.length <= 4) return t;
        const downsampled = t.points.filter((_, idx) => idx === 0 || idx === t.points.length - 1 || idx % step === 0);
        return {
          ...t,
          points: downsampled,
        };
      });
      serialized = JSON.stringify(simplifiedTrails);
      step += 1;
    }
  }

  return simplifiedTrails;
}
