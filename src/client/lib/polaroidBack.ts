import type {
  PolaroidAmbientAudio,
  PolaroidBackExtension,
  PolaroidMarkerColor,
  PolaroidMarkerStroke,
} from '../../shared/types';
import type { PolaroidPresetId } from './polaroidStyles';
import type { Theme } from './theme';

export interface NormalizedPoint {
  x: number; // clamped 0..1
  y: number; // clamped 0..1
}

export interface MarkerWidthPreset {
  id: 'fine' | 'medium' | 'bold';
  label: string;
  widthRatio: number;
  dotPx: number;
}

export interface PolaroidBackSurfaceTheme {
  backgroundColor: string;
  borderColor: string;
  isDark: boolean;
  textColor: string;
  mutedTextColor: string;
  defaultMarkerColor: PolaroidMarkerColor;
  grainColor: string;
  gradientOverlay: string;
}

export const MARKER_COLORS: readonly PolaroidMarkerColor[] = [
  '#262320',
  '#f8fafc',
  '#c93b2b',
  '#264b82',
  '#e5a93c',
  '#2f855a',
];
export const MARKER_WIDTH_PRESETS: readonly MarkerWidthPreset[] = [
  { id: 'fine', label: '細筆頭', widthRatio: 0.008, dotPx: 6 },
  { id: 'medium', label: '中筆頭', widthRatio: 0.014, dotPx: 10 },
  { id: 'bold', label: '粗筆頭', widthRatio: 0.024, dotPx: 14 },
];
export const DEFAULT_MARKER_WIDTH_RATIO = 0.014;
export const MAX_POLAROID_STROKES = 120;
export const MIN_POINT_DISTANCE = 0.003;
export const FLIP_SWIPE_THRESHOLD_PX = 50;
export const FLIP_FLICK_VELOCITY_PX_PER_MS = 0.45;

// Dominant front cardstock color (`--paper` / `background-color` from index.css) for each Polaroid preset
const POLAROID_BACK_COLORS: Record<PolaroidPresetId, { light: string; dark: string }> = {
  classic: { light: '#ffffff', dark: '#182238' },
  'xmas-plaid': { light: '#ffffff', dark: '#3d2226' },
  'xmas-snow': { light: '#f4f8fc', dark: '#1d3630' },
  'xmas-hat': { light: '#b64c40', dark: '#8f3830' },
  'xmas-sleigh': { light: '#27354b', dark: '#f3ede0' },
  'hp-owl-post': { light: '#f5ebd7', dark: '#282019' },
  'hp-marauder': { light: '#1d273b', dark: '#152523' },
  'hp-express': { light: '#f3e8db', dark: '#2a191c' },
  'poke-ribbon': { light: '#f8f1ee', dark: '#241d2e' },
  'poke-instax': { light: '#faf7f2', dark: '#1c2231' },
  'poke-moon': { light: '#21293c', dark: '#161c2c' },
};

export function isDarkHexColor(hex: string): boolean {
  const cleaned = hex.replace('#', '').trim();
  if (cleaned.length !== 6) return false;
  const r = parseInt(cleaned.slice(0, 2), 16) / 255;
  const g = parseInt(cleaned.slice(2, 4), 16) / 255;
  const b = parseInt(cleaned.slice(4, 6), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return luminance < 0.42;
}

export function resolvePolaroidBackSurface(
  styleId: PolaroidPresetId,
  theme: Theme
): PolaroidBackSurfaceTheme {
  const palette = POLAROID_BACK_COLORS[styleId] ?? POLAROID_BACK_COLORS.classic;
  const backgroundColor = theme === 'dark' ? palette.dark : palette.light;
  const isDark = isDarkHexColor(backgroundColor);

  return {
    backgroundColor,
    borderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(47, 42, 36, 0.14)',
    isDark,
    textColor: isDark ? '#f4f6fa' : '#2f2a24',
    mutedTextColor: isDark ? 'rgba(244, 246, 250, 0.48)' : 'rgba(47, 42, 36, 0.42)',
    defaultMarkerColor: isDark ? '#f8fafc' : '#262320',
    grainColor: isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(80, 68, 52, 0.045)',
    gradientOverlay: isDark
      ? 'linear-gradient(135deg, rgba(255,255,255,0.06) 0%, rgba(0,0,0,0.18) 100%)'
      : 'linear-gradient(135deg, rgba(255,255,255,0.45) 0%, rgba(47,42,36,0.04) 100%)',
  };
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function fmtCoord(value: number): string {
  return clamp01(value).toFixed(4);
}

export function encodeNormalizedStrokePath(points: NormalizedPoint[]): string {
  if (!Array.isArray(points) || points.length === 0) return '';

  const clamped = points.map((pt) => ({
    x: clamp01(pt.x),
    y: clamp01(pt.y),
  }));

  const kept: NormalizedPoint[] = [clamped[0]];
  for (let i = 1; i < clamped.length; i++) {
    const pt = clamped[i];
    const last = kept[kept.length - 1];
    const dist = Math.hypot(pt.x - last.x, pt.y - last.y);
    const isLast = i === clamped.length - 1;
    if (dist >= MIN_POINT_DISTANCE || (isLast && dist > 0)) {
      kept.push(pt);
    }
  }

  return kept
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${fmtCoord(pt.x)},${fmtCoord(pt.y)}`)
    .join(' ');
}

export function decodeNormalizedStrokePath(path: string): NormalizedPoint[] {
  if (!path || typeof path !== 'string') return [];
  const tokens = path.trim().split(/\s+/);
  const points: NormalizedPoint[] = [];

  for (const token of tokens) {
    const cleaned = token.replace(/^[ML]/i, '');
    const parts = cleaned.split(',');
    if (parts.length !== 2) continue;
    const x = Number(parts[0]);
    const y = Number(parts[1]);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      points.push({ x: clamp01(x), y: clamp01(y) });
    }
  }

  return points;
}

export function appendStrokeWithCap(
  strokes: PolaroidMarkerStroke[],
  next: PolaroidMarkerStroke
): PolaroidMarkerStroke[] {
  const combined = [...strokes, next];
  if (combined.length <= MAX_POLAROID_STROKES) {
    return combined;
  }
  return combined.slice(combined.length - MAX_POLAROID_STROKES);
}

export function renderMarkerStrokes(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  strokes: PolaroidMarkerStroke[]
): void {
  ctx.clearRect(0, 0, width, height);
  if (!strokes || strokes.length === 0 || width <= 0 || height <= 0) {
    return;
  }

  for (const stroke of strokes) {
    const pts = decodeNormalizedStrokePath(stroke.path);
    if (pts.length === 0) continue;

    ctx.save();
    ctx.strokeStyle = stroke.color || MARKER_COLORS[0];
    ctx.lineWidth = Math.max(2.5, width * (stroke.widthRatio || DEFAULT_MARKER_WIDTH_RATIO));
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = 0.92;
    ctx.beginPath();

    const firstX = pts[0].x * width;
    const firstY = pts[0].y * height;
    ctx.moveTo(firstX, firstY);

    if (pts.length === 1) {
      ctx.lineTo(firstX + 0.5, firstY + 0.5);
    } else if (pts.length === 2) {
      ctx.lineTo(pts[1].x * width, pts[1].y * height);
    } else {
      for (let i = 1; i < pts.length - 1; i++) {
        const currX = pts[i].x * width;
        const currY = pts[i].y * height;
        const nextX = pts[i + 1].x * width;
        const nextY = pts[i + 1].y * height;
        const midX = (currX + nextX) / 2;
        const midY = (currY + nextY) / 2;
        ctx.quadraticCurveTo(currX, currY, midX, midY);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x * width, last.y * height);
    }

    ctx.stroke();
    ctx.restore();
  }
}

function isValidStroke(item: unknown): item is PolaroidMarkerStroke {
  if (!item || typeof item !== 'object') return false;
  const obj = item as Record<string, unknown>;
  return (
    typeof obj.color === 'string' &&
    typeof obj.path === 'string' &&
    obj.path.trim().length > 0 &&
    typeof obj.widthRatio === 'number' &&
    Number.isFinite(obj.widthRatio)
  );
}

function isValidAmbientAudio(item: unknown): item is PolaroidAmbientAudio {
  if (!item || typeof item !== 'object') return false;
  const obj = item as Record<string, unknown>;
  return (
    typeof obj.dataUrl === 'string' &&
    obj.dataUrl.length > 0 &&
    typeof obj.mimeType === 'string' &&
    typeof obj.durationSec === 'number' &&
    Number.isFinite(obj.durationSec) &&
    obj.durationSec > 0 &&
    typeof obj.recordedAt === 'string'
  );
}

export function getPolaroidBack(extensions?: Record<string, unknown> | null): PolaroidBackExtension {
  const raw = extensions && typeof extensions === 'object' ? extensions.polaroidBack : null;
  if (!raw || typeof raw !== 'object') {
    return { strokes: [], ambientAudio: null, updatedAt: '' };
  }
  const obj = raw as Record<string, unknown>;
  const strokes = Array.isArray(obj.strokes) ? obj.strokes.filter(isValidStroke) : [];
  const ambientAudio = isValidAmbientAudio(obj.ambientAudio) ? obj.ambientAudio : null;
  const updatedAt = typeof obj.updatedAt === 'string' ? obj.updatedAt : '';
  return { strokes, ambientAudio, updatedAt };
}

export function hasPolaroidBackContent(extensions?: Record<string, unknown> | null): boolean {
  const back = getPolaroidBack(extensions);
  return back.strokes.length > 0 || back.ambientAudio !== null;
}

export function mergePolaroidBackIntoExtensions(
  existingExtensions: Record<string, unknown> | undefined,
  patch: Partial<Pick<PolaroidBackExtension, 'strokes' | 'ambientAudio'>>
): Record<string, unknown> {
  const base = existingExtensions && typeof existingExtensions === 'object' ? existingExtensions : {};
  const currentBack = getPolaroidBack(base);
  const nextBack: PolaroidBackExtension = {
    strokes: patch.strokes !== undefined ? patch.strokes.slice(-MAX_POLAROID_STROKES) : currentBack.strokes,
    ambientAudio: patch.ambientAudio !== undefined ? patch.ambientAudio : currentBack.ambientAudio,
    updatedAt: new Date().toISOString(),
  };
  return {
    ...base,
    polaroidBack: nextBack,
  };
}

export function computeFlipDragAngle(
  baseAngleDeg: number,
  deltaXPx: number,
  cardWidthPx: number = 280
): number {
  const safeWidth = Math.max(120, Number.isFinite(cardWidthPx) ? cardWidthPx : 280);
  return baseAngleDeg + (deltaXPx / safeWidth) * 180;
}

export function resolveFlipReleaseAngle(
  baseAngleDeg: number,
  deltaXPx: number,
  elapsedMs: number
): number {
  const absDx = Math.abs(deltaXPx);
  const velocity = absDx / Math.max(1, elapsedMs);
  const shouldFlip =
    absDx >= FLIP_SWIPE_THRESHOLD_PX ||
    (absDx >= 18 && velocity >= FLIP_FLICK_VELOCITY_PX_PER_MS);
  if (!shouldFlip) {
    return baseAngleDeg;
  }
  return baseAngleDeg + (deltaXPx > 0 ? 180 : -180);
}

export function isBackFaceUp(angleDeg: number): boolean {
  const halfTurns = Math.round(angleDeg / 180);
  return ((halfTurns % 2) + 2) % 2 === 1;
}

export function computeSheenOpacity(angleDeg: number): number {
  const rad = (angleDeg * Math.PI) / 180;
  const opacity = Math.abs(Math.sin(rad)) * 0.85;
  return Number(opacity.toFixed(3));
}
