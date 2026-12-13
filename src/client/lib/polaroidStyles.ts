import { useCallback, useEffect, useState } from 'react';
import type { PolaroidPreferences } from '../../shared/types';

export type PolaroidPresetId =
  | 'classic'
  | 'xmas-plaid'
  | 'xmas-snow'
  | 'xmas-hat'
  | 'xmas-sleigh'
  | 'hp-owl-post'
  | 'hp-marauder'
  | 'hp-express'
  | 'poke-ribbon'
  | 'poke-instax'
  | 'poke-moon';

export type PolaroidWallMode = PolaroidPresetId | 'custom';

export type PolaroidStyleCategoryId = 'christmas' | 'harry-potter' | 'pokemon';

export interface PolaroidStyleCategoryDefinition {
  id: PolaroidStyleCategoryId;
  name: string;
  swatchLight: string;
  swatchDark: string;
}

export const POLAROID_STYLE_CATEGORIES: readonly PolaroidStyleCategoryDefinition[] = [
  {
    id: 'christmas',
    name: '聖誕節',
    swatchLight: '#b64c40',
    swatchDark: '#8f3830',
  },
  {
    id: 'harry-potter',
    name: '哈利波特',
    swatchLight: '#efe1c6',
    swatchDark: '#8a2f2f',
  },
  {
    id: 'pokemon',
    name: '寶可夢',
    swatchLight: '#c45347',
    swatchDark: '#de7164',
  },
] as const;

export interface PolaroidStyleDefinition {
  id: PolaroidPresetId;
  name: string;
  category: 'default' | PolaroidStyleCategoryId;
  season?: 'christmas';
  swatchLight: string;
  swatchDark: string;
}

export const POLAROID_STYLES: readonly PolaroidStyleDefinition[] = [
  {
    id: 'classic',
    name: '預設',
    category: 'default',
    swatchLight: '#ffffff',
    swatchDark: '#182238',
  },
  {
    id: 'xmas-plaid',
    name: '暖爐格紋',
    category: 'christmas',
    season: 'christmas',
    swatchLight: '#f6ebe4',
    swatchDark: '#3d2226',
  },
  {
    id: 'xmas-snow',
    name: '雪夜營火',
    category: 'christmas',
    season: 'christmas',
    swatchLight: '#e8f0f8',
    swatchDark: '#1d3630',
  },
  {
    id: 'xmas-hat',
    name: '暖紅聖誕帽',
    category: 'christmas',
    season: 'christmas',
    swatchLight: '#b64c40',
    swatchDark: '#8f3830',
  },
  {
    id: 'xmas-sleigh',
    name: '星夜馴鹿雪橇',
    category: 'christmas',
    season: 'christmas',
    swatchLight: '#27354b',
    swatchDark: '#f3ede0',
  },
  {
    id: 'hp-owl-post',
    name: '霍格華茲信箋',
    category: 'harry-potter',
    swatchLight: '#f5ebd7',
    swatchDark: '#282019',
  },
  {
    id: 'hp-marauder',
    name: '活點星圖',
    category: 'harry-potter',
    swatchLight: '#1d273b',
    swatchDark: '#152523',
  },
  {
    id: 'hp-express',
    name: '9¾ 月台乘車券',
    category: 'harry-potter',
    swatchLight: '#7a2626',
    swatchDark: '#9e3838',
  },
  {
    id: 'poke-ribbon',
    name: '殿堂華麗緞帶',
    category: 'pokemon',
    swatchLight: '#f8f1ee',
    swatchDark: '#241d2e',
  },
  {
    id: 'poke-instax',
    name: 'Instax 精靈球底片',
    category: 'pokemon',
    swatchLight: '#faf7f2',
    swatchDark: '#1c2231',
  },
  {
    id: 'poke-moon',
    name: '星夜銀箔・月亮球',
    category: 'pokemon',
    swatchLight: '#21293c',
    swatchDark: '#161c2c',
  },
] as const;

export function getPolaroidStylesByCategory(
  categoryId: PolaroidStyleCategoryId
): PolaroidStyleDefinition[] {
  return POLAROID_STYLES.filter((s) => s.category === categoryId);
}

export function getPolaroidStyleCategory(
  id: PolaroidPresetId
): PolaroidStyleCategoryId | null {
  const meta = getPolaroidStyleMeta(id);
  return meta.category === 'default' ? null : meta.category;
}

export const POLAROID_WALL_MODE_KEY = 'roamlog-polaroid-wall-mode';
export const POLAROID_CUSTOM_MAP_KEY = 'roamlog-polaroid-custom-styles';
export const POLAROID_PREFS_UPDATED_AT_KEY = 'roamlog-polaroid-prefs-updated-at';
const POLAROID_STYLE_EVENT = 'roamlog-polaroid-style-change';
const POLAROID_USER_MUTATION_EVENT = 'roamlog-polaroid-user-mutation';

const VALID_PRESET_IDS = new Set<string>(POLAROID_STYLES.map((s) => s.id));

export function isPolaroidPresetId(value: unknown): value is PolaroidPresetId {
  return typeof value === 'string' && VALID_PRESET_IDS.has(value);
}

export function isPolaroidWallMode(value: unknown): value is PolaroidWallMode {
  return value === 'custom' || isPolaroidPresetId(value);
}

export function getPolaroidStyleMeta(id: PolaroidPresetId): PolaroidStyleDefinition {
  return POLAROID_STYLES.find((s) => s.id === id) ?? POLAROID_STYLES[0];
}

export function readStoredWallMode(): PolaroidWallMode {
  try {
    const raw = localStorage.getItem(POLAROID_WALL_MODE_KEY);
    if (isPolaroidWallMode(raw)) return raw;
  } catch {
    // ignore storage errors
  }
  return 'classic';
}

export function readStoredCustomStyles(): Record<string, PolaroidPresetId> {
  try {
    const raw = localStorage.getItem(POLAROID_CUSTOM_MAP_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const sanitized: Record<string, PolaroidPresetId> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (isPolaroidPresetId(v)) {
        sanitized[k] = v;
      }
    }
    return sanitized;
  } catch {
    return {};
  }
}

function notifyStyleChange(isUserMutation = false): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(POLAROID_STYLE_EVENT));
    if (isUserMutation) {
      window.dispatchEvent(new Event(POLAROID_USER_MUTATION_EVENT));
    }
  }
}

export function readStoredPrefsUpdatedAt(): string {
  try {
    return localStorage.getItem(POLAROID_PREFS_UPDATED_AT_KEY) || '';
  } catch {
    return '';
  }
}

export function writeStoredWallMode(mode: PolaroidWallMode): void {
  const now = new Date().toISOString();
  try {
    localStorage.setItem(POLAROID_WALL_MODE_KEY, mode);
    localStorage.setItem(POLAROID_PREFS_UPDATED_AT_KEY, now);
  } catch {
    // ignore storage errors
  }
  notifyStyleChange(true);
}

export function writeStoredCustomStyle(footprintId: string, styleId: PolaroidPresetId): void {
  const current = readStoredCustomStyles();
  const next = { ...current, [footprintId]: styleId };
  const now = new Date().toISOString();
  try {
    localStorage.setItem(POLAROID_CUSTOM_MAP_KEY, JSON.stringify(next));
    localStorage.setItem(POLAROID_PREFS_UPDATED_AT_KEY, now);
  } catch {
    // ignore storage errors
  }
  notifyStyleChange(true);
}

export function exportPolaroidPreferences(): PolaroidPreferences {
  return {
    wallMode: readStoredWallMode(),
    customStyles: readStoredCustomStyles(),
    updatedAt: readStoredPrefsUpdatedAt(),
  };
}

export function applyPolaroidPreferences(prefs: PolaroidPreferences | undefined | null): void {
  if (!prefs) return;
  const nextWallMode: PolaroidWallMode = isPolaroidWallMode(prefs.wallMode)
    ? prefs.wallMode
    : 'classic';
  const nextCustom: Record<string, PolaroidPresetId> = {};
  if (prefs.customStyles && typeof prefs.customStyles === 'object') {
    for (const [k, v] of Object.entries(prefs.customStyles)) {
      if (isPolaroidPresetId(v)) {
        nextCustom[k] = v;
      }
    }
  }
  try {
    localStorage.setItem(POLAROID_WALL_MODE_KEY, nextWallMode);
    localStorage.setItem(POLAROID_CUSTOM_MAP_KEY, JSON.stringify(nextCustom));
    if (prefs.updatedAt) {
      localStorage.setItem(POLAROID_PREFS_UPDATED_AT_KEY, prefs.updatedAt);
    }
  } catch {
    // ignore storage errors
  }
  // Notify UI without firing user-mutation event (prevents sync echo loops)
  notifyStyleChange(false);
}

export function onPolaroidUserStyleChange(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(POLAROID_USER_MUTATION_EVENT, listener);
  return () => window.removeEventListener(POLAROID_USER_MUTATION_EVENT, listener);
}

export function resolveFootprintPolaroidStyle(
  footprintId: string,
  wallMode: PolaroidWallMode,
  customStyles: Record<string, PolaroidPresetId>,
  fallbackExtensionStyle?: unknown
): PolaroidPresetId {
  if (wallMode !== 'custom') {
    return wallMode;
  }
  const fromMap = customStyles[footprintId];
  if (isPolaroidPresetId(fromMap)) {
    return fromMap;
  }
  if (isPolaroidPresetId(fallbackExtensionStyle)) {
    return fallbackExtensionStyle;
  }
  return 'classic';
}

export function usePolaroidStyles(): {
  wallMode: PolaroidWallMode;
  customStyles: Record<string, PolaroidPresetId>;
  setWallMode: (mode: PolaroidWallMode) => void;
  setCardStyle: (footprintId: string, styleId: PolaroidPresetId) => void;
  resolveStyleForFootprint: (footprintId: string, fallbackExtensionStyle?: unknown) => PolaroidPresetId;
} {
  const [wallMode, setWallModeState] = useState<PolaroidWallMode>(readStoredWallMode);
  const [customStyles, setCustomStylesState] = useState<Record<string, PolaroidPresetId>>(
    readStoredCustomStyles
  );

  useEffect(() => {
    const syncFromStorage = () => {
      setWallModeState(readStoredWallMode());
      setCustomStylesState(readStoredCustomStyles());
    };
    window.addEventListener(POLAROID_STYLE_EVENT, syncFromStorage);
    window.addEventListener('storage', syncFromStorage);
    return () => {
      window.removeEventListener(POLAROID_STYLE_EVENT, syncFromStorage);
      window.removeEventListener('storage', syncFromStorage);
    };
  }, []);

  const setWallMode = useCallback((mode: PolaroidWallMode) => {
    setWallModeState(mode);
    writeStoredWallMode(mode);
  }, []);

  const setCardStyle = useCallback((footprintId: string, styleId: PolaroidPresetId) => {
    setCustomStylesState((prev) => ({ ...prev, [footprintId]: styleId }));
    writeStoredCustomStyle(footprintId, styleId);
  }, []);

  const resolveStyleForFootprint = useCallback(
    (footprintId: string, fallbackExtensionStyle?: unknown): PolaroidPresetId =>
      resolveFootprintPolaroidStyle(footprintId, wallMode, customStyles, fallbackExtensionStyle),
    [wallMode, customStyles]
  );

  return {
    wallMode,
    customStyles,
    setWallMode,
    setCardStyle,
    resolveStyleForFootprint,
  };
}
