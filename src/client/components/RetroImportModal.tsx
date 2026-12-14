import React, { useEffect, useState } from 'react';
import { X, Upload, MapPin, Check, AlertCircle, Search, Pencil } from 'lucide-react';
import { extractPhotoMetadata, type ParsedPhotoDraft } from '../lib/exif';
import { formatLocalDate } from '../lib/dateUtils';
import { api } from '../lib/api';
import { findMatchingTripDay } from '../lib/tripDateMatch';
import type { Companion, Coordinates, Trip, WeatherInfo } from '../../shared/types';

export interface RetroImportModalProps {
  companions: Companion[];
  trips: Trip[];
  onImported: () => void;
  onClose: () => void;
}

interface PlaceCandidate {
  title: string;
  displayName: string;
  coordinates: Coordinates;
  countryCode: string;
  countryName: string;
  cityName: string;
}

interface EnrichedDraft extends ParsedPhotoDraft {
  countryCode: string;
  countryName: string;
  cityName: string;
  weather: WeatherInfo | null;
  note: string;
  manualSearchQuery: string;
  editingLocation: boolean;
  searchingLocation: boolean;
  locationResults: PlaceCandidate[];
  locationSearchEmpty: boolean;
}

export function RetroImportModal({
  companions,
  trips,
  onImported,
  onClose,
}: RetroImportModalProps): React.ReactElement {
  const [drafts, setDrafts] = useState<EnrichedDraft[]>([]);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [selectedCompanionIds, setSelectedCompanionIds] = useState<string[]>([]);
  const [selectedTripId, setSelectedTripId] = useState<string>('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !importing) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, importing]);

  async function handleFilesSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (!files.length) return;
    setStatusError(null);
    setParsing(true);
    try {
      const results: EnrichedDraft[] = [];
      const skippedHeic: string[] = [];
      for (const file of files) {
        let meta: ParsedPhotoDraft;
        try {
          meta = await extractPhotoMetadata(file, file.name);
        } catch (err) {
          if (err instanceof Error && err.message === 'HEIC_UNSUPPORTED') {
            skippedHeic.push(file.name);
          }
          continue;
        }
        let countryCode = '';
        let countryName = '';
        let cityName = '';
        let weather: WeatherInfo | null = null;

        if (meta.coordinates) {
          try {
            const enriched = await api.enrich(
              meta.coordinates,
              meta.visitedAt || formatLocalDate()
            );
            weather = enriched.weather;
            if (enriched.geo) {
              countryCode = enriched.geo.countryCode;
              countryName = enriched.geo.countryName;
              cityName = enriched.geo.cityName;
            }
          } catch {
            // Keep defaults if offline
          }
        }

        results.push({
          ...meta,
          countryCode,
          countryName,
          cityName,
          weather,
          note: '',
          manualSearchQuery: '',
          editingLocation: false,
          searchingLocation: false,
          locationResults: [],
          locationSearchEmpty: false,
        });
      }
      if (skippedHeic.length > 0) {
        setStatusError(
          `部分 HEIC 照片無法在此瀏覽器直接解析（${skippedHeic.join('、')}），建議先轉成 JPG 後匯入。`
        );
      }
      setDrafts((prev) => [...prev, ...results]);
    } finally {
      setParsing(false);
    }
  }

  async function handleSearchDraftLocation(draftId: string, query: string) {
    if (!query.trim()) return;
    updateDraft(draftId, { searchingLocation: true, locationSearchEmpty: false });
    try {
      const found = await api.searchPlaces(query);
      updateDraft(draftId, {
        searchingLocation: false,
        locationResults: found,
        locationSearchEmpty: found.length === 0,
      });
    } catch {
      updateDraft(draftId, {
        searchingLocation: false,
        locationResults: [],
        locationSearchEmpty: true,
      });
    }
  }

  async function handleSelectDraftPlace(draft: EnrichedDraft, place: PlaceCandidate) {
    const hadCoordinates = Boolean(draft.coordinates);
    updateDraft(draft.id, {
      suggestedTitle: !hadCoordinates || !draft.suggestedTitle.trim() ? place.title : draft.suggestedTitle,
      coordinates: place.coordinates,
      countryCode: place.countryCode,
      countryName: place.countryName,
      cityName: place.cityName,
      editingLocation: false,
      locationResults: [],
      locationSearchEmpty: false,
      manualSearchQuery: '',
    });

    try {
      const enriched = await api.enrich(
        place.coordinates,
        draft.visitedAt || formatLocalDate()
      );
      setDrafts((prev) =>
        prev.map((d) =>
          d.id === draft.id
            ? {
                ...d,
                weather: enriched.weather ?? d.weather,
                countryCode: d.countryCode || enriched.geo?.countryCode || '',
                countryName: d.countryName || enriched.geo?.countryName || '',
                cityName: d.cityName || enriched.geo?.cityName || '',
              }
            : d
        )
      );
    } catch {
      // Keep selected place info even if weather enrich fails offline
    }
  }

  function updateDraft(id: string, patch: Partial<EnrichedDraft>) {
    setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  }

  function removeDraft(id: string) {
    setDrafts((prev) => prev.filter((d) => d.id !== id));
  }

  async function handleBatchImport() {
    const validDrafts = drafts.filter((d) => d.coordinates !== null);
    if (!validDrafts.length) return;
    setStatusError(null);
    setImporting(true);
    const succeededIds = new Set<string>();
    const failedTitles: string[] = [];
    try {
      const selectedTrip = trips.find((t) => t.id === selectedTripId) ?? null;
      for (const d of validDrafts) {
        try {
          const visitDate = d.visitedAt || formatLocalDate();
          const uploadedPhoto = d.dataUrl
            ? await api.uploadPhoto(d.dataUrl, d.suggestedTitle, d.visitedAt ?? undefined)
            : null;
          const matchedDay = selectedTrip
            ? findMatchingTripDay(selectedTrip, visitDate) ?? selectedTrip.days[0] ?? null
            : null;

          if (matchedDay) {
            await api.addLiveTripCheckIn(matchedDay.id, {
              title: d.suggestedTitle,
              coordinates: d.coordinates as Coordinates,
              countryCode: d.countryCode,
              countryName: d.countryName,
              cityName: d.cityName,
              visitedAt: visitDate,
              photos: uploadedPhoto ? [uploadedPhoto] : [],
              note: d.note,
              rating: 5,
              weather: d.weather,
              companionIds: selectedCompanionIds,
            });
          } else {
            await api.createFootprint({
              title: d.suggestedTitle,
              coordinates: d.coordinates as Coordinates,
              countryCode: d.countryCode,
              countryName: d.countryName,
              cityName: d.cityName,
              visitedAt: visitDate,
              photos: uploadedPhoto ? [uploadedPhoto] : [],
              note: d.note,
              rating: 5,
              weather: d.weather,
              companionIds: selectedCompanionIds,
              tripId: selectedTripId || null,
            });
          }
          succeededIds.add(d.id);
        } catch {
          failedTitles.push(d.suggestedTitle || '未命名照片');
        }
      }

      if (succeededIds.size > 0) {
        setDrafts((prev) => prev.filter((item) => !succeededIds.has(item.id)));
        onImported();
      }
      if (failedTitles.length > 0) {
        setStatusError(
          `有 ${failedTitles.length} 張照片匯入失敗（${failedTitles.slice(0, 3).join('、')}），已保留於清單中可重新嘗試。`
        );
      } else {
        onClose();
      }
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay backdrop-blur-sm p-4 overflow-y-auto">
      <div className="w-full max-w-3xl panel p-6 text-ink my-8">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="font-display text-lg font-bold">過去旅行回憶・智慧照片批次補登</h2>
            <p className="text-xs text-ink-soft mt-0.5">
              自動解析舊照片 EXIF 經緯度與拍攝日期，並反查歷史天氣；無 GPS 的老照片亦可直接輸入地名定位
            </p>
          </div>
          <button type="button" onClick={onClose} className="btn-ghost p-1.5">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* File Dropzone */}
        <label className="w-full border-2 border-dashed border-line hover:border-accent rounded-2xl p-6 flex flex-col items-center justify-center cursor-pointer transition bg-surface-2/50 mb-4">
          <Upload className="w-8 h-8 text-accent mb-2" />
          <span className="text-sm font-medium text-ink">
            點擊選取多張舊旅遊照片（支援自動解析 EXIF GPS 與日期）
          </span>
          <span className="text-xs text-ink-soft mt-1">
            {parsing ? '正在解析照片定位與歷史天氣...' : '支援 JPG / PNG / HEIC'}
          </span>
          <input
            type="file"
            accept="image/*"
            multiple
            onChange={handleFilesSelected}
            className="hidden"
          />
        </label>

        {statusError && (
          <div className="mb-3 px-3 py-2 rounded-xl bg-danger/10 border border-danger/25 text-danger text-xs flex items-center justify-between gap-2">
            <span>{statusError}</span>
            <button type="button" onClick={() => setStatusError(null)} className="shrink-0 cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Batch Settings */}
        {drafts.length > 0 && (
          <div className="space-y-4">
            <div className="bg-surface-2/80 border border-line rounded-2xl p-3 flex items-center justify-between flex-wrap gap-3 text-xs">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-ink-soft">批次套用旅伴：</span>
                {companions.map((c) => {
                  const active = selectedCompanionIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      data-active={active}
                      onClick={() =>
                        setSelectedCompanionIds((prev) =>
                          prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id]
                        )
                      }
                      className="chip px-2.5 py-0.5"
                    >
                      {c.name}
                    </button>
                  );
                })}
              </div>

              {trips.length > 0 && (
                <div className="flex items-center gap-2">
                  <span className="text-ink-soft">歸入旅程：</span>
                  <select
                    value={selectedTripId}
                    onChange={(e) => setSelectedTripId(e.target.value)}
                    className="field px-2.5 py-1 text-xs"
                  >
                    <option value="">獨立足跡</option>
                    {trips.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Draft Cards List */}
            <div className="max-h-72 overflow-y-auto space-y-2.5 pr-1">
              {drafts.map((d) => (
                <div
                  key={d.id}
                  className="relative bg-surface-2/65 border border-line rounded-2xl p-3 flex items-start gap-3"
                >
                  <button
                    type="button"
                    aria-label="移除這張照片"
                    title="移除這張照片"
                    onClick={() => removeDraft(d.id)}
                    className="absolute top-2 right-2 p-1 rounded-full text-ink-faint hover:text-danger hover:bg-danger/10 transition cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                  <div className="w-16 h-16 rounded-xl bg-surface overflow-hidden shrink-0 border border-line">
                    {d.dataUrl && (
                      <img
                        src={d.dataUrl}
                        alt={d.suggestedTitle}
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>

                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={d.suggestedTitle}
                        onChange={(e) => updateDraft(d.id, { suggestedTitle: e.target.value })}
                        className="field px-2.5 py-1 text-xs"
                      />
                      <input
                        type="date"
                        value={d.visitedAt || ''}
                        onChange={(e) => updateDraft(d.id, { visitedAt: e.target.value })}
                        className="field px-2.5 py-1 text-xs"
                      />
                    </div>

                    {d.coordinates && !d.editingLocation ? (
                      <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                        <div className="flex items-center gap-2 flex-wrap text-moss font-medium">
                          <Check className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            已定位：
                            {d.cityName ||
                              d.countryName ||
                              `${d.coordinates.lat.toFixed(4)}, ${d.coordinates.lng.toFixed(4)}`}
                          </span>
                          {d.weather && (
                            <span className="text-accent">
                              · {d.weather.icon} {d.weather.tempC}°C
                            </span>
                          )}
                          {selectedTripId && (() => {
                            const tripObj = trips.find((t) => t.id === selectedTripId);
                            const matched = findMatchingTripDay(tripObj, d.visitedAt);
                            if (!matched) return null;
                            return (
                              <span className="px-2 py-0.5 rounded-full bg-moss/15 text-moss text-[10px] font-semibold">
                                ✓ 自動對應 Day {matched.dayNumber}
                              </span>
                            );
                          })()}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft(d.id, {
                              editingLocation: true,
                              manualSearchQuery: '',
                              locationResults: [],
                              locationSearchEmpty: false,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold text-accent bg-accent/12 hover:bg-accent/20 transition cursor-pointer shrink-0"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>更改定位</span>
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2">
                          {d.coordinates ? (
                            <MapPin className="w-3.5 h-3.5 text-accent shrink-0" />
                          ) : (
                            <AlertCircle className="w-3.5 h-3.5 text-accent shrink-0" />
                          )}
                          {!d.coordinates && (
                            <span className="text-xs text-accent shrink-0">無 EXIF 定位：</span>
                          )}
                          <input
                            type="text"
                            aria-label="重新搜尋地點"
                            value={d.manualSearchQuery}
                            onChange={(e) =>
                              updateDraft(d.id, { manualSearchQuery: e.target.value })
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleSearchDraftLocation(d.id, d.manualSearchQuery);
                              }
                            }}
                            placeholder="輸入地名搜尋定位（如：日月潭、東京鐵塔）"
                            className="field flex-1 px-2.5 py-1 text-xs"
                          />
                          <button
                            type="button"
                            disabled={d.searchingLocation}
                            onClick={() => handleSearchDraftLocation(d.id, d.manualSearchQuery)}
                            className="btn-primary px-2.5 py-1 text-xs shrink-0"
                          >
                            <Search className="w-3 h-3" />
                            {d.searchingLocation ? '搜尋中' : '搜尋'}
                          </button>
                          {d.coordinates && (
                            <button
                              type="button"
                              onClick={() =>
                                updateDraft(d.id, {
                                  editingLocation: false,
                                  locationResults: [],
                                  locationSearchEmpty: false,
                                })
                              }
                              className="btn-soft px-2 py-1 text-xs shrink-0"
                            >
                              取消
                            </button>
                          )}
                        </div>

                        {d.locationResults.length > 0 && (
                          <div className="bg-surface border border-line rounded-xl overflow-hidden divide-y divide-line max-h-36 overflow-y-auto shadow-xs">
                            {d.locationResults.map((place, idx) => (
                              <button
                                key={`${place.coordinates.lat}-${place.coordinates.lng}-${idx}`}
                                type="button"
                                onClick={() => handleSelectDraftPlace(d, place)}
                                className="w-full text-left px-3 py-2 hover:bg-surface-2 transition flex flex-col cursor-pointer"
                              >
                                <span className="text-xs font-semibold text-accent">
                                  {place.title}
                                </span>
                                <span className="text-[11px] text-ink-soft truncate">
                                  {place.displayName}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}

                        {d.locationSearchEmpty && (
                          <p className="text-[11px] text-ink-soft">
                            找不到符合的地點，請嘗試更具體的地名或英文名稱。
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-line">
              <button type="button" onClick={onClose} className="btn-soft px-4 py-2 text-sm">
                取消
              </button>
              <button
                type="button"
                disabled={importing || drafts.every((d) => !d.coordinates)}
                onClick={handleBatchImport}
                className="btn-primary px-5 py-2 text-sm"
              >
                <MapPin className="w-4 h-4" />
                {importing
                  ? '匯入中...'
                  : `一鍵匯入已定位照片 (${drafts.filter((d) => d.coordinates).length})`}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
