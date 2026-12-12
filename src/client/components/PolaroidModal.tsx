import React, { useEffect, useState } from 'react';
import {
  X,
  Trash2,
  MapPin,
  Calendar,
  Star,
  Users,
  Tent,
  Pencil,
  Check,
  ChevronLeft,
  ChevronRight,
  Camera,
} from 'lucide-react';
import { api, isSafePhotoUrl } from '../lib/api';
import { compressImage } from '../lib/image';
import { findMatchingTripDay } from '../lib/tripDateMatch';
import type { Companion, CreateFootprintInput, Footprint, PhotoItem, Trip } from '../../shared/types';

export interface PolaroidModalProps {
  footprint: Footprint;
  companions?: Companion[];
  trips?: Trip[];
  onClose: () => void;
  onDelete: (id: string) => void;
  onUpdate?: (id: string, patch: Partial<CreateFootprintInput>) => Promise<Footprint | void> | void;
}

export function PolaroidModal({
  footprint,
  companions = [],
  trips = [],
  onClose,
  onDelete,
  onUpdate,
}: PolaroidModalProps): React.ReactElement {
  const [photoIndex, setPhotoIndex] = useState(0);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);

  const [editTitle, setEditTitle] = useState(footprint.title);
  const [editVisitedAt, setEditVisitedAt] = useState(footprint.visitedAt.slice(0, 10));
  const [editCityName, setEditCityName] = useState(footprint.cityName);
  const [editCountryName, setEditCountryName] = useState(footprint.countryName);
  const [editNote, setEditNote] = useState(footprint.note);
  const [editRating, setEditRating] = useState<number | null>(footprint.rating);
  const [editPhotos, setEditPhotos] = useState<PhotoItem[]>(footprint.photos);
  const [editCompanionIds, setEditCompanionIds] = useState<string[]>(
    footprint.companions.map((c) => c.id)
  );
  const [editTripId, setEditTripId] = useState<string>(footprint.tripId ?? '');
  const [editTripDayId, setEditTripDayId] = useState<string>(footprint.tripDayId ?? '');

  function resetDraftFromFootprint() {
    setEditTitle(footprint.title);
    setEditVisitedAt(footprint.visitedAt.slice(0, 10));
    setEditCityName(footprint.cityName);
    setEditCountryName(footprint.countryName);
    setEditNote(footprint.note);
    setEditRating(footprint.rating);
    setEditPhotos(footprint.photos);
    setEditCompanionIds(footprint.companions.map((c) => c.id));
    setEditTripId(footprint.tripId ?? '');
    setEditTripDayId(footprint.tripDayId ?? '');
  }

  useEffect(() => {
    setPhotoIndex(0);
    setConfirmingDelete(false);
    setEditing(false);
    resetDraftFromFootprint();
  }, [footprint]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (editing) return;
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft' && footprint.photos.length > 1) {
        setPhotoIndex((i) => (i - 1 + footprint.photos.length) % footprint.photos.length);
      } else if (e.key === 'ArrowRight' && footprint.photos.length > 1) {
        setPhotoIndex((i) => (i + 1) % footprint.photos.length);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editing, footprint.photos.length, onClose]);

  const activePhotos = editing ? editPhotos : footprint.photos;
  const currentPhoto = activePhotos[photoIndex] ?? activePhotos[0] ?? null;

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    for (const file of files) {
      if (file.type === 'image/svg+xml') continue;
      try {
        const compressed = await compressImage(file);
        if (!compressed || !isSafePhotoUrl(compressed)) continue;
        try {
          const uploaded = await api.uploadPhoto(compressed, file.name);
          setEditPhotos((prev) => [...prev, uploaded]);
        } catch {
          if (isSafePhotoUrl(compressed)) {
            setEditPhotos((prev) => [
              ...prev,
              { id: `local-${Date.now()}`, url: compressed, caption: file.name },
            ]);
          }
        }
      } catch {
        // Ignore corrupted image
      }
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!onUpdate) return;
    const trimmedTitle = editTitle.trim() || footprint.title;
    setSaving(true);
    try {
      const selectedTrip = trips.find((t) => t.id === editTripId) ?? null;
      const resolvedTripDayId = selectedTrip
        ? editTripDayId && selectedTrip.days.some((d) => d.id === editTripDayId)
          ? editTripDayId
          : selectedTrip.days[0]?.id ?? null
        : null;
      const patch: Partial<CreateFootprintInput> = {
        title: trimmedTitle,
        visitedAt: editVisitedAt || footprint.visitedAt,
        cityName: editCityName.trim(),
        countryName: editCountryName.trim(),
        note: editNote,
        rating: editRating,
        photos: editPhotos,
        companionIds: editCompanionIds,
      };
      if (trips.length > 0 || footprint.tripId) {
        patch.tripId = editTripId || null;
        patch.tripDayId = resolvedTripDayId;
      }
      await onUpdate(footprint.id, patch);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }

  const linkedTrip = trips.find((t) => t.id === footprint.tripId) ?? null;
  const linkedTripDay =
    linkedTrip?.days.find((d) => d.id === footprint.tripDayId) ?? null;
  const editingTripObj = trips.find((t) => t.id === editTripId) ?? null;

  const allAvailableCompanions = React.useMemo(() => {
    const map = new Map<string, Companion>();
    for (const c of companions) map.set(c.id, c);
    for (const c of footprint.companions) {
      if (!map.has(c.id)) map.set(c.id, c);
    }
    return Array.from(map.values());
  }, [companions, footprint.companions]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay backdrop-blur-sm p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className={`relative w-full max-w-md polaroid rounded-sm p-4 pb-7 border border-line transition my-6 ${
          editing ? 'rotate-0' : 'transform rotate-[-0.5deg]'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Controls */}
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-1.5 text-xs font-medium text-paper-ink/70 min-w-0">
            <MapPin className="w-3.5 h-3.5 text-accent shrink-0" />
            <span className="truncate">
              {[footprint.cityName, footprint.countryName || footprint.countryCode]
                .filter(Boolean)
                .join(' · ') ||
                `${footprint.coordinates.lat.toFixed(3)}, ${footprint.coordinates.lng.toFixed(3)}`}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {onUpdate && !editing && !confirmingDelete && (
              <button
                type="button"
                aria-label="編輯足跡"
                onClick={() => {
                  resetDraftFromFootprint();
                  setEditing(true);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold text-accent bg-accent/12 hover:bg-accent/20 transition cursor-pointer"
              >
                <Pencil className="w-3 h-3" />
                <span>編輯</span>
              </button>
            )}

            {!editing && !confirmingDelete && (
              <button
                type="button"
                aria-label="刪除足跡"
                onClick={() => setConfirmingDelete(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold text-danger bg-danger/10 hover:bg-danger/20 transition cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>刪除</span>
              </button>
            )}

            {confirmingDelete && (
              <div className="inline-flex items-center gap-1 bg-danger/10 border border-danger/30 rounded-full px-1.5 py-0.5">
                <button
                  type="button"
                  aria-label="確認刪除"
                  onClick={() => {
                    setConfirmingDelete(false);
                    onDelete(footprint.id);
                  }}
                  className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-danger text-white hover:opacity-90 transition cursor-pointer"
                >
                  確認刪除
                </button>
                <button
                  type="button"
                  aria-label="取消刪除"
                  onClick={() => setConfirmingDelete(false)}
                  className="px-2 py-0.5 rounded-full text-[11px] font-semibold text-paper-ink/75 hover:text-paper-ink cursor-pointer"
                >
                  取消
                </button>
              </div>
            )}

            <button
              type="button"
              aria-label="關閉卡片"
              onClick={onClose}
              className="p-1.5 rounded-full text-paper-ink/60 hover:text-paper-ink hover:bg-paper-ink/10 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Polaroid Photo Area */}
        <div className="relative aspect-[4/3] w-full bg-surface-2 rounded-xs overflow-hidden shadow-inner mb-4 flex items-center justify-center">
          {currentPhoto ? (
            <img
              src={currentPhoto.url}
              alt={footprint.title}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="flex flex-col items-center justify-center text-ink-soft p-6 text-center">
              <Tent className="w-10 h-10 text-accent mb-2 opacity-85" />
              <span className="font-display text-sm font-medium text-ink">{footprint.title}</span>
              <span className="text-xs text-ink-faint mt-1">已解鎖地標回憶</span>
            </div>
          )}

          {/* Weather Stamp Overlay */}
          {footprint.weather && (
            <div className="absolute top-3 right-3 bg-paper/90 backdrop-blur-md text-paper-ink px-2.5 py-1 rounded-full text-xs font-medium flex items-center gap-1.5 shadow-sm">
              <span>{footprint.weather.icon}</span>
              <span>{footprint.weather.tempC}°C</span>
              <span className="opacity-75">{footprint.weather.conditionText}</span>
            </div>
          )}

          {/* Prev / Next Arrows for Multi-Photo Polaroid */}
          {activePhotos.length > 1 && (
            <>
              <button
                type="button"
                aria-label="上一張照片"
                onClick={() =>
                  setPhotoIndex((i) => (i - 1 + activePhotos.length) % activePhotos.length)
                }
                className="absolute left-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-paper/80 hover:bg-paper text-paper-ink shadow-xs transition cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="下一張照片"
                onClick={() => setPhotoIndex((i) => (i + 1) % activePhotos.length)}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-paper/80 hover:bg-paper text-paper-ink shadow-xs transition cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <div className="absolute bottom-2.5 inset-x-0 flex justify-center gap-1.5">
                {activePhotos.map((p, idx) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPhotoIndex(idx)}
                    className={`w-2 h-2 rounded-full transition cursor-pointer ${
                      idx === photoIndex ? 'bg-accent scale-125' : 'bg-paper/70'
                    }`}
                  />
                ))}
              </div>
            </>
          )}
        </div>

        {/* Edit Mode vs View Mode */}
        {editing ? (
          <form onSubmit={handleSaveEdit} className="px-1 space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-paper-ink/70 mb-1">
                  地標名稱
                </label>
                <input
                  type="text"
                  aria-label="編輯地標名稱"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="field w-full px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-paper-ink/70 mb-1">
                  造訪日期
                </label>
                <input
                  type="date"
                  aria-label="編輯造訪日期"
                  value={editVisitedAt}
                  onChange={(e) => {
                    const nextDate = e.target.value;
                    setEditVisitedAt(nextDate);
                    if (editTripId) {
                      const target = trips.find((t) => t.id === editTripId);
                      const matched = findMatchingTripDay(target, nextDate);
                      if (matched) setEditTripDayId(matched.id);
                    }
                  }}
                  className="field w-full px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-paper-ink/70 mb-1">
                  城市／地區
                </label>
                <input
                  type="text"
                  aria-label="編輯城市名稱"
                  value={editCityName}
                  onChange={(e) => setEditCityName(e.target.value)}
                  placeholder="例如：京都"
                  className="field w-full px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-paper-ink/70 mb-1">
                  國家名稱
                </label>
                <input
                  type="text"
                  aria-label="編輯國家名稱"
                  value={editCountryName}
                  onChange={(e) => setEditCountryName(e.target.value)}
                  placeholder="例如：日本"
                  className="field w-full px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-semibold text-paper-ink/70">隨筆短評</label>
                <div className="flex items-center gap-0.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setEditRating(star)}
                      className="cursor-pointer p-0.5"
                    >
                      <Star
                        className={`w-3.5 h-3.5 ${
                          (editRating ?? 0) >= star
                            ? 'fill-sun text-sun'
                            : 'text-paper-ink/25'
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                rows={3}
                aria-label="編輯隨筆短評"
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                className="field w-full px-2.5 py-1.5 text-xs"
                placeholder="記錄旅途中的感動瞬間..."
              />
            </div>

            {/* Edit Photos */}
            <div>
              <label className="block text-[11px] font-semibold text-paper-ink/70 mb-1">
                照片管理
              </label>
              <div className="flex items-center gap-2 flex-wrap">
                {editPhotos.map((p, idx) => (
                  <div
                    key={p.id}
                    className="relative w-12 h-12 rounded-lg overflow-hidden border border-line group"
                  >
                    <img src={p.url} alt="" className="w-full h-full object-cover" />
                    <button
                      type="button"
                      aria-label="移除照片"
                      onClick={() => {
                        setEditPhotos((prev) => prev.filter((item) => item.id !== p.id));
                        if (photoIndex >= idx && photoIndex > 0) {
                          setPhotoIndex((v) => v - 1);
                        }
                      }}
                      className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/70 text-white flex items-center justify-center text-[10px] cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                ))}
                <label className="w-12 h-12 rounded-lg border border-dashed border-line hover:border-accent flex flex-col items-center justify-center text-paper-ink/60 hover:text-accent cursor-pointer transition bg-surface-2/50">
                  <Camera className="w-4 h-4" />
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

            {trips.length > 0 && (() => {
              const autoMatchedDay = editingTripObj
                ? findMatchingTripDay(editingTripObj, editVisitedAt)
                : null;
              const isAutoMatched = Boolean(autoMatchedDay && autoMatchedDay.id === editTripDayId);
              return (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-paper-ink/70 mb-1">
                      歸屬旅程
                    </label>
                    <select
                      aria-label="選擇歸屬旅程"
                      value={editTripId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setEditTripId(nextId);
                        const target = trips.find((t) => t.id === nextId);
                        const matched = findMatchingTripDay(target, editVisitedAt);
                        setEditTripDayId(matched?.id ?? target?.days[0]?.id ?? '');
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

                  {editingTripObj && editingTripObj.days.length > 0 && (
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="text-[11px] font-semibold text-paper-ink/70">
                          旅程天數
                        </label>
                        {isAutoMatched && (
                          <span className="text-[10px] font-semibold text-moss">✓ 依日期對應</span>
                        )}
                      </div>
                      <select
                        aria-label="選擇旅程天數"
                        value={editTripDayId}
                        onChange={(e) => setEditTripDayId(e.target.value)}
                        className="field w-full px-2.5 py-1.5 text-xs"
                      >
                        {editingTripObj.days.map((d) => (
                          <option key={d.id} value={d.id}>
                            Day {d.dayNumber}
                            {d.date ? ` (${d.date})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              );
            })()}

            {allAvailableCompanions.length > 0 && (
              <div>
                <label className="block text-[11px] font-semibold text-paper-ink/70 mb-1">
                  同行旅伴
                </label>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {allAvailableCompanions.map((c) => {
                    const active = editCompanionIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        data-active={active}
                        onClick={() =>
                          setEditCompanionIds((prev) =>
                            prev.includes(c.id)
                              ? prev.filter((id) => id !== c.id)
                              : [...prev, c.id]
                          )
                        }
                        className="chip px-2.5 py-0.5 text-[11px]"
                      >
                        {c.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-paper-ink/15">
              <button
                type="button"
                onClick={() => {
                  resetDraftFromFootprint();
                  setPhotoIndex((prev) =>
                    footprint.photos.length > 0
                      ? Math.min(prev, footprint.photos.length - 1)
                      : 0
                  );
                  setEditing(false);
                }}
                className="btn-soft px-3 py-1.5 text-xs"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving}
                className="btn-primary px-3.5 py-1.5 text-xs"
              >
                <Check className="w-3.5 h-3.5" />
                <span>儲存變更</span>
              </button>
            </div>
          </form>
        ) : (
          <div className="px-2 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-display text-xl font-bold text-paper-ink tracking-tight">
                {footprint.title}
              </h3>
              {footprint.rating !== null && (
                <div className="flex items-center gap-0.5 text-sun shrink-0">
                  {Array.from({ length: footprint.rating }).map((_, idx) => (
                    <Star key={idx} className="w-4 h-4 fill-sun text-sun" />
                  ))}
                </div>
              )}
            </div>

            {footprint.note && (
              <p className="text-paper-ink/85 text-sm leading-relaxed whitespace-pre-wrap bg-paper-ink/5 p-3 rounded-lg border-l-2 border-accent">
                {footprint.note}
              </p>
            )}

            {/* Trip Link Badge / Quick Add to Trip */}
            {(linkedTrip || (trips.length > 0 && onUpdate)) && (
              <div className="flex items-center justify-between gap-2 flex-wrap">
                {linkedTrip ? (
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-moss/12 border border-moss/25 text-xs font-semibold text-moss">
                    <Tent className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate max-w-[200px]">
                      {linkedTrip.title}
                      {linkedTripDay ? ` · Day ${linkedTripDay.dayNumber}` : ''}
                    </span>
                  </div>
                ) : (
                  <span className="text-[11px] text-paper-ink/55">尚未歸屬旅程</span>
                )}

                {onUpdate && trips.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      resetDraftFromFootprint();
                      setEditing(true);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-accent/12 hover:bg-accent/20 text-accent transition cursor-pointer"
                  >
                    <Tent className="w-3 h-3" />
                    <span>{linkedTrip ? '變更旅程' : '＋加入旅程'}</span>
                  </button>
                )}
              </div>
            )}

            {/* Date & Companions Footer */}
            <div className="pt-2 border-t border-paper-ink/15 flex items-center justify-between flex-wrap gap-2 text-xs text-paper-ink/70">
              <div className="flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-paper-ink/50" />
                <span>{footprint.visitedAt.slice(0, 10)}</span>
              </div>

              {footprint.companions.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <Users className="w-3.5 h-3.5 text-paper-ink/50" />
                  {footprint.companions.map((c) => (
                    <span
                      key={c.id}
                      className="px-2 py-0.5 rounded-full bg-accent/15 text-paper-ink font-medium"
                    >
                      {c.name}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
