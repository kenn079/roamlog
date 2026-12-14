import React, { useEffect, useRef, useState } from 'react';
import { X, Star, Trash2, MapPin, CheckCircle2, Pencil, Check } from 'lucide-react';
import type { CreateWishInput, Wish, WishCategory } from '../../shared/types';
import { WISH_CATEGORY_LABELS } from '../../shared/types';

export interface WishCardModalProps {
  wish: Wish;
  onClose: () => void;
  onDelete: (id: string) => void;
  onFulfill: (wish: Wish) => void;
  onUpdate?: (id: string, patch: Partial<CreateWishInput>) => Promise<Wish | void> | void;
}

const CATEGORIES = Object.keys(WISH_CATEGORY_LABELS) as WishCategory[];

export function WishCardModal({
  wish,
  onClose,
  onDelete,
  onFulfill,
  onUpdate,
}: WishCardModalProps): React.ReactElement {
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editTitle, setEditTitle] = useState(wish.title);
  const [editCategory, setEditCategory] = useState<WishCategory>(wish.category);
  const [editCityName, setEditCityName] = useState(wish.cityName);
  const [editCountryName, setEditCountryName] = useState(wish.countryName);
  const [editNote, setEditNote] = useState(wish.note);
  const backdropPointerDownRef = useRef(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    setEditing(false);
    setConfirmingDelete(false);
    setEditTitle(wish.title);
    setEditCategory(wish.category);
    setEditCityName(wish.cityName);
    setEditCountryName(wish.countryName);
    setEditNote(wish.note);
  }, [wish]);

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!onUpdate) return;
    setSaving(true);
    try {
      await onUpdate(wish.id, {
        title: editTitle.trim() || wish.title,
        category: editCategory,
        cityName: editCityName.trim(),
        countryName: editCountryName.trim(),
        note: editNote,
      });
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay backdrop-blur-sm p-4"
      onPointerDown={(e) => {
        backdropPointerDownRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        const startedOnBackdrop = backdropPointerDownRef.current;
        backdropPointerDownRef.current = false;
        if (startedOnBackdrop && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="w-full max-w-sm panel p-6 text-ink shadow-soft border-2 border-sun/40 bg-surface"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Badge */}
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-sun/15 text-sun text-xs font-bold">
            <Star className="w-3.5 h-3.5 fill-sun" />
            <span>想去心願 (To-Go)</span>
          </div>
          <div className="flex items-center gap-1">
            {onUpdate && !editing && (
              <button
                type="button"
                aria-label="編輯心願"
                onClick={() => setEditing(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold text-accent bg-accent/12 hover:bg-accent/20 transition cursor-pointer"
              >
                <Pencil className="w-3 h-3" />
                <span>編輯</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="btn-ghost p-1.5 text-ink-faint hover:text-ink"
              aria-label="關閉"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {editing ? (
          <form onSubmit={handleSaveEdit} className="space-y-3 text-xs">
            <div>
              <label className="block text-[11px] font-semibold text-ink-soft mb-1">
                心願地點名稱
              </label>
              <input
                type="text"
                aria-label="編輯心願名稱"
                required
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="field w-full px-3 py-1.5 text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-ink-soft mb-1">
                分類標籤
              </label>
              <div className="flex flex-wrap gap-1.5">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    data-active={editCategory === cat}
                    onClick={() => setEditCategory(cat)}
                    className="chip px-2.5 py-1 text-[11px]"
                  >
                    {WISH_CATEGORY_LABELS[cat]}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-ink-soft mb-1">
                  城市
                </label>
                <input
                  type="text"
                  value={editCityName}
                  onChange={(e) => setEditCityName(e.target.value)}
                  className="field w-full px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-ink-soft mb-1">
                  國家
                </label>
                <input
                  type="text"
                  value={editCountryName}
                  onChange={(e) => setEditCountryName(e.target.value)}
                  className="field w-full px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-ink-soft mb-1">
                心願備註
              </label>
              <textarea
                rows={3}
                aria-label="編輯心願備註"
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                className="field w-full px-3 py-1.5 text-xs"
                placeholder="記錄必吃美食、預約提醒或推薦季節..."
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-line">
              <button
                type="button"
                onClick={() => setEditing(false)}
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
                <span>儲存心願</span>
              </button>
            </div>
          </form>
        ) : (
          <>
            {/* Title & Category */}
            <div className="space-y-1.5 mb-4">
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-display text-xl font-bold text-ink leading-snug">
                  {wish.title}
                </h3>
                <span className="shrink-0 px-2.5 py-0.5 rounded-full bg-surface-2 border border-line text-xs font-medium text-ink-soft">
                  {WISH_CATEGORY_LABELS[wish.category] || wish.category}
                </span>
              </div>

              {(wish.cityName || wish.countryName) && (
                <div className="flex items-center gap-1 text-xs text-ink-soft">
                  <MapPin className="w-3.5 h-3.5 text-sun" />
                  <span>{[wish.cityName, wish.countryName].filter(Boolean).join(' · ')}</span>
                </div>
              )}
            </div>

            {/* Note */}
            {wish.note ? (
              <div className="p-3.5 bg-surface-2 border border-line rounded-xl text-xs text-ink leading-relaxed mb-4 whitespace-pre-wrap">
                {wish.note}
              </div>
            ) : (
              <div className="p-3 bg-surface-2/60 border border-line/60 rounded-xl text-xs text-ink-faint italic mb-4">
                尚無備註隨筆
              </div>
            )}

            {/* Coordinates */}
            <div className="text-[11px] font-mono text-ink-faint mb-5">
              座標：{wish.coordinates.lat.toFixed(4)}, {wish.coordinates.lng.toFixed(4)}
            </div>

            {/* Action Buttons */}
            <div className="flex items-center justify-between gap-2 pt-3 border-t border-line">
              {confirmingDelete ? (
                <div className="inline-flex items-center gap-1 bg-danger/10 border border-danger/30 rounded-full px-1.5 py-0.5">
                  <button
                    type="button"
                    aria-label="確認刪除心願"
                    onClick={() => {
                      setConfirmingDelete(false);
                      onDelete(wish.id);
                      onClose();
                    }}
                    className="px-2.5 py-1 rounded-full text-xs font-bold bg-danger text-white hover:opacity-90 transition cursor-pointer"
                  >
                    確認刪除
                  </button>
                  <button
                    type="button"
                    aria-label="取消刪除心願"
                    onClick={() => setConfirmingDelete(false)}
                    className="px-2 py-1 rounded-full text-xs font-semibold text-ink-soft hover:text-ink cursor-pointer"
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(true)}
                  className="btn-ghost p-2 text-danger hover:bg-danger/10"
                  title="刪除心願"
                  aria-label="刪除心願"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="btn-soft px-3.5 py-2 text-xs"
                >
                  稍後再說
                </button>
                <button
                  type="button"
                  onClick={() => onFulfill(wish)}
                  className="btn-cta-gradient px-4 py-2 text-xs rounded-full font-bold flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>實地踩點解鎖</span>
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
