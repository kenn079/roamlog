import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Map as MapIcon,
  Tent,
  Download,
  Upload,
  Sun,
  Moon,
  Sliders,
  X,
  Building2,
  Globe,
  Star,
  EyeOff,
  Cloud,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Award,
  CloudFog,
  FileUp,
  Compass,
  Menu,
  Plus,
  ImagePlus,
  ChevronRight,
} from 'lucide-react';
import { api } from './lib/api';
import { useTheme } from './lib/theme';
import { TentMark } from './components/CampDecor';
import { BackgroundEffects } from './components/BackgroundEffects';
import { StatsBar } from './components/StatsBar';
import { WorldMapView } from './components/WorldMapView';
import { PolaroidGalleryView } from './components/PolaroidGalleryView';
import { PolaroidModal } from './components/PolaroidModal';
import {
  applyPolaroidPreferences,
  exportPolaroidPreferences,
  onPolaroidUserStyleChange,
} from './lib/polaroidStyles';
import { CheckInModal } from './components/CheckInModal';
import { RetroImportModal } from './components/RetroImportModal';
import { WishModal } from './components/WishModal';
import { WishCardModal } from './components/WishCardModal';
import { FirebaseSyncModal } from './components/FirebaseSyncModal';
import { TimelineImportModal } from './components/TimelineImportModal';
import { StampCabinetModal } from './components/StampCabinetModal';
import {
  loadTrails,
  saveTrails,
  deleteTrail,
  clearAllTrails,
  syncTrailsWithRemote,
  exportSyncableTrailsSummary,
} from './lib/trailStorage';
import {
  loginWithGoogle,
  logoutFirebase,
  onFirebaseAuthState,
  checkRedirectResult,
  fetchRemoteFirebaseData,
  uploadToFirebase,
  subscribeToFirebaseChanges,
  deleteFromFirebase,
  getLocalDeletedIds,
  recordLocalDeletedId,
  fetchRemoteDeletedIds,
  saveRemoteDeletedIds,
} from './lib/firebaseSync';
import { mergeBackupStores } from './lib/syncEngine';
import { TripsView, computeTripRouteCoordinates } from './components/TripsView';
import type { User } from 'firebase/auth';
import type {
  BackupPayload,
  Companion,
  Coordinates,
  CreateFootprintInput,
  CreateWishInput,
  Footprint,
  FootprintFilter,
  FootprintStats,
  IlluminationMode,
  SyncStatus,
  Trip,
  Wish,
  Trail,
} from '../shared/types';

export function App(): React.ReactElement {
  const { theme, toggleTheme } = useTheme();
  const [activeTab, setActiveTab] = useState<'world' | 'trips' | 'polaroids'>('world');
  const [stats, setStats] = useState<FootprintStats>({
    countryCount: 0,
    cityCount: 0,
    visitedCountryCodes: [],
    years: [],
  });
  const [companions, setCompanions] = useState<Companion[]>([]);
  const [footprints, setFootprints] = useState<Footprint[]>([]);
  const [allFootprints, setAllFootprints] = useState<Footprint[]>([]);
  const [wishes, setWishes] = useState<Wish[]>([]);
  const [allWishes, setAllWishes] = useState<Wish[]>([]);
  const [wishStats, setWishStats] = useState<{ totalCount: number; unfulfilledCount: number }>({
    totalCount: 0,
    unfulfilledCount: 0,
  });
  const [trips, setTrips] = useState<Trip[]>([]);
  const [filter, setFilter] = useState<FootprintFilter>({});
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [trails, setTrails] = useState<Trail[]>([]);
  const [fogEnabled, setFogEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('roamlog_fog_enabled') !== 'false';
    } catch {
      return true;
    }
  });
  const [stampCabinetOpen, setStampCabinetOpen] = useState(false);
  const [timelineImportOpen, setTimelineImportOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadTrails()
      .then((t) => {
        if (!cancelled) setTrails(t);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const [illuminationMode, setIlluminationMode] = useState<IlluminationMode>(() => {
    try {
      const saved = localStorage.getItem('roamlog_illumination_mode');
      if (saved === 'country' || saved === 'city') return saved;
    } catch {
      // fallback
    }
    return 'city';
  });

  function handleIlluminationModeChange(mode: IlluminationMode) {
    setIlluminationMode(mode);
    try {
      localStorage.setItem('roamlog_illumination_mode', mode);
    } catch {
      // ignore
    }
  }

  const [showWishes, setShowWishes] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('roamlog_show_wishes');
      if (saved !== null) return saved === 'true';
    } catch {
      // fallback
    }
    return true;
  });

  function handleShowWishesChange(show: boolean) {
    setShowWishes(show);
    try {
      localStorage.setItem('roamlog_show_wishes', String(show));
    } catch {
      // ignore
    }
  }

  const [selectedFootprint, setSelectedFootprint] = useState<Footprint | null>(null);
  const [selectedFootprintStack, setSelectedFootprintStack] = useState<Footprint[]>([]);
  const [selectedWish, setSelectedWish] = useState<Wish | null>(null);
  const [fulfillingWish, setFulfillingWish] = useState<Wish | null>(null);
  const [routeCoordinates, setRouteCoordinates] = useState<Coordinates[]>([]);
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [checkInCoords, setCheckInCoords] = useState<Coordinates | null>(null);
  const [preselectedTripDay, setPreselectedTripDay] = useState<{
    tripId: string;
    tripDayId: string;
  } | null>(null);
  const [retroImportOpen, setRetroImportOpen] = useState(false);
  const [wishModalOpen, setWishModalOpen] = useState(false);
  const [isMapReplaying, setIsMapReplaying] = useState(false);

  // Firebase Real-time Cloud Sync State
  const [firebaseSyncModalOpen, setFirebaseSyncModalOpen] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [syncErrorMessage, setSyncErrorMessage] = useState<string | null>(null);
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(() => {
    try {
      return localStorage.getItem('roamlog_last_sync_time') || null;
    } catch {
      return null;
    }
  });

  const handleSelectFootprint = useCallback((fp: Footprint) => {
    setSelectedFootprintStack([fp]);
    setSelectedFootprint(fp);
  }, []);

  const handleSelectFootprintCluster = useCallback((cluster: Footprint[]) => {
    if (cluster.length === 0) return;
    setSelectedFootprintStack(cluster);
    setSelectedFootprint(cluster[0]);
  }, []);

  async function loadAll(currentFilter: FootprintFilter = filter) {
    try {
      const hasActiveFilter = Boolean(
        currentFilter.year ||
          currentFilter.countryCode ||
          currentFilter.companionId ||
          currentFilter.tripId
      );
      const [st, comps, fps, lifetimeFps, trs, allWs, wst] = await Promise.all([
        api.getStats(),
        api.listCompanions(),
        api.listFootprints(currentFilter),
        hasActiveFilter ? api.listFootprints() : Promise.resolve<Footprint[] | null>(null),
        api.listTrips(),
        api.listWishes(true),
        api.getWishStats(),
      ]);
      setStats(st);
      setCompanions(comps);
      setFootprints(fps);
      setAllFootprints(lifetimeFps ?? fps);
      setTrips(trs);
      setAllWishes(allWs);
      setWishes(allWs.filter((w) => !w.fulfilledFootprintId));
      setWishStats(wst);

      const nextFilter = { ...currentFilter };
      let filterChanged = false;
      if (nextFilter.year && !st.years.includes(nextFilter.year)) {
        delete nextFilter.year;
        filterChanged = true;
      }
      if (nextFilter.countryCode && !st.visitedCountryCodes.includes(nextFilter.countryCode)) {
        delete nextFilter.countryCode;
        filterChanged = true;
      }
      if (filterChanged) {
        setFilter(nextFilter);
      }

      if (currentFilter.tripId) {
        const activeTrip = trs.find((t) => t.id === currentFilter.tripId);
        setRouteCoordinates(activeTrip ? computeTripRouteCoordinates(activeTrip) : []);
      }
    } catch {
      // Graceful fallback before backend is populated
    }
  }

  useEffect(() => {
    loadAll(filter);
  }, [filter.year, filter.countryCode, filter.companionId, filter.tripId]);

  const filterRef = useRef(filter);
  filterRef.current = filter;

  const syncInFlightRef = useRef(false);
  const syncQueuedUidRef = useRef<string | null>(null);
  const lastLocalUploadAtRef = useRef(0);

  // Firebase Cloud Sync Runner (serialized single-flight mutex prevents concurrent wipe-and-replace races)
  const runSync = useCallback(
    async (uidOverride?: string) => {
      const uid = uidOverride || firebaseUser?.uid;
      if (!uid) {
        setSyncStatus('idle');
        return;
      }
      if (syncInFlightRef.current) {
        syncQueuedUidRef.current = uid;
        return;
      }
      syncInFlightRef.current = true;
      setSyncStatus('syncing');
      setSyncErrorMessage(null);

      try {
        const localDeleted = getLocalDeletedIds();
        const remoteDeleted = await fetchRemoteDeletedIds(uid);
        const allDeleted = Array.from(new Set([...localDeleted, ...remoteDeleted]));
        if (allDeleted.length > localDeleted.length) {
          try {
            localStorage.setItem('roamlog_deleted_ids', JSON.stringify(allDeleted));
          } catch {
            // ignore
          }
        }
        const deletedSet = new Set(allDeleted);

        const localPayload = await api.exportBackup();
        const storedTrails = await loadTrails();
        if (storedTrails.length > 0) {
          localPayload.trails = exportSyncableTrailsSummary(storedTrails, 450000);
        }
        localPayload.polaroidPreferences = exportPolaroidPreferences();
        const remote = await fetchRemoteFirebaseData(uid);

        // Delete any tombstoned items that still exist in remote Firestore
        for (const delId of allDeleted) {
          if ((remote.footprints || []).some((f) => f.id === delId)) {
            await deleteFromFirebase(uid, 'footprints', delId);
          }
          if ((remote.wishes || []).some((w) => w.id === delId)) {
            await deleteFromFirebase(uid, 'wishes', delId);
          }
          if ((remote.trips || []).some((t) => t.id === delId)) {
            await deleteFromFirebase(uid, 'trips', delId);
          }
          if ((remote.companions || []).some((c) => c.id === delId)) {
            await deleteFromFirebase(uid, 'companions', delId);
          }
          if ((remote.trails || []).some((tr) => tr.id === delId)) {
            await deleteFromFirebase(uid, 'trails', delId);
          }
        }

        const { merged, localChanged, remoteChanged } = mergeBackupStores(localPayload, remote, deletedSet);

        if (localChanged) {
          await api.importBackup(merged);
          if (merged.polaroidPreferences) {
            applyPolaroidPreferences(merged.polaroidPreferences);
          }
          const updatedTrails = await syncTrailsWithRemote(merged.trails || [], deletedSet);
          setTrails(updatedTrails);
          await loadAll(filterRef.current);
        } else if (storedTrails.some((t) => deletedSet.has(t.id))) {
          const updatedTrails = await syncTrailsWithRemote(merged.trails || [], deletedSet);
          setTrails(updatedTrails);
        }

        const shouldUpload =
          remoteChanged ||
          (remote.footprints.length === 0 && (merged.footprints.length > 0 || (merged.wishes?.length || 0) > 0 || merged.trips.length > 0));
        if (shouldUpload) {
          lastLocalUploadAtRef.current = Date.now();
          await uploadToFirebase(uid, merged, remote);
          lastLocalUploadAtRef.current = Date.now();
        }

        if (allDeleted.length > remoteDeleted.length) {
          await saveRemoteDeletedIds(uid, allDeleted);
        }

        const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        setLastSyncTime(nowStr);
        try {
          localStorage.setItem('roamlog_last_sync_time', nowStr);
        } catch {
          // ignore
        }
        setSyncStatus('synced');
      } catch (err: any) {
        setSyncStatus('error');
        setSyncErrorMessage(err.message || '雲端同步失敗');
      } finally {
        syncInFlightRef.current = false;
        const queuedUid = syncQueuedUidRef.current;
        syncQueuedUidRef.current = null;
        if (queuedUid) {
          void runSync(queuedUid);
        }
      }
    },
    [firebaseUser?.uid]
  );

  // Check redirect result on load (for mobile logins)
  useEffect(() => {
    checkRedirectResult().then((user) => {
      if (user) {
        setFirebaseUser(user);
        runSync(user.uid);
      }
    });
  }, []);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsubscribe = onFirebaseAuthState((user) => {
      setFirebaseUser(user);
      if (user) {
        runSync(user.uid);
      } else {
        setSyncStatus('idle');
      }
    });
    return () => unsubscribe();
  }, []);

  // Listen to real-time changes across devices (debounced & routed through runSync mutex)
  useEffect(() => {
    if (!firebaseUser) return;
    let snapshotDebounceTimer: number | null = null;
    const unsubscribe = subscribeToFirebaseChanges(firebaseUser.uid, () => {
      // Skip immediate echo triggered by our own batch upload
      if (Date.now() - lastLocalUploadAtRef.current < 2500) {
        return;
      }
      if (snapshotDebounceTimer !== null) {
        window.clearTimeout(snapshotDebounceTimer);
      }
      snapshotDebounceTimer = window.setTimeout(() => {
        snapshotDebounceTimer = null;
        void runSync(firebaseUser.uid);
      }, 600);
    });

    const onOnline = () => {
      runSync(firebaseUser.uid);
    };
    window.addEventListener('online', onOnline);

    let polaroidSyncTimer: number | null = null;
    const unsubLocalPolaroid = onPolaroidUserStyleChange(() => {
      if (polaroidSyncTimer !== null) {
        window.clearTimeout(polaroidSyncTimer);
      }
      polaroidSyncTimer = window.setTimeout(() => {
        polaroidSyncTimer = null;
        runSync(firebaseUser.uid);
      }, 350);
    });

    return () => {
      unsubscribe();
      window.removeEventListener('online', onOnline);
      unsubLocalPolaroid();
      if (snapshotDebounceTimer !== null) {
        window.clearTimeout(snapshotDebounceTimer);
      }
      if (polaroidSyncTimer !== null) {
        window.clearTimeout(polaroidSyncTimer);
      }
    };
  }, [firebaseUser?.uid, runSync]);

  async function handleGoogleLogin() {
    try {
      setSyncStatus('syncing');
      setSyncErrorMessage(null);
      const user = await loginWithGoogle();
      setFirebaseUser(user);
      await runSync(user.uid);
    } catch (err: any) {
      setSyncStatus('error');
      setSyncErrorMessage(err.message || 'Google 登入失敗');
      setFirebaseSyncModalOpen(true);
    }
  }

  async function handleLogout() {
    try {
      await logoutFirebase();
      setFirebaseUser(null);
      setSyncStatus('idle');
      setSyncErrorMessage(null);
    } catch {
      // ignore
    }
  }

  async function handleUpdateFootprint(id: string, patch: Partial<CreateFootprintInput>) {
    const prevFp =
      allFootprints.find((f) => f.id === id) ?? footprints.find((f) => f.id === id);
    if (patch.photos && prevFp) {
      const nextPhotoIds = new Set(patch.photos.map((p) => p.id));
      for (const oldPhoto of prevFp.photos || []) {
        if (!nextPhotoIds.has(oldPhoto.id)) {
          recordLocalDeletedId(oldPhoto.id);
        }
      }
    }
    if (
      prevFp &&
      (patch.tripId !== undefined || patch.tripDayId !== undefined) &&
      (patch.tripId !== prevFp.tripId || patch.tripDayId !== prevFp.tripDayId)
    ) {
      for (const t of trips) {
        for (const d of t.days || []) {
          for (const item of d.items || []) {
            if (item.footprintId === id) {
              recordLocalDeletedId(item.id);
            }
          }
        }
      }
    }
    const updated = await api.updateFootprint(id, patch);
    setSelectedFootprint((curr) => (curr && curr.id === id ? updated : curr));
    setSelectedFootprintStack((prev) => prev.map((item) => (item.id === id ? updated : item)));
    await loadAll(filter);
    if (firebaseUser) {
      await saveRemoteDeletedIds(firebaseUser.uid, getLocalDeletedIds());
      await runSync();
    }
    return updated;
  }

  async function handleUpdateWish(id: string, patch: Partial<CreateWishInput>) {
    const updated = await api.updateWish(id, patch);
    setSelectedWish(updated);
    await loadAll(filter);
    if (firebaseUser) {
      await runSync();
    }
    return updated;
  }

  async function handleDeleteTrail(trailId: string) {
    recordLocalDeletedId(trailId);
    await deleteTrail(trailId);
    const updated = await loadTrails();
    setTrails(updated);
    if (firebaseUser) {
      await deleteFromFirebase(firebaseUser.uid, 'trails', trailId);
      await saveRemoteDeletedIds(firebaseUser.uid, getLocalDeletedIds());
      await runSync();
    }
  }

  async function handleClearAllTrails() {
    for (const t of trails) {
      recordLocalDeletedId(t.id);
    }
    const prevTrails = [...trails];
    await clearAllTrails();
    setTrails([]);
    if (firebaseUser) {
      for (const t of prevTrails) {
        await deleteFromFirebase(firebaseUser.uid, 'trails', t.id);
      }
      await saveRemoteDeletedIds(firebaseUser.uid, getLocalDeletedIds());
      await runSync();
    }
  }

  async function handleDeleteFootprint(id: string) {
    recordLocalDeletedId(id);
    for (const t of trips) {
      for (const d of t.days || []) {
        for (const item of d.items || []) {
          if (item.footprintId === id) {
            recordLocalDeletedId(item.id);
          }
        }
      }
    }
    await api.deleteFootprint(id);
    setSelectedFootprintStack((prev) => {
      const remaining = prev.filter((item) => item.id !== id);
      setSelectedFootprint((curr) => {
        if (!curr || curr.id !== id) return curr;
        return remaining[0] ?? null;
      });
      return remaining;
    });
    await loadAll(filter);
    if (firebaseUser) {
      await deleteFromFirebase(firebaseUser.uid, 'footprints', id);
      await saveRemoteDeletedIds(firebaseUser.uid, getLocalDeletedIds());
      await runSync();
    }
  }

  async function handleDeleteWish(id: string) {
    recordLocalDeletedId(id);
    await api.deleteWish(id);
    setSelectedWish(null);
    await loadAll(filter);
    if (firebaseUser) {
      await deleteFromFirebase(firebaseUser.uid, 'wishes', id);
      await saveRemoteDeletedIds(firebaseUser.uid, getLocalDeletedIds());
      await runSync();
    }
  }

  async function handleDeleteTrip(tripId: string) {
    const targetTrip = trips.find((t) => t.id === tripId);
    recordLocalDeletedId(tripId);
    if (targetTrip) {
      for (const d of targetTrip.days || []) {
        recordLocalDeletedId(d.id);
        for (const item of d.items || []) {
          recordLocalDeletedId(item.id);
        }
      }
    }
    await api.deleteTrip(tripId);
    await loadAll(filter);
    if (firebaseUser) {
      await deleteFromFirebase(firebaseUser.uid, 'trips', tripId);
      await saveRemoteDeletedIds(firebaseUser.uid, getLocalDeletedIds());
      await runSync();
    }
  }

  async function handleDeleteTripItem(
    itemId: string,
    linkedFootprintId?: string | null,
    keepFootprint: boolean = false
  ) {
    recordLocalDeletedId(itemId);
    if (linkedFootprintId && !keepFootprint) {
      recordLocalDeletedId(linkedFootprintId);
    }
    await api.deleteTripItem(itemId, { keepFootprint });
    await loadAll(filter);
    if (firebaseUser) {
      if (linkedFootprintId && !keepFootprint) {
        await deleteFromFirebase(firebaseUser.uid, 'footprints', linkedFootprintId);
      }
      await saveRemoteDeletedIds(firebaseUser.uid, getLocalDeletedIds());
      await runSync();
    }
  }

  function handleStartFulfillWish(wish: Wish) {
    setSelectedWish(null);
    setFulfillingWish(wish);
    setCheckInCoords(wish.coordinates);
    setPreselectedTripDay(null);
    setCheckInOpen(true);
  }

  async function handleExportBackup() {
    const payload = await api.exportBackup();
    const storedTrails = await loadTrails();
    if (storedTrails.length > 0) {
      payload.trails = storedTrails;
    }
    payload.polaroidPreferences = exportPolaroidPreferences();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `roamlog-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleImportBackup(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const payload = JSON.parse(text) as BackupPayload;
      if (
        !payload ||
        typeof payload !== 'object' ||
        (!Array.isArray(payload.footprints) &&
          !Array.isArray(payload.trips) &&
          !Array.isArray(payload.wishes) &&
          !Array.isArray(payload.companions))
      ) {
        throw new Error('備份檔案缺少有效的足跡或旅程資料');
      }

      // Remove restored IDs from tombstones so syncing doesn't immediately re-delete recovered data
      const restoredIds = new Set<string>([
        ...(payload.footprints || []).map((f) => f.id),
        ...(payload.footprints || []).flatMap((f) => (f.photos || []).map((p) => p.id)),
        ...(payload.trips || []).map((t) => t.id),
        ...(payload.trips || []).flatMap((t) =>
          (t.days || []).flatMap((d) => [d.id, ...(d.items || []).map((it) => it.id)])
        ),
        ...(payload.wishes || []).map((w) => w.id),
        ...(payload.companions || []).map((c) => c.id),
        ...(payload.trails || []).map((tr) => tr.id),
      ]);
      const prunedDeleted = getLocalDeletedIds().filter((id) => !restoredIds.has(id));
      try {
        localStorage.setItem('roamlog_deleted_ids', JSON.stringify(prunedDeleted));
      } catch {
        // ignore
      }

      await api.importBackup(payload);
      if (payload.polaroidPreferences) {
        applyPolaroidPreferences(payload.polaroidPreferences);
      }
      if (payload.trails && payload.trails.length > 0) {
        await saveTrails(payload.trails);
        const updatedTrails = await loadTrails();
        setTrails(updatedTrails);
      }
      await loadAll(filter);
      if (firebaseUser) {
        await saveRemoteDeletedIds(firebaseUser.uid, prunedDeleted);
        await runSync();
      }
    } catch (err: any) {
      setSyncStatus('error');
      setSyncErrorMessage(err?.message || '備份檔案格式無效，還原失敗');
      setFirebaseSyncModalOpen(true);
    }
  }

  const isWorldView = activeTab === 'world';
  const activeTabIndex = activeTab === 'world' ? 0 : activeTab === 'trips' ? 1 : 2;

  return (
    <div
      className={`bg-journal-canvas text-ink flex flex-col ${
        isWorldView ? 'h-[100dvh] overflow-hidden' : 'min-h-[100dvh]'
      }`}
    >
      <BackgroundEffects theme={theme} />

      {/* Minimalist Top Bar */}
      <header
        className="sticky top-0 z-30 bg-canvas/80 backdrop-blur-xl border-b border-line/60 px-3 sm:px-6 pb-2 sm:pb-2.5"
        style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}
      >
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-2">
          {/* Left: Menu Trigger + Brand */}
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setSettingsOpen((v) => !v)}
              aria-label="選單與偏好與資料設定"
              title="開啟選單與設定"
              className={`liquid-glass w-9 h-9 rounded-full flex items-center justify-center transition cursor-pointer shrink-0 ${
                settingsOpen ? 'text-accent' : 'text-ink-soft hover:text-ink'
              }`}
            >
              <Menu className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2 min-w-0">
              <TentMark className="w-7 h-7 sm:w-8 sm:h-8 shrink-0 shadow-xs" />
              <h1 className="font-display text-sm sm:text-base leading-tight text-ink flex items-center gap-1 font-extrabold whitespace-nowrap">
                RoamLog
              </h1>
            </div>
          </div>

          {/* Right: Subtle Cloud Status + Theme Toggle */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setFirebaseSyncModalOpen(true)}
              className={`liquid-glass h-9 px-2.5 sm:px-3 rounded-full flex items-center gap-1.5 text-xs font-semibold transition cursor-pointer ${
                firebaseUser
                  ? syncStatus === 'syncing'
                    ? 'text-accent'
                    : syncStatus === 'error'
                    ? 'text-red-500'
                    : 'text-moss'
                  : 'text-ink-soft hover:text-ink'
              }`}
              title={
                firebaseUser
                  ? `Google 雲端同步 (${firebaseUser.email || '已連結'}) - 最後同步: ${lastSyncTime || '剛剛'}`
                  : '登入 Google 帳號無縫同步'
              }
            >
              {firebaseUser && syncStatus === 'syncing' ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : firebaseUser && syncStatus === 'error' ? (
                <AlertCircle className="w-3.5 h-3.5" />
              ) : (
                <Cloud className={`w-3.5 h-3.5 ${firebaseUser ? '' : 'text-accent'}`} />
              )}
              <span className="hidden sm:inline">
                {firebaseUser
                  ? syncStatus === 'syncing'
                    ? '同步中'
                    : syncStatus === 'error'
                    ? '異常'
                    : '已同步'
                  : '同步'}
              </span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'light' ? '切換深色模式' : '切換明亮模式'}
              title={theme === 'light' ? '切換深色模式' : '切換明亮模式'}
              className="liquid-glass w-9 h-9 rounded-full flex items-center justify-center text-ink-soft hover:text-ink transition cursor-pointer"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4 text-sun" />}
            </button>
          </div>
        </div>
      </header>

      {/* Left Slide-Out Liquid Glass Drawer */}
      {settingsOpen && (
        <div
          className="fixed inset-0 z-40 bg-overlay/50 backdrop-blur-[2px] transition-opacity"
          onClick={() => setSettingsOpen(false)}
        />
      )}
      <aside
        aria-label="工具與設定側邊欄"
        className={`fixed top-0 left-0 bottom-0 z-50 w-[min(320px,86vw)] liquid-glass border-r border-line/70 flex flex-col transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
          settingsOpen
            ? 'translate-x-0 pointer-events-auto'
            : '-translate-x-full pointer-events-none'
        }`}
        style={{
          paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
          paddingBottom: 'max(1rem, env(safe-area-inset-bottom))',
        }}
      >
        {/* Drawer Header */}
        <div className="px-4 pb-3 border-b border-line/70 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <TentMark className="w-8 h-8 shrink-0" />
            <div>
              <div className="font-display text-sm font-extrabold text-ink leading-tight">RoamLog</div>
              <div className="text-[11px] text-ink-faint">探索工具與系統設定</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="w-8 h-8 rounded-full flex items-center justify-center text-ink-faint hover:text-ink hover:bg-surface-2/80 transition cursor-pointer"
            aria-label="關閉設定"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Drawer Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
          {/* Group 1: Exploration Tools (always mounted for smooth transitions & quick access) */}
          <div className="space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-ink-faint px-1">
              探索工具
            </div>

            <button
              type="button"
              data-testid="fog-toggle-btn"
              data-active={fogEnabled ? 'true' : 'false'}
              onClick={() => {
                setFogEnabled((prev) => {
                  const next = !prev;
                  try {
                    localStorage.setItem('roamlog_fog_enabled', String(next));
                  } catch {}
                  return next;
                });
              }}
              aria-label={fogEnabled ? '關閉迷霧探索' : '開啟迷霧探索'}
              className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-2xl bg-surface-2/65 hover:bg-surface-2 border border-line/70 transition cursor-pointer text-left"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                    fogEnabled ? 'bg-accent/15 text-accent' : 'bg-surface text-ink-faint'
                  }`}
                >
                  <CloudFog className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-ink">迷霧探索</div>
                  <div className="text-[10px] text-ink-faint truncate">
                    {fogEnabled ? '已開啟未探索區域迷霧' : '目前顯示完整地圖'}
                  </div>
                </div>
              </div>
              <span
                className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                  fogEnabled ? 'bg-accent justify-end' : 'bg-line justify-start'
                }`}
              >
                <span className="w-5 h-5 rounded-full bg-white shadow-xs block" />
              </span>
            </button>

            <button
              type="button"
              data-testid="timeline-import-btn"
              onClick={() => {
                setSettingsOpen(false);
                setTimelineImportOpen(true);
              }}
              aria-label="匯入時間軸軌跡"
              className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-2xl bg-surface-2/65 hover:bg-surface-2 border border-line/70 transition cursor-pointer text-left"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-moss/15 text-moss flex items-center justify-center shrink-0">
                  <FileUp className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-ink">匯入時間軸 / GPX</div>
                  <div className="text-[10px] text-ink-faint truncate">Google 時間軸與軌跡檔</div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-ink-faint shrink-0" />
            </button>

            <button
              type="button"
              data-testid="stamp-cabinet-btn"
              onClick={() => {
                setSettingsOpen(false);
                setStampCabinetOpen(true);
              }}
              aria-label="旅行手帳印章館"
              className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-2xl bg-surface-2/65 hover:bg-surface-2 border border-line/70 transition cursor-pointer text-left"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-sun/15 text-sun flex items-center justify-center shrink-0">
                  <Award className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-ink">印章成就館</div>
                  <div className="text-[10px] text-ink-faint truncate">檢視已解鎖旅行徽章</div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-ink-faint shrink-0" />
            </button>
          </div>

          {/* Group 2: Preferences & Data Settings (mounted when drawer is open) */}
          {settingsOpen && (
            <div className="space-y-4 border-t border-line/70 pt-4">
              <div className="flex items-center gap-2 font-display text-xs font-bold text-ink-soft px-1">
                <Sliders className="w-3.5 h-3.5 text-accent" />
                <span>偏好與資料設定</span>
              </div>

              {/* Section 1: 地圖點亮範圍 */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-ink flex items-center gap-1.5">
                    <Compass className="w-4 h-4 text-accent" />
                    地圖點亮範圍
                  </label>
                  <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-amber-500/10 text-accent border border-accent/20">
                    {illuminationMode === 'city' ? '城市生活圈' : '完整國境版圖'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-surface-2/80 border border-line rounded-xl">
                  <button
                    type="button"
                    data-testid="illumination-mode-city"
                    onClick={() => handleIlluminationModeChange('city')}
                    className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      illuminationMode === 'city'
                        ? 'bg-accent text-on-accent shadow-xs ring-1 ring-accent/30'
                        : 'text-ink-soft hover:text-ink hover:bg-surface/50'
                    }`}
                  >
                    <Building2 className="w-3.5 h-3.5" />
                    <span>僅限城市</span>
                  </button>
                  <button
                    type="button"
                    data-testid="illumination-mode-country"
                    onClick={() => handleIlluminationModeChange('country')}
                    className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      illuminationMode === 'country'
                        ? 'bg-accent text-on-accent shadow-xs ring-1 ring-accent/30'
                        : 'text-ink-soft hover:text-ink hover:bg-surface/50'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>整個國家</span>
                  </button>
                </div>
                <p className="text-[11px] text-ink-faint leading-relaxed">
                  {illuminationMode === 'city'
                    ? '僅點亮地標所在城市的生活圈光暈，不擴及全境。'
                    : '點亮已造訪地標所屬的完整國家地圖版圖。'}
                </p>
              </div>

              {/* Section 2: 心願地點顯示 */}
              <div className="space-y-2 border-t border-line/70 pt-3">
                <label className="text-xs font-semibold text-ink-soft block">
                  心願地點圖釘
                </label>
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-surface-2/80 border border-line rounded-xl">
                  <button
                    type="button"
                    onClick={() => handleShowWishesChange(true)}
                    className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                      showWishes
                        ? 'bg-sun text-paper-ink font-bold shadow-xs'
                        : 'text-ink-soft hover:text-ink'
                    }`}
                  >
                    <Star className="w-3.5 h-3.5 fill-current" />
                    <span>顯示心願</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleShowWishesChange(false)}
                    className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                      !showWishes
                        ? 'bg-accent text-on-accent shadow-xs'
                        : 'text-ink-soft hover:text-ink'
                    }`}
                  >
                    <EyeOff className="w-3.5 h-3.5" />
                    <span>暫時隱藏</span>
                  </button>
                </div>
              </div>

              {/* Section 2.5: Google 雲端雙向同步 */}
              <div className="space-y-2 border-t border-line/70 pt-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-ink-soft block">
                    Google 雲端雙向同步
                  </label>
                  {firebaseUser && (
                    <span className="text-[10px] text-moss font-semibold flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      已連線
                    </span>
                  )}
                </div>

                {firebaseUser ? (
                  <div className="p-2.5 bg-surface-2/80 border border-line rounded-xl space-y-2">
                    <div className="text-[11px] text-ink font-semibold truncate">
                      {firebaseUser.email}
                    </div>
                    <div className="text-[10px] text-ink-faint">
                      最後同步：{lastSyncTime || '剛剛'}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          runSync();
                          setSettingsOpen(false);
                        }}
                        disabled={syncStatus === 'syncing'}
                        className="btn-primary py-1.5 px-2 text-xs flex items-center justify-center gap-1"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
                        <span>立即同步</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSettingsOpen(false);
                          setFirebaseSyncModalOpen(true);
                        }}
                        className="btn-soft py-1.5 px-2 text-xs flex items-center justify-center gap-1"
                      >
                        <span>管理帳號</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsOpen(false);
                      setFirebaseSyncModalOpen(true);
                    }}
                    className="btn-soft w-full py-2 px-3 text-xs flex items-center justify-center gap-1.5 text-accent"
                  >
                    <Cloud className="w-3.5 h-3.5" />
                    <span>以 Google 帳號一鍵登入</span>
                  </button>
                )}
              </div>

              {/* Section 3: 資料備份與還原 */}
              <div className="space-y-2 border-t border-line/70 pt-3">
                <label className="text-xs font-semibold text-ink-soft block">
                  資料備份與還原
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      handleExportBackup();
                      setSettingsOpen(false);
                    }}
                    className="btn-soft w-full py-2 px-3 text-xs flex items-center justify-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5 text-moss" />
                    <span>匯出備份</span>
                  </button>

                  <label className="btn-soft w-full py-2 px-3 text-xs flex items-center justify-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5 text-accent" />
                    <span>還原備份</span>
                    <input
                      type="file"
                      accept="application/json"
                      onChange={(e) => {
                        handleImportBackup(e);
                        setSettingsOpen(false);
                      }}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <main
        className={`flex-1 max-w-7xl w-full mx-auto px-2.5 sm:px-6 pt-2.5 sm:pt-3.5 space-y-2.5 sm:space-y-3.5 flex flex-col ${
          isWorldView ? 'min-h-0 overflow-hidden pb-3 sm:pb-4' : 'pb-24 sm:pb-28'
        }`}
      >
        {activeTab === 'world' ? (
          <>
            <StatsBar
              stats={stats}
              wishCount={wishStats.unfulfilledCount}
              companions={companions}
              filter={filter}
              onFilterChange={(nextFilter) => {
                setFilter(nextFilter);
                if (!nextFilter.tripId) {
                  setRouteCoordinates([]);
                }
              }}
              onOpenCheckIn={() => {
                setFulfillingWish(null);
                setCheckInCoords(null);
                setPreselectedTripDay(null);
                setCheckInOpen(true);
              }}
              onOpenRetroImport={() => setRetroImportOpen(true)}
              onOpenAddWish={() => setWishModalOpen(true)}
            />

            <div className="flex-1 min-h-0 flex flex-col">
              <WorldMapView
                footprints={footprints}
                fogFootprints={allFootprints}
                wishes={showWishes ? wishes : []}
                visitedCountryCodes={
                  filter.year || filter.countryCode || filter.companionId || filter.tripId
                    ? Array.from(
                        new Set(
                          footprints
                            .map((fp) => fp.countryCode?.trim().toUpperCase())
                            .filter(Boolean)
                        )
                      )
                    : stats.visitedCountryCodes
                }
                routeCoordinates={routeCoordinates}
                theme={theme}
                trails={trails}
                fogEnabled={fogEnabled}
                illuminationMode={illuminationMode}
                showGallery={false}
                onSelectFootprint={handleSelectFootprint}
                onSelectFootprintCluster={handleSelectFootprintCluster}
                onSelectWish={(w) => setSelectedWish(w)}
                onDeleteFootprint={handleDeleteFootprint}
                onReplayActiveChange={setIsMapReplaying}
                onMapClick={(coords) => {
                  setFulfillingWish(null);
                  setCheckInCoords(coords);
                  setPreselectedTripDay(null);
                  setCheckInOpen(true);
                }}
              />
            </div>
          </>
        ) : activeTab === 'polaroids' ? (
          <>
            <StatsBar
              stats={stats}
              wishCount={wishStats.unfulfilledCount}
              companions={companions}
              filter={filter}
              onFilterChange={(nextFilter) => {
                setFilter(nextFilter);
                if (!nextFilter.tripId) {
                  setRouteCoordinates([]);
                }
              }}
            />
            <PolaroidGalleryView
              footprints={footprints}
              onSelectFootprint={handleSelectFootprint}
              onDeleteFootprint={handleDeleteFootprint}
              animateEntrance={true}
            />
          </>
        ) : (
          <TripsView
            trips={trips}
            companions={companions}
            onRefresh={async () => {
              await loadAll(filter);
              if (firebaseUser) runSync();
            }}
            onDeleteTrip={handleDeleteTrip}
            onDeleteTripItem={handleDeleteTripItem}
            onSelectFootprint={handleSelectFootprint}
            onOpenLiveCheckIn={(tripId, tripDayId) => {
              setFulfillingWish(null);
              setCheckInCoords(null);
              setPreselectedTripDay({ tripId, tripDayId });
              setCheckInOpen(true);
            }}
            onViewTripOnMap={(tripId, coords) => {
              setFilter((prev) => ({ ...prev, tripId }));
              setRouteCoordinates(coords);
              setActiveTab('world');
            }}
          />
        )}
      </main>

      {/* iOS Liquid Glass Floating Bottom Dock (hidden during Journey Replay so controls stay unobstructed) */}
      {!(isMapReplaying && activeTab === 'world') && (
        <>
          {quickAddOpen && (
            <div
              className="fixed inset-0 z-30"
              onClick={() => setQuickAddOpen(false)}
            />
          )}
          <div
            className="fixed bottom-4 inset-x-4 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 z-40 flex items-center justify-between sm:justify-center gap-3 sm:gap-4 pointer-events-none"
            style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
          >
        {/* Icon-Only Sliding-Pill Glass Segmented Control */}
        <nav
          aria-label="主要導覽切換"
          className="liquid-glass pointer-events-auto relative grid grid-cols-3 p-1 rounded-full w-[196px] sm:w-[216px]"
        >
          {/* Smooth Sliding Liquid Glass Pill */}
          <span
            aria-hidden="true"
            className="liquid-glass-pill absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/3)] rounded-full pointer-events-none"
            style={{
              transform: `translateX(${activeTabIndex * 100}%)`,
            }}
          />

          <button
            type="button"
            aria-label="世界足跡地圖"
            title="世界足跡地圖"
            onClick={() => {
              setActiveTab('world');
              setQuickAddOpen(false);
            }}
            className={`relative z-10 flex items-center justify-center py-2.5 rounded-full transition-colors duration-200 cursor-pointer ${
              activeTab === 'world' ? 'text-accent' : 'text-ink-soft hover:text-ink'
            }`}
          >
            <MapIcon className="w-5 h-5" />
          </button>

          <button
            type="button"
            aria-label="我的旅程本"
            title={`我的旅程本 (${trips.length})`}
            onClick={() => {
              setActiveTab('trips');
              setQuickAddOpen(false);
            }}
            className={`relative z-10 flex items-center justify-center py-2.5 rounded-full transition-colors duration-200 cursor-pointer ${
              activeTab === 'trips' ? 'text-accent' : 'text-ink-soft hover:text-ink'
            }`}
          >
            <Tent className="w-5 h-5" />
          </button>

          <button
            type="button"
            aria-label="拍立得回憶牆"
            title={`拍立得回憶牆 (${footprints.length})`}
            onClick={() => {
              setActiveTab('polaroids');
              setQuickAddOpen(false);
            }}
            className={`relative z-10 flex items-center justify-center py-2.5 rounded-full transition-colors duration-200 cursor-pointer ${
              activeTab === 'polaroids' ? 'text-accent' : 'text-ink-soft hover:text-ink'
            }`}
          >
            {/* Minimalist Two-Rectangle Polaroid Frame Icon */}
            <svg
              className="w-5 h-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="4" y="2.5" width="16" height="19" rx="2.2" />
              <rect x="7" y="5.5" width="10" height="9.5" rx="0.8" />
            </svg>
          </button>
        </nav>

        {/* Independent Floating Liquid Glass "+" Orb + Popover */}
        <div className="relative pointer-events-auto">
          <div
            className={`absolute right-0 bottom-[76px] w-44 liquid-glass rounded-2xl p-1.5 space-y-1 origin-bottom-right transition-all duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] ${
              quickAddOpen
                ? 'opacity-100 scale-100 translate-y-0 pointer-events-auto'
                : 'opacity-0 scale-90 translate-y-2 pointer-events-none'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setQuickAddOpen(false);
                setFulfillingWish(null);
                setCheckInCoords(null);
                setPreselectedTripDay(null);
                setCheckInOpen(true);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl hover:bg-accent/15 text-ink text-xs font-bold transition cursor-pointer"
            >
              <span className="w-7 h-7 rounded-full bg-accent/15 text-accent flex items-center justify-center shrink-0">
                <Plus className="w-4 h-4" />
              </span>
              <span>打卡踩點</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setQuickAddOpen(false);
                setRetroImportOpen(true);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl hover:bg-moss/15 text-ink text-xs font-bold transition cursor-pointer"
            >
              <span className="w-7 h-7 rounded-full bg-moss/15 text-moss flex items-center justify-center shrink-0">
                <ImagePlus className="w-4 h-4" />
              </span>
              <span>舊照補登</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setQuickAddOpen(false);
                setWishModalOpen(true);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl hover:bg-sun/15 text-ink text-xs font-bold transition cursor-pointer"
            >
              <span className="w-7 h-7 rounded-full bg-sun/15 text-sun flex items-center justify-center shrink-0">
                <Star className="w-4 h-4 fill-sun/50" />
              </span>
              <span>新增心願</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setQuickAddOpen((v) => !v)}
            aria-label={quickAddOpen ? '關閉快速新增選單' : '開啟快速新增選單'}
            aria-expanded={quickAddOpen}
            className="liquid-glass-orb w-16 h-16 rounded-full flex items-center justify-center cursor-pointer"
          >
            <Plus
              className={`w-7 h-7 transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                quickAddOpen ? 'rotate-45' : 'rotate-0'
              }`}
            />
          </button>
        </div>
      </div>
        </>
      )}

      {/* Modals */}
      {selectedWish && (
        <WishCardModal
          wish={selectedWish}
          onClose={() => setSelectedWish(null)}
          onDelete={handleDeleteWish}
          onFulfill={handleStartFulfillWish}
          onUpdate={handleUpdateWish}
        />
      )}

      {wishModalOpen && (
        <WishModal
          onCreated={async () => {
            await loadAll(filter);
            if (firebaseUser) runSync();
          }}
          onClose={() => setWishModalOpen(false)}
        />
      )}

      {selectedFootprint && (
        <PolaroidModal
          footprint={selectedFootprint}
          stack={selectedFootprintStack}
          onSelectStackFootprint={(fp) => setSelectedFootprint(fp)}
          companions={companions}
          trips={trips}
          onClose={() => {
            setSelectedFootprint(null);
            setSelectedFootprintStack([]);
          }}
          onDelete={handleDeleteFootprint}
          onUpdate={handleUpdateFootprint}
        />
      )}

      {checkInOpen && (
        <CheckInModal
          companions={companions}
          trips={trips}
          initialCoordinates={checkInCoords}
          initialTitle={fulfillingWish?.title}
          initialCountryCode={fulfillingWish?.countryCode}
          initialCountryName={fulfillingWish?.countryName}
          initialCityName={fulfillingWish?.cityName}
          initialNote={fulfillingWish?.note}
          preselectedTripDay={preselectedTripDay}
          onCreated={async (fp) => {
            if (fulfillingWish && fp) {
              await api.fulfillWish(fulfillingWish.id, fp.id);
              setFulfillingWish(null);
            }
            await loadAll(filter);
            if (firebaseUser) runSync();
          }}
          onCompanionCreated={(c) => setCompanions((prev) => [...prev, c])}
          onClose={() => {
            setFulfillingWish(null);
            setCheckInOpen(false);
          }}
        />
      )}

      {retroImportOpen && (
        <RetroImportModal
          companions={companions}
          trips={trips}
          onImported={async () => {
            await loadAll(filter);
            if (firebaseUser) runSync();
          }}
          onClose={() => setRetroImportOpen(false)}
        />
      )}

      <TimelineImportModal
        isOpen={timelineImportOpen}
        onClose={() => setTimelineImportOpen(false)}
        trails={trails}
        onDeleteTrail={handleDeleteTrail}
        onClearTrails={handleClearAllTrails}
        onImportSuccess={() => {
          loadTrails().then((t) => {
            setTrails(t);
            if (firebaseUser) runSync();
          });
        }}
      />

      <StampCabinetModal
        isOpen={stampCabinetOpen}
        onClose={() => setStampCabinetOpen(false)}
        footprints={allFootprints}
        trails={trails}
        wishes={allWishes}
      />

      {firebaseSyncModalOpen && (
        <FirebaseSyncModal
          onClose={() => setFirebaseSyncModalOpen(false)}
          onLogin={handleGoogleLogin}
          onLogout={handleLogout}
          onManualSync={() => runSync()}
          isLoggedIn={!!firebaseUser}
          userEmail={firebaseUser?.email}
          userName={firebaseUser?.displayName}
          userPhoto={firebaseUser?.photoURL}
          lastSyncedAt={lastSyncTime}
          syncStatus={syncStatus}
          syncErrorMessage={syncErrorMessage}
        />
      )}
    </div>
  );
}
export default App;
