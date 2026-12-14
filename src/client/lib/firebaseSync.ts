/**
 * Firebase Authentication & Cloud Firestore Real-time Sync for RoamLog
 * Enables 1-click Google Login and instant multi-device real-time sync with offline persistence.
 */

import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  onAuthStateChanged,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  getDocs,
  getDoc,
  setDoc,
  deleteDoc,
  writeBatch,
  onSnapshot,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import { getFirebaseConfig } from './firebaseConfig';
import { compressImage } from './image';
import type {
  BackupPayload,
  Companion,
  Footprint,
  PolaroidPreferences,
  Trip,
  Wish,
  Trail,
} from '../../shared/types';

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let firestoreInstance: Firestore | null = null;

export function getFirebaseApp(): FirebaseApp {
  if (appInstance) return appInstance;
  const existing = getApps();
  if (existing.length > 0) {
    appInstance = existing[0];
  } else {
    appInstance = initializeApp(getFirebaseConfig());
  }
  return appInstance;
}

export function getFirebaseAuth(): Auth {
  if (!authInstance) {
    authInstance = getAuth(getFirebaseApp());
  }
  return authInstance;
}

export function getFirebaseFirestore(): Firestore {
  if (!firestoreInstance) {
    firestoreInstance = getFirestore(getFirebaseApp());
  }
  return firestoreInstance;
}

/**
 * 1-Click Google Sign In using Firebase Popup with Redirect fallback
 */
export async function loginWithGoogle(): Promise<User> {
  const auth = getFirebaseAuth();
  const provider = new GoogleAuthProvider();
  if (typeof provider.setCustomParameters === 'function') {
    provider.setCustomParameters({ prompt: 'select_account' });
  }

  try {
    const result = await signInWithPopup(auth, provider);
    return result.user;
  } catch (err: any) {
    const currentHost = typeof window !== 'undefined' ? window.location.hostname : '您的網域';

    if (err?.code === 'auth/unauthorized-domain') {
      throw new Error(`【Firebase 尚未授權此網域】請至 Firebase 控制台 > Authentication > 設定 > 已授權的網域，將「${currentHost}」加入授權清單。`);
    }

    if (err?.code === 'auth/popup-blocked') {
      if (typeof signInWithRedirect === 'function') {
        await signInWithRedirect(auth, provider);
        return new Promise(() => {});
      }
    }

    if (err?.code === 'auth/popup-closed-by-user') {
      throw new Error('登入視窗已被關閉，請重試。');
    }

    throw err;
  }
}

/**
 * Check if returning from a mobile redirect login
 */
export async function checkRedirectResult(): Promise<User | null> {
  try {
    const auth = getFirebaseAuth();
    if (typeof getRedirectResult === 'function') {
      const result = await getRedirectResult(auth);
      return result?.user ?? null;
    }
  } catch (err: any) {
    if (err?.code === 'auth/unauthorized-domain') {
      const currentHost = typeof window !== 'undefined' ? window.location.hostname : '您的網域';
      console.error(`Firebase unauthorized domain: ${currentHost}`);
    }
  }
  return null;
}

/**
 * Sign out current Firebase user
 */
export async function logoutFirebase(): Promise<void> {
  const auth = getFirebaseAuth();
  await signOut(auth);
}

/**
 * Listen to auth state changes (login, logout, session restoration)
 */
export function onFirebaseAuthState(callback: (user: User | null) => void): () => void {
  const auth = getFirebaseAuth();
  return onAuthStateChanged(auth, callback);
}

/**
 * Delete a document from a user's Firestore subcollection
 */
export async function deleteFromFirebase(
  uid: string,
  collectionName: 'footprints' | 'wishes' | 'trips' | 'companions' | 'trails',
  id: string
): Promise<void> {
  const db = getFirebaseFirestore();
  const ref = doc(db, 'users', uid, collectionName, id);
  await deleteDoc(ref);
}

/**
 * Persist and retrieve tombstoned deleted IDs in LocalStorage
 */
export function getLocalDeletedIds(): string[] {
  try {
    const raw = localStorage.getItem('roamlog_deleted_ids');
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function recordLocalDeletedId(id: string): void {
  try {
    const current = new Set(getLocalDeletedIds());
    current.add(id);
    localStorage.setItem('roamlog_deleted_ids', JSON.stringify(Array.from(current)));
  } catch {
    // ignore
  }
}

export async function fetchRemoteDeletedIds(uid: string): Promise<string[]> {
  try {
    const db = getFirebaseFirestore();
    const metaDoc = await getDoc(doc(db, 'users', uid, 'meta', 'deletions'));
    if (metaDoc.exists()) {
      return (metaDoc.data()?.ids as string[]) || [];
    }
  } catch {
    // ignore
  }
  return [];
}

export async function saveRemoteDeletedIds(uid: string, ids: string[]): Promise<void> {
  try {
    const db = getFirebaseFirestore();
    await setDoc(
      doc(db, 'users', uid, 'meta', 'deletions'),
      {
        ids,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch {
    // ignore
  }
}

/**
 * Fetch all remote data from user's subcollections in Cloud Firestore
 */
export async function fetchRemoteFirebaseData(uid: string): Promise<BackupPayload> {
  const db = getFirebaseFirestore();

  const [fpSnap, wishSnap, tripSnap, compSnap, trailSnap, polaroidPrefsSnap] = await Promise.all([
    getDocs(collection(db, 'users', uid, 'footprints')),
    getDocs(collection(db, 'users', uid, 'wishes')),
    getDocs(collection(db, 'users', uid, 'trips')),
    getDocs(collection(db, 'users', uid, 'companions')),
    getDocs(collection(db, 'users', uid, 'trails')),
    typeof getDoc === 'function'
      ? getDoc(doc(db, 'users', uid, 'meta', 'polaroidStyles')).catch(() => null)
      : Promise.resolve(null),
  ]);

  const footprints: Footprint[] = fpSnap.docs.map((d) => d.data() as Footprint);
  const wishes: Wish[] = wishSnap.docs.map((d) => d.data() as Wish);
  const fpById = new Map(footprints.map((f) => [f.id, f]));
  const trips: Trip[] = tripSnap.docs.map((d) => {
    const raw = d.data() as Trip;
    return {
      ...raw,
      days: (raw.days || []).map((day) => ({
        ...day,
        items: (day.items || []).map((it) => ({
          ...it,
          footprint: it.footprintId ? fpById.get(it.footprintId) ?? it.footprint ?? null : null,
        })),
      })),
    };
  });
  const companions: Companion[] = compSnap.docs.map((d) => d.data() as Companion);
  const trails: Trail[] = trailSnap.docs.map((d) => d.data() as Trail);
  const polaroidPreferences =
    polaroidPrefsSnap && typeof polaroidPrefsSnap.exists === 'function' && polaroidPrefsSnap.exists()
      ? (polaroidPrefsSnap.data() as PolaroidPreferences)
      : undefined;

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    footprints,
    wishes,
    trips,
    companions,
    trails,
    ...(polaroidPreferences ? { polaroidPreferences } : {}),
  };
}

/**
 * Recursively remove `undefined` fields because Cloud Firestore rejects `undefined` values in WriteBatch.set().
 */
export function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        clean[k] = stripUndefined(v);
      }
    }
    return clean as T;
  }
  return value;
}

const FIRESTORE_SAFE_DOC_BYTES = 850_000;

function estimateDocBytes(obj: unknown): number {
  const json = JSON.stringify(obj);
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(json).length;
  }
  return json.length * 2;
}

/**
 * Ensures a Footprint document stays safely below Firestore's 1 MiB per-document limit
 * by progressively re-compressing inline base64 photos only when the document exceeds 850 KB.
 */
function stripOversizedAmbientAudio(fp: Footprint): Footprint {
  const rawBack = fp.extensions?.polaroidBack;
  if (!rawBack || typeof rawBack !== 'object') return fp;
  const backObj = rawBack as Record<string, unknown>;
  if (!backObj.ambientAudio) return fp;
  return {
    ...fp,
    extensions: {
      ...fp.extensions,
      polaroidBack: {
        ...backObj,
        ambientAudio: null,
      },
    },
  };
}

export async function fitFootprintForFirestore(fp: Footprint): Promise<Footprint> {
  if (estimateDocBytes(fp) <= FIRESTORE_SAFE_DOC_BYTES) {
    return fp;
  }

  let current: Footprint = fp;

  if (current.photos?.length) {
    const tiers: Array<{ maxDim: number; quality: number }> = [
      { maxDim: 1024, quality: 0.72 },
      { maxDim: 800, quality: 0.62 },
      { maxDim: 640, quality: 0.52 },
      { maxDim: 480, quality: 0.45 },
      { maxDim: 360, quality: 0.4 },
    ];

    for (const tier of tiers) {
      const nextPhotos = await Promise.all(
        current.photos.map(async (p) => {
          if (!p.url?.startsWith('data:image/')) return p;
          try {
            const shrunk = await compressImage(p.url, {
              maxWidth: tier.maxDim,
              maxHeight: tier.maxDim,
              quality: tier.quality,
              mimeType: 'image/jpeg',
            });
            return shrunk && shrunk.length < p.url.length ? { ...p, url: shrunk } : p;
          } catch {
            return p;
          }
        })
      );
      current = { ...current, photos: nextPhotos };
      if (estimateDocBytes(current) <= FIRESTORE_SAFE_DOC_BYTES) {
        return current;
      }
    }
  }

  if (estimateDocBytes(current) > FIRESTORE_SAFE_DOC_BYTES) {
    const withoutAudio = stripOversizedAmbientAudio(current);
    if (withoutAudio !== current) {
      current = withoutAudio;
      if (estimateDocBytes(current) <= FIRESTORE_SAFE_DOC_BYTES) {
        return current;
      }
    }
  }

  if (!current.photos?.length) {
    return current;
  }

  // Last-resort guard: keep as many photos as fit under the 850 KB cap rather than failing the whole sync batch
  const keptPhotos = [];
  let candidate: Footprint = { ...current, photos: [] };
  for (const p of current.photos) {
    const trial: Footprint = { ...candidate, photos: [...keptPhotos, p] };
    if (estimateDocBytes(trial) <= FIRESTORE_SAFE_DOC_BYTES) {
      keptPhotos.push(p);
      candidate = trial;
    }
  }
  return candidate;
}

/**
 * Strip embedded `item.footprint` objects (which duplicate base64 photos) before writing a Trip doc
 * to Cloud Firestore, keeping each Trip doc well under Firestore's 1 MiB per-document limit.
 * Footprints are stored in their own `footprints/{id}` subcollection and re-hydrated on read.
 */
export function dehydrateTripForSync(trip: Trip): Trip {
  return {
    ...trip,
    days: (trip.days || []).map((day) => ({
      ...day,
      items: (day.items || []).map((it) => ({
        ...it,
        footprint: null,
      })),
    })),
  };
}

async function fitTripForFirestore(trip: Trip): Promise<Trip> {
  const clean = dehydrateTripForSync(trip);
  if (
    !clean.coverPhoto ||
    !clean.coverPhoto.startsWith('data:image/') ||
    estimateDocBytes(clean) <= FIRESTORE_SAFE_DOC_BYTES
  ) {
    return clean;
  }
  try {
    const shrunk = await compressImage(clean.coverPhoto, {
      maxWidth: 800,
      maxHeight: 800,
      quality: 0.6,
      mimeType: 'image/jpeg',
    });
    const next = { ...clean, coverPhoto: shrunk };
    if (estimateDocBytes(next) <= FIRESTORE_SAFE_DOC_BYTES) {
      return next;
    }
  } catch {
    // ignore
  }
  return { ...clean, coverPhoto: null };
}

function canonicalizeForSignature(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeForSignature(item));
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[k];
      if (v !== undefined) {
        out[k] = canonicalizeForSignature(v);
      }
    }
    return out;
  }
  return value;
}

function stableDocSignature(value: unknown): string {
  try {
    return JSON.stringify(canonicalizeForSignature(value));
  } catch {
    return '';
  }
}

/**
 * Upload local backup payload to user's Cloud Firestore subcollections using batched writes.
 * When `previousRemote` is provided, performs incremental diffing and only writes documents
 * whose content actually changed, drastically reducing Firestore write ops on large accounts.
 */
export async function uploadToFirebase(
  uid: string,
  payload: BackupPayload,
  previousRemote?: BackupPayload
): Promise<void> {
  const db = getFirebaseFirestore();

  const remoteFpSig = new Map<string, string>();
  const remoteWishSig = new Map<string, string>();
  const remoteTripSig = new Map<string, string>();
  const remoteCompSig = new Map<string, string>();
  const remoteTrailSig = new Map<string, string>();
  let remotePrefsSig: string | null = null;

  if (previousRemote) {
    for (const fp of previousRemote.footprints || []) {
      remoteFpSig.set(fp.id, stableDocSignature(fp));
    }
    for (const w of previousRemote.wishes || []) {
      remoteWishSig.set(w.id, stableDocSignature(w));
    }
    for (const t of previousRemote.trips || []) {
      remoteTripSig.set(t.id, stableDocSignature(dehydrateTripForSync(t)));
    }
    for (const c of previousRemote.companions || []) {
      remoteCompSig.set(c.id, stableDocSignature(c));
    }
    for (const tr of previousRemote.trails || []) {
      remoteTrailSig.set(tr.id, stableDocSignature(tr));
    }
    if (previousRemote.polaroidPreferences) {
      remotePrefsSig = stableDocSignature(previousRemote.polaroidPreferences);
    }
  }

  // Helper to commit batches within 400 op limits
  let currentBatch = writeBatch(db);
  let opCount = 0;
  let totalChangedDocs = 0;

  async function addBatchOp(ref: any, data: any) {
    currentBatch.set(ref, stripUndefined(data));
    opCount++;
    totalChangedDocs++;
    if (opCount >= 400) {
      await currentBatch.commit();
      currentBatch = writeBatch(db);
      opCount = 0;
    }
  }

  // 1. Footprints (auto-fit under Firestore's 1 MiB per-document limit)
  for (const fp of payload.footprints || []) {
    if (previousRemote && remoteFpSig.get(fp.id) === stableDocSignature(fp)) {
      continue;
    }
    const ref = doc(db, 'users', uid, 'footprints', fp.id);
    const safeFp = await fitFootprintForFirestore(fp);
    if (previousRemote && remoteFpSig.get(fp.id) === stableDocSignature(safeFp)) {
      continue;
    }
    await addBatchOp(ref, safeFp);
  }

  // 2. Wishes
  for (const w of payload.wishes || []) {
    if (previousRemote && remoteWishSig.get(w.id) === stableDocSignature(w)) {
      continue;
    }
    const ref = doc(db, 'users', uid, 'wishes', w.id);
    await addBatchOp(ref, w);
  }

  // 3. Trips (dehydrated so embedded footprint photos never push a Trip doc over Firestore's 1 MiB limit)
  for (const t of payload.trips || []) {
    const cleanTrip = dehydrateTripForSync(t);
    if (previousRemote && remoteTripSig.get(t.id) === stableDocSignature(cleanTrip)) {
      continue;
    }
    const ref = doc(db, 'users', uid, 'trips', t.id);
    const safeTrip = await fitTripForFirestore(t);
    if (previousRemote && remoteTripSig.get(t.id) === stableDocSignature(safeTrip)) {
      continue;
    }
    await addBatchOp(ref, safeTrip);
  }

  // 4. Companions
  for (const c of payload.companions || []) {
    if (previousRemote && remoteCompSig.get(c.id) === stableDocSignature(c)) {
      continue;
    }
    const ref = doc(db, 'users', uid, 'companions', c.id);
    await addBatchOp(ref, c);
  }

  // 5. Trails (sync-safe point summary)
  for (const tr of payload.trails || []) {
    if (previousRemote && remoteTrailSig.get(tr.id) === stableDocSignature(tr)) {
      continue;
    }
    const ref = doc(db, 'users', uid, 'trails', tr.id);
    await addBatchOp(ref, tr);
  }

  // 6. Polaroid style preferences (wall mode + per-card custom styles)
  if (payload.polaroidPreferences) {
    if (!previousRemote || remotePrefsSig !== stableDocSignature(payload.polaroidPreferences)) {
      const prefsRef = doc(db, 'users', uid, 'meta', 'polaroidStyles');
      await addBatchOp(prefsRef, payload.polaroidPreferences);
    }
  }

  // 7. Meta doc (write when doing full upload or when at least one doc changed)
  if (!previousRemote || totalChangedDocs > 0) {
    const metaRef = doc(db, 'users', uid, 'meta', 'sync');
    await addBatchOp(metaRef, {
      lastModified: new Date().toISOString(),
      photoCount: (payload.footprints || []).reduce((acc, f) => acc + (f.photos?.length || 0), 0),
    });
  }

  if (opCount > 0) {
    await currentBatch.commit();
  }
}

/**
 * Subscribes to real-time changes in Firestore subcollections.
 * Triggers callback whenever another device updates footprints or wishes.
 */
export function subscribeToFirebaseChanges(
  uid: string,
  onRemoteUpdate: () => void
): Unsubscribe {
  const db = getFirebaseFirestore();

  let initialLoad = true;

  // Listen to footprints
  const unsubFp = onSnapshot(collection(db, 'users', uid, 'footprints'), () => {
    if (initialLoad) return;
    onRemoteUpdate();
  });

  // Listen to wishes
  const unsubWish = onSnapshot(collection(db, 'users', uid, 'wishes'), () => {
    if (initialLoad) return;
    onRemoteUpdate();
  });

  // Listen to trips
  const unsubTrip = onSnapshot(collection(db, 'users', uid, 'trips'), () => {
    if (initialLoad) return;
    onRemoteUpdate();
  });

  // Listen to trails
  const unsubTrail = onSnapshot(collection(db, 'users', uid, 'trails'), () => {
    if (initialLoad) return;
    onRemoteUpdate();
  });

  // Listen to polaroid style preferences
  const unsubPolaroidPrefs = onSnapshot(doc(db, 'users', uid, 'meta', 'polaroidStyles'), () => {
    if (initialLoad) return;
    onRemoteUpdate();
  });

  // Allow initial listener setup without false trigger
  setTimeout(() => {
    initialLoad = false;
  }, 1000);

  return () => {
    unsubFp();
    unsubWish();
    unsubTrip();
    unsubTrail();
    unsubPolaroidPrefs();
  };
}
