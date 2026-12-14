import type {
  PolaroidAmbientAudio,
  PolaroidBackExtension,
  PolaroidMarkerColor,
  PolaroidMarkerStroke,
} from '../../shared/types';

export interface NormalizedPoint {
  x: number; // clamped 0..1
  y: number; // clamped 0..1
}

export const MARKER_COLORS: readonly PolaroidMarkerColor[] = ['#262320', '#c93b2b', '#264b82'];
export const DEFAULT_MARKER_WIDTH_RATIO = 0.014;
export const MAX_POLAROID_STROKES = 120;
export const MIN_POINT_DISTANCE = 0.003;
export const FLIP_SWIPE_THRESHOLD_PX = 50;
export const FLIP_FLICK_VELOCITY_PX_PER_MS = 0.45;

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
