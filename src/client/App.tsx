import React, { useCallback, useEffect, useState } from 'react';
import {
  Map as MapIcon,
  Tent,
  Download,
  Upload,
  Sun,
  Moon,
  Settings,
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
} from 'lucide-react';
import { api } from './lib/api';
import { useTheme } from './lib/theme';
import { TentMark } from './components/CampDecor';
import { BackgroundEffects } from './components/BackgroundEffects';
import { StatsBar } from './components/StatsBar';
import { WorldMapView } from './components/WorldMapView';
import { PolaroidModal } from './components/PolaroidModal';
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
  const [activeTab, setActiveTab] = useState<'world' | 'trips'>('world');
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
    loadTrails().then((t) => {
      if (!cancelled) setTrails(t);
    });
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

  const handleSelectFootprint = useCallback((fp: Footprint) => setSelectedFootprint(fp), []);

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

  // Firebase Cloud Sync Runner
  const runSync = useCallback(
    async (uidOverride?: string) => {
      const uid = uidOverride || firebaseUser?.uid;
      if (!uid) {
        setSyncStatus('idle');
        return;
      }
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
          const updatedTrails = await syncTrailsWithRemote(merged.trails || [], deletedSet);
          setTrails(updatedTrails);
          await loadAll(filter);
        } else if (storedTrails.some((t) => deletedSet.has(t.id))) {
          const updatedTrails = await syncTrailsWithRemote(merged.trails || [], deletedSet);
          setTrails(updatedTrails);
        }

        if (remoteChanged || remote.footprints.length === 0) {
          await uploadToFirebase(uid, merged);
        }

        await saveRemoteDeletedIds(uid, allDeleted);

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
      }
    },
    [firebaseUser, filter]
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

  // Listen to real-time changes across devices
  useEffect(() => {
    if (!firebaseUser) return;
    const unsubscribe = subscribeToFirebaseChanges(firebaseUser.uid, async () => {
      try {
        const localDeleted = getLocalDeletedIds();
        const remoteDeleted = await fetchRemoteDeletedIds(firebaseUser.uid);
        const allDeleted = Array.from(new Set([...localDeleted, ...remoteDeleted]));
        const deletedSet = new Set(allDeleted);

        const remote = await fetchRemoteFirebaseData(firebaseUser.uid);
        const localPayload = await api.exportBackup();
        const storedTrails = await loadTrails();
        if (storedTrails.length > 0) {
          localPayload.trails = exportSyncableTrailsSummary(storedTrails, 450000);
        }
        const { merged, localChanged } = mergeBackupStores(localPayload, remote, deletedSet);
        if (localChanged) {
          await api.importBackup(merged);
          const updatedTrails = await syncTrailsWithRemote(merged.trails || [], deletedSet);
          setTrails(updatedTrails);
          await loadAll(filter);
        } else if (storedTrails.some((t) => deletedSet.has(t.id))) {
          const updatedTrails = await syncTrailsWithRemote(merged.trails || [], deletedSet);
          setTrails(updatedTrails);
        }
        const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        setLastSyncTime(nowStr);
        setSyncStatus('synced');
      } catch {
        // ignore background sync errors
      }
    });

    const onOnline = () => {
      runSync(firebaseUser.uid);
    };
    window.addEventListener('online', onOnline);

    return () => {
      unsubscribe();
      window.removeEventListener('online', onOnline);
    };
  }, [firebaseUser?.uid]);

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
    if (patch.photos) {
      const prevFp =
        allFootprints.find((f) => f.id === id) ?? footprints.find((f) => f.id === id);
      if (prevFp) {
        const nextPhotoIds = new Set(patch.photos.map((p) => p.id));
        for (const oldPhoto of prevFp.photos || []) {
          if (!nextPhotoIds.has(oldPhoto.id)) {
            recordLocalDeletedId(oldPhoto.id);
          }
        }
      }
    }
    const updated = await api.updateFootprint(id, patch);
    setSelectedFootprint(updated);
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
    setSelectedFootprint(null);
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

  async function handleDeleteTripItem(itemId: string, linkedFootprintId?: string | null) {
    recordLocalDeletedId(itemId);
    if (linkedFootprintId) {
      recordLocalDeletedId(linkedFootprintId);
    }
    await api.deleteTripItem(itemId);
    await loadAll(filter);
    if (firebaseUser) {
      if (linkedFootprintId) {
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
      await api.importBackup(payload);
      if (payload.trails && payload.trails.length > 0) {
        await saveTrails(payload.trails);
        const updatedTrails = await loadTrails();
        setTrails(updatedTrails);
      }
      await loadAll(filter);
      if (firebaseUser) runSync();
    } catch (err: any) {
      setSyncErrorMessage(err?.message || '備份檔案格式無效，還原失敗');
    }
  }

  const tabClass = (active: boolean) =>
    `flex-1 md:flex-none flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
      active ? 'bg-accent text-on-accent shadow-sm' : 'text-ink-soft hover:text-ink'
    }`;

  return (
    <div className="min-h-screen bg-journal-canvas text-ink flex flex-col">
      <BackgroundEffects theme={theme} />

      {/* Top Navigation Bar */}
      <header
        className="sticky top-0 z-30 bg-canvas/90 backdrop-blur-md border-b border-line px-2.5 sm:px-6 pb-2 sm:pb-2.5"
        style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}
      >
        <div className="max-w-7xl mx-auto flex flex-wrap md:flex-nowrap items-center justify-between gap-x-2 gap-y-2 md:gap-3">
          {/* Brand */}
          <div className="order-1 flex items-center gap-1.5 sm:gap-2.5 min-w-0 shrink-0">
            <TentMark className="w-7 h-7 sm:w-9 sm:h-9 shrink-0 shadow-xs" />
            <div className="min-w-0">
              <h1 className="font-display text-sm sm:text-lg leading-tight text-ink flex items-center gap-1 sm:gap-1.5 font-extrabold whitespace-nowrap">
                RoamLog <span className="text-accent text-[10px] sm:text-xs">▲</span>
              </h1>
              <p className="text-[10px] sm:text-[11px] text-ink-faint hidden lg:block">
                點亮世界地圖 × 拍立得手帳 × 旅程日誌
              </p>
            </div>
          </div>

          {/* Mode Switcher (full-width second row on mobile, centered on md+) */}
          <nav className="order-3 md:order-2 w-full md:w-auto flex items-center bg-surface-2/80 border border-line rounded-full p-0.5 sm:p-1 shadow-xs">
            <button type="button" onClick={() => setActiveTab('world')} className={tabClass(activeTab === 'world')}>
              <MapIcon className="w-3.5 h-3.5 shrink-0" />
              <span>世界足跡庫</span>
            </button>

            <button type="button" onClick={() => setActiveTab('trips')} className={tabClass(activeTab === 'trips')}>
              <Tent className="w-3.5 h-3.5 shrink-0" />
              <span>我的旅程本 ({trips.length})</span>
            </button>
          </nav>

          {/* Action Pills & Controls */}
          <div className="order-2 md:order-3 flex items-center gap-0.5 sm:gap-1.5 relative shrink-0">
            {firebaseUser ? (
              <button
                type="button"
                onClick={() => setFirebaseSyncModalOpen(true)}
                className={`flex items-center gap-1.5 px-2 sm:px-3 py-1.5 rounded-full text-xs font-semibold transition cursor-pointer ${
                  syncStatus === 'syncing'
                    ? 'bg-accent/15 text-accent border border-accent/30'
                    : syncStatus === 'error'
                    ? 'bg-red-500/15 text-red-500 border border-red-500/30'
                    : 'bg-moss/15 text-moss border border-moss/30'
                }`}
                title={`Google 雲端同步 (${firebaseUser.email || '已連結'}) - 最後同步: ${lastSyncTime || '剛剛'}`}
              >
                {syncStatus === 'syncing' ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : syncStatus === 'error' ? (
                  <AlertCircle className="w-3.5 h-3.5" />
                ) : (
                  <Cloud className="w-3.5 h-3.5" />
                )}
                <span className="hidden lg:inline">
                  {syncStatus === 'syncing' ? '同步中' : syncStatus === 'error' ? '同步異常' : '已同步'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setFirebaseSyncModalOpen(true)}
                className="flex items-center gap-1.5 px-2 sm:px-3 py-1.5 rounded-full text-xs font-semibold bg-surface-2 hover:bg-surface border border-line text-ink-soft hover:text-ink transition cursor-pointer"
                title="登入 Google 帳號無縫同步"
              >
                <Cloud className="w-3.5 h-3.5 text-accent" />
                <span className="hidden lg:inline">登入同步</span>
              </button>
            )}

            {/* Fog Toggle */}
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
              title={fogEnabled ? '迷霧探索：開啟' : '迷霧探索：關閉'}
              className={`btn-ghost p-1.5 sm:p-2 rounded-full flex items-center justify-center transition cursor-pointer ${
                fogEnabled ? 'text-accent bg-accent/15' : 'text-ink-faint'
              }`}
            >
              <CloudFog className="w-4 h-4" />
            </button>

            {/* Timeline Import */}
            <button
              type="button"
              data-testid="timeline-import-btn"
              onClick={() => setTimelineImportOpen(true)}
              aria-label="匯入時間軸軌跡"
              title="匯入 Google 時間軸 (Records.json) / GPX"
              className="btn-ghost p-1.5 sm:p-2 rounded-full flex items-center justify-center text-ink-soft hover:text-accent transition cursor-pointer"
            >
              <FileUp className="w-4 h-4" />
            </button>

            {/* Stamp Cabinet */}
            <button
              type="button"
              data-testid="stamp-cabinet-btn"
              onClick={() => setStampCabinetOpen(true)}
              aria-label="旅行手帳印章館"
              title="旅行手帳印章館"
              className="btn-ghost p-1.5 sm:p-2 rounded-full flex items-center justify-center text-ink-soft hover:text-accent transition cursor-pointer"
            >
              <Award className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'light' ? '切換深色模式' : '切換明亮模式'}
              title={theme === 'light' ? '切換深色模式' : '切換明亮模式'}
              className="btn-ghost p-1.5 sm:p-2 rounded-full"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4 text-sun" />}
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen((v) => !v)}
              aria-label="偏好與資料設定"
              title="系統設定"
              className={`btn-ghost p-1.5 sm:p-2 rounded-full ${settingsOpen ? 'bg-surface-2 text-accent' : ''}`}
            >
              <Settings className="w-4 h-4" />
            </button>

            {/* Settings Popover */}
            {settingsOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setSettingsOpen(false)}
                />
                <div className="absolute right-0 top-10 sm:top-11 z-50 w-72 sm:w-80 max-w-[calc(100vw-1.25rem)] max-h-[80vh] overflow-y-auto panel p-4 shadow-soft space-y-4 border border-line bg-surface">
                <div className="flex items-center justify-between border-b border-line pb-2.5">
                  <div className="flex items-center gap-2 font-display text-sm font-bold text-ink">
                    <Sliders className="w-4 h-4 text-accent" />
                    <span>偏好與資料設定</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(false)}
                    className="p-1 rounded-full text-ink-faint hover:text-ink hover:bg-surface-2 transition cursor-pointer"
                    aria-label="關閉設定"
                  >
                    <X className="w-4 h-4" />
                  </button>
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
                  <div className="grid grid-cols-2 gap-1.5 p-1 bg-surface-2 border border-line rounded-xl">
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
                <div className="space-y-2 border-t border-line pt-3">
                  <label className="text-xs font-semibold text-ink-soft block">
                    心願地點圖釘
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 p-1 bg-surface-2 border border-line rounded-xl">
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
                  <p className="text-[11px] text-ink-faint leading-relaxed">
                    {showWishes
                      ? '在地圖上以金色星標顯示待訪的心願地點。'
                      : '僅顯示已解鎖足跡，暫時隱藏心願星標。'}
                  </p>
                </div>

                {/* Section 2.5: Google 雲端雙向同步 */}
                <div className="space-y-2 border-t border-line pt-3">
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
                    <div className="p-2.5 bg-surface-2 border border-line rounded-xl space-y-2">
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
                  <p className="text-[11px] text-ink-faint leading-relaxed">
                    透過 Google Firebase 即時同步，手機打卡電腦秒級更新。
                  </p>
                </div>

                {/* Section 3: 資料備份與還原 */}
                <div className="space-y-2 border-t border-line pt-3">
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
                  <p className="text-[11px] text-ink-faint leading-relaxed">
                    足跡、旅程與旅伴資料皆保存在本地，隨時可匯出 JSON 備份檔。
                  </p>
                </div>
              </div>
            </>
          )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-2.5 sm:px-6 py-3 sm:py-5 space-y-3 sm:space-y-5 flex flex-col">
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

            <div className="flex-1 flex flex-col">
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
                onSelectFootprint={handleSelectFootprint}
                onSelectWish={(w) => setSelectedWish(w)}
                onDeleteFootprint={handleDeleteFootprint}
                onMapClick={(coords) => {
                  setFulfillingWish(null);
                  setCheckInCoords(coords);
                  setPreselectedTripDay(null);
                  setCheckInOpen(true);
                }}
              />
            </div>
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
          companions={companions}
          onClose={() => setSelectedFootprint(null)}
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
