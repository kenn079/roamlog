import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Search,
  MapPin,
  Navigation,
  Star,
  Plus,
  Camera,
  CloudSun,
  Users,
} from 'lucide-react';
import { api, isSafePhotoUrl } from '../lib/api';
import { compressImage } from '../lib/image';
import { extractPhotoMetadata } from '../lib/exif';
import { formatLocalDate } from '../lib/dateUtils';
import { findMatchingTripDay } from '../lib/tripDateMatch';
import type {
  Companion,
  Coordinates,
  Footprint,
  PhotoItem,
  Trip,
  WeatherInfo,
} from '../../shared/types';

export interface CheckInModalProps {
  companions: Companion[];
  trips: Trip[];
  initialCoordinates?: Coordinates | null;
  initialTitle?: string;
  initialCountryCode?: string;
  initialCountryName?: string;
  initialCityName?: string;
  initialNote?: string;
  preselectedTripDay?: { tripId: string; tripDayId: string } | null;
  onCreated: (footprint?: Footprint) => void;
  onCompanionCreated: (c: Companion) => void;
  onClose: () => void;
}

export function CheckInModal({
  companions,
  trips,
  initialCoordinates,
  initialTitle,
  initialCountryCode,
  initialCountryName,
  initialCityName,
  initialNote,
  preselectedTripDay,
  onCreated,
  onCompanionCreated,
  onClose,
}: CheckInModalProps): React.ReactElement {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<
    Array<{
      title: string;
      displayName: string;
      coordinates: Coordinates;
      countryCode: string;
      countryName: string;
      cityName: string;
    }>
  >([]);
  const [searching, setSearching] = useState(false);
  const [searchEmpty, setSearchEmpty] = useState(false);
  const [hasManualLocation, setHasManualLocation] = useState(Boolean(initialCoordinates));

  const [title, setTitle] = useState(initialTitle ?? '');
  const [coordinates, setCoordinates] = useState<Coordinates>(
    initialCoordinates ?? { lat: 25.0339, lng: 121.5645 }
  );
  const [countryCode, setCountryCode] = useState(initialCountryCode ?? '');
  const [countryName, setCountryName] = useState(initialCountryName ?? '');
  const [cityName, setCityName] = useState(initialCityName ?? '');
  const [monthOnlyMode, setMonthOnlyMode] = useState(false);
  const [visitedAt, setVisitedAt] = useState(() => {
    if (preselectedTripDay) {
      const trip = trips.find((t) => t.id === preselectedTripDay.tripId);
      const day = trip?.days.find((d) => d.id === preselectedTripDay.tripDayId);
      if (day?.date) return day.date;
    }
    return formatLocalDate();
  });
  const [weather, setWeather] = useState<WeatherInfo | null>(null);
  const [note, setNote] = useState(initialNote ?? '');
  const [rating, setRating] = useState<number | null>(5);
  const [selectedCompanionIds, setSelectedCompanionIds] = useState<string[]>([]);
  const [newCompanionName, setNewCompanionName] = useState('');
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [locatingGps, setLocatingGps] = useState(false);
  const [selectedTripId, setSelectedTripId] = useState<string>(
    preselectedTripDay?.tripId ?? ''
  );
  const [selectedTripDayId, setSelectedTripDayId] = useState<string>(
    preselectedTripDay?.tripDayId ?? ''
  );
  const [saving, setSaving] = useState(false);
  const enrichSeqRef = useRef(0);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (initialCoordinates) {
      setCoordinates(initialCoordinates);
      triggerEnrich(initialCoordinates, visitedAt);
    }
  }, [initialCoordinates]);

  async function triggerEnrich(coords: Coordinates, dateStr: string) {
    const seq = ++enrichSeqRef.current;
    try {
      const res = await api.enrich(coords, dateStr);
      if (seq !== enrichSeqRef.current) return;
      if (res.weather) setWeather(res.weather);
      if (res.geo) {
        if (res.geo.countryCode) setCountryCode(res.geo.countryCode);
        if (res.geo.countryName) setCountryName(res.geo.countryName);
        if (res.geo.cityName) setCityName(res.geo.cityName);
      }
    } catch {
      // Ignore enrichment error in offline mode
    }
  }

  async function handleSearch() {
    if (!searchQuery.trim()) return;
    setSearching(true);
    setSearchEmpty(false);
    try {
      const list = await api.searchPlaces(searchQuery);
      setSearchResults(list);
      setSearchEmpty(list.length === 0);
    } finally {
      setSearching(false);
    }
  }

  async function handleSelectPlace(place: {
    title: string;
    displayName: string;
    coordinates: Coordinates;
    countryCode: string;
    countryName: string;
    cityName: string;
  }) {
    setTitle((prev) => prev || place.title);
    setCoordinates(place.coordinates);
    setCountryCode(place.countryCode);
    setCountryName(place.countryName);
    setCityName(place.cityName);
    setHasManualLocation(true);
    setSearchResults([]);
    setSearchEmpty(false);
    await triggerEnrich(place.coordinates, visitedAt);
  }

  function handleUseCurrentGps() {
    if (!navigator.geolocation) {
      setStatusError('此瀏覽器不支援 GPS 定位功能。');
      return;
    }
    setStatusError(null);
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingGps(false);
        const coords = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        };
        setCoordinates(coords);
        setHasManualLocation(true);
        triggerEnrich(coords, visitedAt);
      },
      () => {
        setLocatingGps(false);
        setStatusError('無法取得 GPS 定位，請檢查瀏覽器位置權限或直接搜尋地名。');
      }
    );
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (!files.length) return;
    setStatusError(null);
    setUploadingPhotos(true);
    let appliedExifDate = false;
    try {
      for (const file of files) {
        if (file.type === 'image/svg+xml') continue;
        try {
          if (!appliedExifDate) {
            try {
              const meta = await extractPhotoMetadata(file);
              const exifDate = meta.visitedAt ? meta.visitedAt.slice(0, 10) : null;
              if (exifDate) {
                appliedExifDate = true;
                setMonthOnlyMode(false);
                setVisitedAt(exifDate);
                if (meta.coordinates && !hasManualLocation) {
                  setCoordinates(meta.coordinates);
                  triggerEnrich(meta.coordinates, exifDate);
                } else {
                  triggerEnrich(coordinates, exifDate);
                }
                if (selectedTripId) {
                  const tripObj = trips.find((t) => t.id === selectedTripId);
                  const matched = findMatchingTripDay(tripObj, exifDate);
                  if (matched) setSelectedTripDayId(matched.id);
                }
              } else if (meta.coordinates && !hasManualLocation) {
                setCoordinates(meta.coordinates);
                triggerEnrich(meta.coordinates, visitedAt);
              }
            } catch {
              // EXIF extraction is best-effort
            }
          }
          const compressed = await compressImage(file);
          if (!compressed || !isSafePhotoUrl(compressed)) continue;
          try {
            const uploaded = await api.uploadPhoto(compressed, file.name);
            setPhotos((prev) => [...prev, uploaded]);
          } catch {
            if (isSafePhotoUrl(compressed)) {
              setPhotos((prev) => [
                ...prev,
                { id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, url: compressed, caption: file.name },
              ]);
            }
          }
        } catch (err) {
          if (err instanceof Error && err.message === 'HEIC_UNSUPPORTED') {
            setStatusError(`此瀏覽器不支援直接解析 HEIC 照片（${file.name}），請先轉成 JPG 或 PNG 後上傳。`);
          }
        }
      }
    } finally {
      setUploadingPhotos(false);
    }
  }

  async function handleAddCompanion() {
    if (!newCompanionName.trim()) return;
    const created = await api.createCompanion(newCompanionName.trim());
    onCompanionCreated(created);
    setSelectedCompanionIds((prev) => [...prev, created.id]);
    setNewCompanionName('');
  }

  function toggleCompanion(id: string) {
    setSelectedCompanionIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const finalTitle = title.trim() || searchQuery.trim() || '未命名地標';
    setSaving(true);
    try {
      if (selectedTripDayId) {
        const res = await api.addLiveTripCheckIn(selectedTripDayId, {
          title: finalTitle,
          coordinates,
          countryCode,
          countryName,
          cityName,
          visitedAt,
          photos,
          note,
          rating,
          weather,
          companionIds: selectedCompanionIds.length > 0 ? selectedCompanionIds : undefined,
        });
        onCreated(res.footprint);
      } else {
        const fp = await api.createFootprint({
          title: finalTitle,
          coordinates,
          countryCode,
          countryName,
          cityName,
          visitedAt,
          photos,
          note,
          rating,
          weather,
          companionIds: selectedCompanionIds,
          tripId: selectedTripId || null,
          tripDayId: selectedTripDayId || null,
        });
        onCreated(fp);
      }
      onClose();
    } catch {
      setStatusError('儲存踩點失敗，請稍後再試。');
    } finally {
      setSaving(false);
    }
  }

  const activeTrip = trips.find((t) => t.id === selectedTripId);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay backdrop-blur-sm p-4 overflow-y-auto">
      <div className="w-full max-w-lg panel p-6 text-ink my-8">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display text-lg font-bold flex items-center gap-2">
            <MapPin className="w-5 h-5 text-accent" />
            打卡踩點 / 新增地標回憶
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="btn-ghost p-1.5"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Place Search Bar */}
        <div className="mb-4">
          <div className="flex gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSearch();
                }
              }}
              placeholder="搜尋地標名稱（如：清水寺、巴黎鐵塔）..."
              className="field flex-1 px-3.5 py-2 text-sm"
            />
            <button
              type="button"
              onClick={handleSearch}
              disabled={searching}
              className="btn-soft px-3.5 py-2 text-sm"
            >
              <Search className="w-4 h-4 text-accent" />
              搜尋
            </button>
            <button
              type="button"
              onClick={handleUseCurrentGps}
              disabled={locatingGps}
              title="使用目前 GPS 定位"
              className="btn-soft px-3 py-2 text-sm"
            >
              <Navigation className={`w-4 h-4 text-moss ${locatingGps ? 'animate-pulse' : ''}`} />
            </button>
          </div>

          {searchResults.length > 0 && (
            <div className="mt-2 bg-surface-2 border border-line rounded-2xl overflow-hidden divide-y divide-line max-h-44 overflow-y-auto">
              {searchResults.map((item, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSelectPlace(item)}
                  className="w-full text-left px-3.5 py-2.5 hover:bg-surface transition flex flex-col cursor-pointer"
                >
                  <span className="text-sm font-semibold text-accent">{item.title}</span>
                  <span className="text-xs text-ink-soft truncate">{item.displayName}</span>
                </button>
              ))}
            </div>
          )}

          {searchEmpty && (
            <p className="mt-1.5 text-xs text-ink-soft px-1">
              找不到符合的地點，請嘗試其他關鍵字。
            </p>
          )}
          {statusError && (
            <p className="mt-1.5 text-xs text-danger px-1">
              {statusError}
            </p>
          )}
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          {/* Title & Location Badge */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-ink-soft mb-1">地標名稱 *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="輸入地標名稱"
                className="field w-full px-3 py-2 text-sm"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs text-ink-soft">造訪日期</label>
                <button
                  type="button"
                  onClick={() => {
                    const nextMode = !monthOnlyMode;
                    setMonthOnlyMode(nextMode);
                    setVisitedAt((prev) =>
                      nextMode ? prev.slice(0, 7) : `${prev.slice(0, 7)}-01`
                    );
                  }}
                  className="text-[11px] text-accent hover:underline cursor-pointer"
                >
                  {monthOnlyMode ? '切換完整日期' : '只記得年月'}
                </button>
              </div>
              <input
                type={monthOnlyMode ? 'month' : 'date'}
                value={visitedAt}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  setVisitedAt(nextDate);
                  triggerEnrich(coordinates, nextDate);
                  if (selectedTripId) {
                    const tripObj = trips.find((t) => t.id === selectedTripId);
                    const matched = findMatchingTripDay(tripObj, nextDate);
                    if (matched) setSelectedTripDayId(matched.id);
                  }
                }}
                className="field w-full px-3 py-2 text-sm"
              />
            </div>
          </div>

          {/* Auto Weather & Location Info Strip */}
          <div className="bg-surface-2/80 border border-line rounded-2xl p-3 flex items-center justify-between flex-wrap gap-2 text-xs">
            <div className="flex items-center gap-2 text-ink">
              <MapPin className="w-4 h-4 text-moss" />
              <span>
                {[cityName, countryName || countryCode].filter(Boolean).join(' · ') ||
                  `${coordinates.lat.toFixed(4)}, ${coordinates.lng.toFixed(4)}`}
              </span>
            </div>

            <div className="flex items-center gap-1.5 text-accent font-medium">
              <CloudSun className="w-4 h-4" />
              {weather ? (
                <span>
                  {weather.icon} {weather.tempC}°C {weather.conditionText}
                </span>
              ) : (
                <span className="text-ink-faint">自動抓取天氣中 / 可選填</span>
              )}
            </div>
          </div>

          {/* Photo Upload & Preview */}
          <div>
            <label className="block text-xs text-ink-soft mb-1.5">
              拍立得照片{uploadingPhotos ? '（處理中...）' : ''}
            </label>
            <div className="flex items-center gap-2 flex-wrap">
              {photos.map((p) => (
                <div
                  key={p.id}
                  className="relative w-16 h-16 rounded-xl overflow-hidden border border-line group"
                >
                  <img src={p.url} alt="" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    aria-label="移除照片"
                    onClick={() => setPhotos((prev) => prev.filter((item) => item.id !== p.id))}
                    className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/65 text-white flex items-center justify-center hover:bg-danger transition cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
              <label className="w-16 h-16 rounded-xl border border-dashed border-line hover:border-accent flex flex-col items-center justify-center text-ink-soft hover:text-accent cursor-pointer transition bg-surface-2/50">
                <Camera className="w-5 h-5" />
                <span className="text-[10px] mt-0.5">新增照片</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {/* Note & Star Rating */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs text-ink-soft">隨筆短評</label>
              <div className="flex items-center gap-1">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRating(star)}
                    className="cursor-pointer"
                  >
                    <Star
                      className={`w-4 h-4 ${
                        (rating ?? 0) >= star
                          ? 'fill-sun text-sun'
                          : 'text-ink-faint/40'
                      }`}
                    />
                  </button>
                ))}
              </div>
            </div>
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="寫下一兩句當下的心情或特別回憶..."
              className="field w-full px-3.5 py-2 text-sm"
            />
          </div>

          {/* Companions Selector */}
          <div>
            <label className="block text-xs text-ink-soft mb-1.5 flex items-center gap-1">
              <Users className="w-3.5 h-3.5" />
              同行旅伴
            </label>
            <div className="flex items-center gap-1.5 flex-wrap mb-2">
              {companions.map((c) => {
                const active = selectedCompanionIds.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    data-active={active}
                    onClick={() => toggleCompanion(c.id)}
                    className="chip px-2.5 py-1 text-xs"
                  >
                    {c.name}
                  </button>
                );
              })}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newCompanionName}
                onChange={(e) => setNewCompanionName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleAddCompanion();
                  }
                }}
                placeholder="新增旅伴標籤（如：家人、小美、獨旅）"
                className="field flex-1 px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={handleAddCompanion}
                className="btn-soft px-3 py-1.5 text-xs"
              >
                <Plus className="w-3.5 h-3.5 text-accent" />
                新增旅伴
              </button>
            </div>
          </div>

          {/* Optional Link to Trip */}
          {trips.length > 0 && (() => {
            const autoMatchedDay = activeTrip ? findMatchingTripDay(activeTrip, visitedAt) : null;
            const isAutoMatched = Boolean(autoMatchedDay && autoMatchedDay.id === selectedTripDayId);
            return (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <label className="block text-xs text-ink-soft mb-1">歸屬旅程（選填）</label>
                  <select
                    aria-label="選擇歸屬旅程"
                    value={selectedTripId}
                    onChange={(e) => {
                      const nextTripId = e.target.value;
                      setSelectedTripId(nextTripId);
                      const nextTrip = trips.find((t) => t.id === nextTripId);
                      const matched = findMatchingTripDay(nextTrip, visitedAt);
                      setSelectedTripDayId(matched?.id ?? '');
                    }}
                    className="field w-full px-2.5 py-1.5 text-xs"
                  >
                    <option value="">獨立足跡（不歸屬特定旅程）</option>
                    {trips.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                      </option>
                    ))}
                  </select>
                </div>

                {activeTrip && (
                  <div>
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <label className="text-xs text-ink-soft">旅程天數</label>
                      {isAutoMatched && (
                        <span className="text-[10px] font-semibold text-moss">✓ 依日期自動對應</span>
                      )}
                    </div>
                    <select
                      aria-label="選擇旅程天數"
                      value={selectedTripDayId}
                      onChange={(e) => setSelectedTripDayId(e.target.value)}
                      className="field w-full px-2.5 py-1.5 text-xs"
                    >
                      <option value="">不指定天數</option>
                      {activeTrip.days.map((d) => (
                        <option key={d.id} value={d.id}>
                          Day {d.dayNumber} {d.date ? `(${d.date})` : d.title ? `· ${d.title}` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            );
          })()}

          <div className="flex justify-end gap-2 pt-3 border-t border-line">
            <button type="button" onClick={onClose} className="btn-soft px-4 py-2 text-sm">
              取消
            </button>
            <button
              type="submit"
              disabled={saving || uploadingPhotos}
              className="btn-cta-gradient px-6 py-2 text-sm rounded-full font-bold"
            >
              {saving ? '儲存中...' : uploadingPhotos ? '照片處理中...' : '儲存踩點'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
