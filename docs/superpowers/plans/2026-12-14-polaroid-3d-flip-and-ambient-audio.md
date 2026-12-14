# Polaroid 3D Flip Back & 5-Second Ambient Audio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade `PolaroidModal` from a single-sided photo card into a tactile 3D-flippable Polaroid collectible with a plain matte marker-pen signature back and 5-second hold-to-record / double-tap-to-play ambient audio.

**Architecture:** Keep pure stroke normalization/rendering/3D-flip math (`polaroidBack.ts`) and `MediaRecorder`/playback lifecycle (`ambientAudio.ts`) decoupled from React UI so they can be deterministically unit-tested. Persist strokes (compact `0..1` normalized SVG-like path strings with zero nested arrays) and low-bitrate 5-second audio Data URLs inside `footprint.extensions.polaroidBack`, updating `api.ts`, `syncEngine.ts`, and `firebaseSync.ts` so both Express+SQLite and static IndexedDB + Firebase Cloud Sync preserve back-side memories seamlessly. Render the back surface in a dedicated `PolaroidBackFace.tsx` mounted inside a 3D perspective stage in `PolaroidModal.tsx`.

**Tech Stack:** React 18, TypeScript, Tailwind CSS v4, HTML5 Canvas + Pointer Events, Web `MediaRecorder` / `HTMLAudioElement`, Lucide React, Vitest + React Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-14-polaroid-3d-flip-and-ambient-audio-design.md`

## Global Constraints

- Zero new npm runtime dependencies.
- Blank back canvas rule (Anti-Goal): Never pre-draw sample or placeholder handwriting onto the `<canvas>`; an unsigned Polaroid back must be completely blank so the user's very first marker stroke renders unobstructed.
- Firestore compatibility: Never store nested arrays (`Array<Array<...>>`) inside `footprint.extensions`; keep total `Footprint` document size safely below `FIRESTORE_SAFE_DOC_BYTES` (`850_000` bytes), with `ambientAudio` capped at `5.0s` (`audioBitsPerSecond: 24_000`, `<= 120_000` bytes Data URL) and marker strokes capped at `120` strokes.
- Unopened thumbnails in `PolaroidGalleryView.tsx` and `WorldMapView.tsx` remain lightweight single-sided cards (no Canvas or Audio instances mounted outside `PolaroidModal`).
- Back face always renders warm physical matte Polaroid paper (`#f6f2e9` with dark ink contrast) across both Light and Dark app themes.
- All existing test suites must pass (`npm test` and `npm run typecheck`).

## Review Focus

1. **First marker stroke on an untouched card:** Canvas starts completely empty with zero placeholder handwriting; drawing the first stroke renders immediately and remains visible throughout pointer drag and release.
2. **Closing modal or switching stacked Polaroids mid-debounce or mid-recording/playback:** Pending stroke edits flush to the *original* `footprint.id` (never bleeding onto the newly selected stack card), and any active `MediaRecorder`, microphone `MediaStreamTrack`, or `HTMLAudioElement` stops immediately.
3. **Static IndexedDB fallback & Cloud Sync diffing when only `extensions.polaroidBack` changes:** `api.updateFootprint` in static fallback mode must persist `patch.extensions` without wiping existing extension keys (like `polaroidStyle`), and `mergeBackupStores` must detect `localChanged` / `remoteChanged` when only `extensions` changes.
4. **Gesture disambiguation on the back face (drag-to-flip vs. hold-to-record vs. marker drawing):** In Hold & Inspect mode, moving pointer `>= 10px` within `380ms` cancels the hold timer and initiates 3D flip drag; releasing a hold after `< 0.4s` of recording discards the clip without overwriting existing audio; in Marker mode, pointer drag draws ink and never triggers 3D flip or recording.
5. **Microphone permission denied or `MediaRecorder` unsupported:** Rejecting `navigator.mediaDevices.getUserMedia` or running in an environment without `MediaRecorder` displays a gentle inline hint on the back face without throwing unhandled promise rejections or calling `window.alert`.

---

### File Structure Overview

- **Modify:** `src/shared/types.ts` — Export `PolaroidMarkerColor`, `PolaroidMarkerStroke`, `PolaroidAmbientAudio`, and `PolaroidBackExtension`.
- **Create:** `src/client/lib/polaroidBack.ts` — Pure normalized path codec (`encodeNormalizedStrokePath`, `decodeNormalizedStrokePath`), 2D canvas Bezier renderer (`renderMarkerStrokes`), `extensions.polaroidBack` readers/mergers, and 3D flip drag/snap math (`computeFlipDragAngle`, `resolveFlipReleaseAngle`, `isBackFaceUp`, `computeSheenOpacity`).
- **Modify:** `src/client/lib/api.ts` — Preserve and apply `patch.extensions` inside `updateFootprint`'s local IndexedDB fallback.
- **Modify:** `src/client/lib/syncEngine.ts` — Include canonicalized `extensions` in `serializeForDiff` and merge `extensions` cleanly in `mergeFootprints`.
- **Modify:** `src/client/lib/firebaseSync.ts` — Guard `fitFootprintForFirestore` against `> 850_000` byte documents even when `fp.photos` is empty.
- **Create:** `src/client/lib/ambientAudio.ts` — `MediaRecorder` MIME negotiation, 5.0s auto-capped recording controller with track cleanup, safe audio Data URL validator, and playback controller.
- **Create:** `src/client/components/PolaroidBackFace.tsx` — Matte plain paper back face with blank `<canvas>`, corner Marker Pen toggle (`拔開筆蓋` / `蓋上筆蓋`), 3-color palette (`#262320`, `#c93b2b`, `#264b82`) + Undo + Clear, `380ms` hold-to-record `5.0s` circular progress overlay, double-tap/double-click audio playback with ripple feedback, delete-audio `×` button, and subtle bottom-right date/coordinate film watermark.
- **Modify:** `src/client/components/PolaroidModal.tsx` — 3D perspective flip stage, horizontal drag-to-flip across front & back, subtle corner flip button & front-side back-content badge, stack-switch/edit/close lifecycle cleanup, and reassigned card-body horizontal swipe (stack switching remains on top bar, side arrows, keyboard arrows on front, and bottom dots).
- **Test:**
  - `tests/client/polaroid-back-lib.test.ts`
  - `tests/client/polaroid-back-sync.test.ts`
  - `tests/client/ambient-audio.test.ts`
  - `tests/client/polaroid-3d-flip-modal.test.tsx`
  - Modify: `tests/client/marker-clusters.test.tsx` (update card-swipe assertion to reflect 3D flip on card drag + button/dot navigation for stacked cards)

---

### Task 1: Shared Types, Normalized Marker Stroke Codec & 3D Flip Math

**Files:**
- Modify: `src/shared/types.ts`
- Create: `src/client/lib/polaroidBack.ts`
- Test: `tests/client/polaroid-back-lib.test.ts`

**Interfaces:**
- Produces in `src/shared/types.ts`:
  ```ts
  export type PolaroidMarkerColor = '#262320' | '#c93b2b' | '#264b82';

  export interface PolaroidMarkerStroke {
    color: PolaroidMarkerColor | string;
    widthRatio: number;
    path: string; // e.g. "M0.125,0.340 L0.132,0.345" — no nested arrays
  }

  export interface PolaroidAmbientAudio {
    dataUrl: string;
    mimeType: string;
    durationSec: number;
    recordedAt: string;
  }

  export interface PolaroidBackExtension {
    strokes: PolaroidMarkerStroke[];
    ambientAudio: PolaroidAmbientAudio | null;
    updatedAt: string;
  }
  ```
- Produces in `src/client/lib/polaroidBack.ts`:
  ```ts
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

  export function encodeNormalizedStrokePath(points: NormalizedPoint[]): string;
  export function decodeNormalizedStrokePath(path: string): NormalizedPoint[];
  export function appendStrokeWithCap(
    strokes: PolaroidMarkerStroke[],
    next: PolaroidMarkerStroke
  ): PolaroidMarkerStroke[];
  export function renderMarkerStrokes(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    strokes: PolaroidMarkerStroke[]
  ): void;
  export function getPolaroidBack(extensions?: Record<string, unknown> | null): PolaroidBackExtension;
  export function hasPolaroidBackContent(extensions?: Record<string, unknown> | null): boolean;
  export function mergePolaroidBackIntoExtensions(
    existingExtensions: Record<string, unknown> | undefined,
    patch: Partial<Pick<PolaroidBackExtension, 'strokes' | 'ambientAudio'>>
  ): Record<string, unknown>;
  export function computeFlipDragAngle(baseAngleDeg: number, deltaXPx: number, cardWidthPx?: number): number;
  export function resolveFlipReleaseAngle(
    baseAngleDeg: number,
    deltaXPx: number,
    elapsedMs: number
  ): number;
  export function isBackFaceUp(angleDeg: number): boolean;
  export function computeSheenOpacity(angleDeg: number): number;
  ```

- [ ] **Step 1: Write failing unit tests in `tests/client/polaroid-back-lib.test.ts`**

```ts
// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import {
  encodeNormalizedStrokePath,
  decodeNormalizedStrokePath,
  appendStrokeWithCap,
  renderMarkerStrokes,
  getPolaroidBack,
  hasPolaroidBackContent,
  mergePolaroidBackIntoExtensions,
  computeFlipDragAngle,
  resolveFlipReleaseAngle,
  isBackFaceUp,
  computeSheenOpacity,
  MAX_POLAROID_STROKES,
} from '../../src/client/lib/polaroidBack';

describe('polaroidBack utilities', () => {
  it('encodes and decodes normalized points with clamping and micro-step downsampling', () => {
    const encoded = encodeNormalizedStrokePath([
      { x: -0.2, y: 0.5 },
      { x: 0.001, y: 0.5005 }, // < 0.003 away from (0, 0.5), dropped unless final point
      { x: 0.25, y: 1.4 },
    ]);
    expect(encoded).toBe('M0.0000,0.5000 L0.2500,1.0000');
    expect(decodeNormalizedStrokePath(encoded)).toEqual([
      { x: 0, y: 0.5 },
      { x: 0.25, y: 1 },
    ]);
  });

  it('renders nothing onto canvas when strokes array is empty (no placeholder handwriting)', () => {
    const ctx = {
      clearRect: vi.fn(),
      fillText: vi.fn(),
      stroke: vi.fn(),
      beginPath: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    renderMarkerStrokes(ctx, 600, 800, []);
    expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 600, 800);
    expect(ctx.fillText).not.toHaveBeenCalled();
    expect(ctx.stroke).not.toHaveBeenCalled();
  });

  it('renders single-dot and multi-point quadratic Bezier strokes onto canvas', () => {
    const ctx = {
      clearRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      stroke: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    renderMarkerStrokes(ctx, 500, 700, [
      { color: '#c93b2b', widthRatio: 0.014, path: 'M0.1000,0.2000 L0.3000,0.4000 L0.6000,0.5000' },
    ]);
    expect(ctx.beginPath).toHaveBeenCalledTimes(1);
    expect(ctx.quadraticCurveTo).toHaveBeenCalledTimes(1);
    expect(ctx.stroke).toHaveBeenCalledTimes(1);
  });

  it('caps strokes at MAX_POLAROID_STROKES and preserves unrelated extension keys like polaroidStyle', () => {
    let list = Array.from({ length: MAX_POLAROID_STROKES }, (_, i) => ({
      color: '#262320',
      widthRatio: 0.014,
      path: `M0.1000,0.${String(i).padStart(4, '0')}`,
    }));
    list = appendStrokeWithCap(list, { color: '#c93b2b', widthRatio: 0.014, path: 'M0.5000,0.5000' });
    expect(list).toHaveLength(MAX_POLAROID_STROKES);
    expect(list[list.length - 1].color).toBe('#c93b2b');

    const merged = mergePolaroidBackIntoExtensions(
      { polaroidStyle: 'xmas-wreath' },
      { strokes: [{ color: '#262320', widthRatio: 0.014, path: 'M0.1000,0.1000' }] }
    );
    expect(merged.polaroidStyle).toBe('xmas-wreath');
    expect(hasPolaroidBackContent(merged)).toBe(true);
    expect(getPolaroidBack(merged).strokes).toHaveLength(1);
  });

  it('computes 3D flip drag angle, threshold/flick snap, face detection, and sheen opacity', () => {
    expect(computeFlipDragAngle(0, 140, 280)).toBeCloseTo(90, 1);
    expect(resolveFlipReleaseAngle(0, 65, 300)).toBe(180);
    expect(resolveFlipReleaseAngle(0, -65, 300)).toBe(-180);
    expect(resolveFlipReleaseAngle(0, 25, 40)).toBe(180); // fast flick: 25px / 40ms = 0.625 px/ms
    expect(resolveFlipReleaseAngle(0, 25, 300)).toBe(0); // below threshold, snaps back
    expect(isBackFaceUp(0)).toBe(false);
    expect(isBackFaceUp(180)).toBe(true);
    expect(isBackFaceUp(-180)).toBe(true);
    expect(isBackFaceUp(360)).toBe(false);
    expect(computeSheenOpacity(0)).toBe(0);
    expect(computeSheenOpacity(90)).toBeGreaterThan(0.7);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/client/polaroid-back-lib.test.ts`
Expected: FAIL with `Cannot find module '../../src/client/lib/polaroidBack'`

- [ ] **Step 3: Add Polaroid back types in `src/shared/types.ts` and implement `src/client/lib/polaroidBack.ts`**

- In `src/shared/types.ts`, export `PolaroidMarkerColor`, `PolaroidMarkerStroke`, `PolaroidAmbientAudio`, and `PolaroidBackExtension`.
- In `src/client/lib/polaroidBack.ts`:
  - `encodeNormalizedStrokePath`: clamp `x, y` to `[0, 1]`, format to 4 decimals (`0.0000`), keep first point, skip intermediate points closer than `MIN_POINT_DISTANCE` (`0.003`) to the last kept point, always keep the final point if distinct (or duplicate `+0.0005` offset for single-tap dot so a single tap renders a visible dot), output `"M... L..."`.
  - `renderMarkerStrokes`: always `ctx.clearRect(0, 0, width, height)` first; if `strokes.length === 0`, return immediately without drawing anything. For each stroke with `>= 1` decoded point, draw with `lineCap = 'round'`, `lineJoin = 'round'`, `globalAlpha = 0.92`, `lineWidth = Math.max(2.5, width * stroke.widthRatio)`, using `quadraticCurveTo` through midpoints for 3+ points (and a tiny `0.5px` `lineTo` for 1-point dots).
  - `resolveFlipReleaseAngle`: flip `+180` or `-180` from `baseAngleDeg` when `Math.abs(deltaXPx) >= FLIP_SWIPE_THRESHOLD_PX` (`50`) or `(Math.abs(deltaXPx) >= 18 && Math.abs(deltaXPx) / Math.max(1, elapsedMs) >= FLIP_FLICK_VELOCITY_PX_PER_MS)`.
  - `isBackFaceUp(angleDeg)`: normalize `Math.round(angleDeg / 180)` modulo 2 (`!== 0`).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/client/polaroid-back-lib.test.ts`
Expected: PASS (5 tests passing)

- [ ] **Step 5: Commit**

```bash
git add src/shared/types.ts src/client/lib/polaroidBack.ts tests/client/polaroid-back-lib.test.ts
git commit -m "feat(polaroid): add normalized marker stroke codec and 3D flip math"
```

---

### Task 2: Local & Cloud Sync Persistence for `extensions.polaroidBack`

**Files:**
- Modify: `src/client/lib/api.ts:346-366`
- Modify: `src/client/lib/syncEngine.ts:142-162,338-385`
- Modify: `src/client/lib/firebaseSync.ts:291-339`
- Test: `tests/client/polaroid-back-sync.test.ts`

**Interfaces:**
- Consumes: `PolaroidBackExtension`, `mergePolaroidBackIntoExtensions` from Task 1.
- Preserves existing signatures of `api.updateFootprint`, `mergeBackupStores`, and `fitFootprintForFirestore`.

- [ ] **Step 1: Write failing tests in `tests/client/polaroid-back-sync.test.ts`**

```ts
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { api } from '../../src/client/lib/api';
import { resetLocalStoreCache, writeLocalStore } from '../../src/client/lib/localStore';
import { mergeBackupStores } from '../../src/client/lib/syncEngine';
import { fitFootprintForFirestore } from '../../src/client/lib/firebaseSync';
import type { BackupPayload, Footprint } from '../../src/shared/types';

function makeFp(overrides: Partial<Footprint> = {}): Footprint {
  return {
    id: 'fp-sync-1',
    title: '鎌倉海邊',
    coordinates: { lat: 35.306, lng: 139.502 },
    countryCode: 'JP',
    countryName: '日本',
    cityName: '鎌倉',
    visitedAt: '2026-12-14',
    photos: [],
    note: '',
    rating: 5,
    weather: null,
    companions: [],
    tripId: null,
    tripDayId: null,
    extensions: { polaroidStyle: 'classic' },
    createdAt: '2026-12-14T08:00:00.000Z',
    updatedAt: '2026-12-14T08:00:00.000Z',
    ...overrides,
  };
}

describe('Polaroid back persistence & cloud sync', () => {
  beforeEach(async () => {
    localStorage.clear();
    resetLocalStoreCache();
    vi.restoreAllMocks();
  });

  it('persists patch.extensions in api.updateFootprint static fallback without dropping unpatched fields', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline static mode'));
    const initial = makeFp();
    await writeLocalStore({ companions: [], footprints: [initial], trips: [], wishes: [] });

    const nextExtensions = {
      polaroidStyle: 'classic',
      polaroidBack: {
        strokes: [{ color: '#262320', widthRatio: 0.014, path: 'M0.2000,0.3000 L0.4000,0.3500' }],
        ambientAudio: null,
        updatedAt: '2026-12-14T09:00:00.000Z',
      },
    };
    const updated = await api.updateFootprint(initial.id, { extensions: nextExtensions });
    expect(updated.extensions).toEqual(nextExtensions);

    const reloaded = await api.listFootprints();
    expect(reloaded[0].extensions).toEqual(nextExtensions);
  });

  it('detects diff and merges polaroidBack in mergeBackupStores even if front fields are unchanged', () => {
    const base = makeFp();
    const withBack = makeFp({
      updatedAt: '2026-12-14T09:00:00.000Z',
      extensions: {
        polaroidStyle: 'classic',
        polaroidBack: {
          strokes: [{ color: '#c93b2b', widthRatio: 0.014, path: 'M0.1000,0.1000 L0.5000,0.5000' }],
          ambientAudio: {
            dataUrl: 'data:audio/webm;base64,AAAA',
            mimeType: 'audio/webm',
            durationSec: 4.8,
            recordedAt: '2026-12-14T09:00:00.000Z',
          },
          updatedAt: '2026-12-14T09:00:00.000Z',
        },
      },
    });

    const localPayload: BackupPayload = {
      version: 1,
      exportedAt: '2026-12-14T09:01:00.000Z',
      companions: [],
      footprints: [withBack],
      trips: [],
    };
    const remotePayload: BackupPayload = {
      version: 1,
      exportedAt: '2026-12-14T08:01:00.000Z',
      companions: [],
      footprints: [base],
      trips: [],
    };

    const result = mergeBackupStores(localPayload, remotePayload);
    expect(result.remoteChanged).toBe(true);
    expect(result.merged.footprints[0].extensions).toEqual(withBack.extensions);
  });

  it('keeps Firestore document under 850 KB even when a photo-less footprint carries oversized extensions', async () => {
    const hugeAudio = 'data:audio/webm;base64,' + 'A'.repeat(900_000);
    const oversized = makeFp({
      photos: [],
      extensions: {
        polaroidBack: {
          strokes: [{ color: '#262320', widthRatio: 0.014, path: 'M0.1000,0.1000 L0.2000,0.2000' }],
          ambientAudio: {
            dataUrl: hugeAudio,
            mimeType: 'audio/webm',
            durationSec: 5,
            recordedAt: '2026-12-14T09:00:00.000Z',
          },
          updatedAt: '2026-12-14T09:00:00.000Z',
        },
      },
    });

    const fitted = await fitFootprintForFirestore(oversized);
    expect(JSON.stringify(fitted).length).toBeLessThan(850_000);
    expect((fitted.extensions.polaroidBack as any).strokes).toHaveLength(1);
    expect((fitted.extensions.polaroidBack as any).ambientAudio).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/client/polaroid-back-sync.test.ts`
Expected: FAIL (`updated.extensions` missing `polaroidBack` in `api.updateFootprint` fallback and `fitFootprintForFirestore` returning early when `photos` is empty)

- [ ] **Step 3: Update `api.ts`, `syncEngine.ts`, and `firebaseSync.ts`**

- In `src/client/lib/api.ts` inside `updateFootprint` local fallback (`updated` object around line 346): add `extensions: patch.extensions !== undefined ? patch.extensions : prev.extensions`. Also when the server `PATCH /api/footprints/:id` succeeds, keep local IndexedDB mirror consistent if present or let fallback apply cleanly.
- In `src/client/lib/syncEngine.ts`:
  - In `serializeForDiff` (`footprints` mapper around line 143): add `extensions: JSON.stringify(f.extensions || {})`.
  - In `mergeFootprints` (lines 341-375): merge `extensions: { ...(older.extensions || {}), ...(newer.extensions || {}) }` in the `localTs !== remoteTs` branch, and `{ ...(f.extensions || {}), ...(existing.extensions || {}) }` in the equal-timestamp branch.
- In `src/client/lib/firebaseSync.ts` (`fitFootprintForFirestore` around line 291):
  - Check `if (estimateDocBytes(fp) <= FIRESTORE_SAFE_DOC_BYTES) return fp;` first.
  - Only run photo re-compression tiers when `fp.photos?.length > 0`.
  - If `estimateDocBytes(current) > FIRESTORE_SAFE_DOC_BYTES` after photo re-compression (or when `photos` is empty) and `current.extensions?.polaroidBack` has `ambientAudio`, strip `ambientAudio: null` on a cloned `extensions.polaroidBack` before dropping any photos! (Preserve photos first or strip oversized `ambientAudio` > 120 KB before dropping photos.)

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/client/polaroid-back-sync.test.ts tests/client/syncEngine.test.ts tests/client/firebaseSync.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/client/lib/api.ts src/client/lib/syncEngine.ts src/client/lib/firebaseSync.ts tests/client/polaroid-back-sync.test.ts
git commit -m "fix(sync): persist and reconcile footprint extensions.polaroidBack across local and Firebase stores"
```

---

### Task 3: 5-Second Ambient Audio Recorder & Player Engine

**Files:**
- Create: `src/client/lib/ambientAudio.ts`
- Test: `tests/client/ambient-audio.test.ts`

**Interfaces:**
- Consumes: `PolaroidAmbientAudio` from `src/shared/types.ts`.
- Produces in `src/client/lib/ambientAudio.ts`:
  ```ts
  export const MAX_AMBIENT_DURATION_SEC = 5.0;
  export const MIN_AMBIENT_DURATION_SEC = 0.4;
  export const MAX_AMBIENT_DATA_URL_BYTES = 120_000;
  export const AMBIENT_AUDIO_BITS_PER_SECOND = 24_000;

  export type AmbientRecordErrorCode =
    | 'unsupported'
    | 'permission-denied'
    | 'too-short'
    | 'too-large'
    | 'recorder-failed';

  export interface ActiveAmbientRecording {
    stopAndSave: () => Promise<PolaroidAmbientAudio | null>; // returns null if duration < MIN_AMBIENT_DURATION_SEC
    cancel: () => void;
  }

  export interface StartAmbientRecordingOptions {
    onProgress?: (elapsedSec: number) => void;
    onAutoComplete?: (audio: PolaroidAmbientAudio) => void;
    onError?: (code: AmbientRecordErrorCode, messageZh: string) => void;
  }

  export interface ActiveAmbientPlayback {
    stop: () => void;
  }

  export function selectSupportedAudioMimeType(): string;
  export function isSafeAudioDataUrl(dataUrl: string): boolean;
  export function startAmbientRecording(
    options?: StartAmbientRecordingOptions
  ): Promise<ActiveAmbientRecording | null>;
  export function playAmbientAudio(
    dataUrl: string,
    callbacks?: { onEnded?: () => void; onError?: () => void }
  ): ActiveAmbientPlayback | null;
  ```

- [ ] **Step 1: Write failing unit tests in `tests/client/ambient-audio.test.ts`**

```ts
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  selectSupportedAudioMimeType,
  isSafeAudioDataUrl,
  startAmbientRecording,
  playAmbientAudio,
} from '../../src/client/lib/ambientAudio';

describe('ambientAudio recorder & player', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete (globalThis as any).MediaRecorder;
  });

  it('validates safe base64 audio data URLs and rejects non-audio or javascript URLs', () => {
    expect(isSafeAudioDataUrl('data:audio/webm;codecs=opus;base64,GkXfo59ChoEB')).toBe(true);
    expect(isSafeAudioDataUrl('data:audio/mp4;base64,AAAAIGZ0eXA=')).toBe(true);
    expect(isSafeAudioDataUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeAudioDataUrl('data:text/html;base64,PHNjcmlwdD4=')).toBe(false);
  });

  it('reports unsupported gracefully without throwing when MediaRecorder or getUserMedia is unavailable', async () => {
    const onError = vi.fn();
    const session = await startAmbientRecording({ onError });
    expect(session).toBeNull();
    expect(onError).toHaveBeenCalledWith('unsupported', expect.stringContaining('不支援錄音'));
  });

  it('reports permission-denied gracefully when getUserMedia rejects', async () => {
    (globalThis as any).MediaRecorder = class {};
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError')) },
    });
    const onError = vi.fn();
    const session = await startAmbientRecording({ onError });
    expect(session).toBeNull();
    expect(onError).toHaveBeenCalledWith('permission-denied', expect.stringContaining('麥克風'));
  });

  it('discards clips shorter than 0.4s and always stops microphone tracks', async () => {
    const stopTrack = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: stopTrack }] }),
      },
    });

    class FakeMediaRecorder {
      static isTypeSupported = (t: string) => t.includes('webm');
      state = 'inactive';
      mimeType = 'audio/webm';
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      start() { this.state = 'recording'; }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob(['tiny'], { type: 'audio/webm' }) });
        this.onstop?.();
      }
    }
    (globalThis as any).MediaRecorder = FakeMediaRecorder;

    const session = await startAmbientRecording();
    expect(session).not.toBeNull();
    vi.advanceTimersByTime(180); // 0.18s < 0.4s
    const saved = await session!.stopAndSave();
    expect(saved).toBeNull();
    expect(stopTrack).toHaveBeenCalledTimes(1);
  });

  it('auto-stops at 5.0 seconds, resolves base64 audio payload, and releases mic tracks', async () => {
    const stopTrack = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: stopTrack }] }),
      },
    });

    class FakeMediaRecorder {
      static isTypeSupported = () => true;
      state = 'inactive';
      mimeType = 'audio/webm;codecs=opus';
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      start() { this.state = 'recording'; }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob([new Uint8Array([1, 2, 3, 4])], { type: this.mimeType }) });
        this.onstop?.();
      }
    }
    (globalThis as any).MediaRecorder = FakeMediaRecorder;

    let completed: any = null;
    const onAutoComplete = vi.fn((audio) => { completed = audio; });
    const session = await startAmbientRecording({ onAutoComplete });
    expect(session).not.toBeNull();

    await vi.advanceTimersByTimeAsync(5050);
    expect(stopTrack).toHaveBeenCalled();
    expect(onAutoComplete).toHaveBeenCalledTimes(1);
    expect(completed.durationSec).toBe(5);
    expect(completed.dataUrl).toMatch(/^data:audio\/webm/);
  });

  it('plays safe audio data URL and stops cleanly on demand', () => {
    const pauseMock = vi.fn();
    const playMock = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(globalThis, 'Audio').mockImplementation(
      () => ({ play: playMock, pause: pauseMock, currentTime: 0 } as any)
    );

    const handle = playAmbientAudio('data:audio/webm;base64,GkXfo59ChoEB');
    expect(handle).not.toBeNull();
    expect(playMock).toHaveBeenCalledTimes(1);
    handle!.stop();
    expect(pauseMock).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/client/ambient-audio.test.ts`
Expected: FAIL with `Cannot find module '../../src/client/lib/ambientAudio'`

- [ ] **Step 3: Implement `src/client/lib/ambientAudio.ts`**

- `selectSupportedAudioMimeType()`: test `MediaRecorder.isTypeSupported` in priority order `['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus', '']`.
- `isSafeAudioDataUrl(dataUrl)`: match `/^data:audio\/(webm|mp4|ogg|mpeg|wav|aac|x-m4a)(;[a-z0-9=.-]+)*;base64,[a-z0-9+/=\s]+$/i`.
- `startAmbientRecording(options)`:
  - Guard missing `navigator?.mediaDevices?.getUserMedia` or `typeof MediaRecorder === 'undefined'` -> call `onError?.('unsupported', '目前瀏覽器環境不支援錄音功能')` and return `null`.
  - Request `navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false } })` (preserving true ambient atmosphere!); on failure, call `onError?.('permission-denied', '無法存取麥克風，請允許麥克風權限後再長按錄音')` and return `null`.
  - Construct `MediaRecorder` with `{ mimeType, audioBitsPerSecond: AMBIENT_AUDIO_BITS_PER_SECOND }` (falling back to `{}` if constructor throws on options).
  - Run a `50ms` progress interval calling `onProgress` and a `5000ms` timeout that automatically finalizes and invokes `onAutoComplete`.
  - Convert recorded `Blob` to Base64 Data URL via `FileReader` (or `arrayBuffer()` fallback so jsdom without slow FileReader timers works seamlessly under fake timers!). Always stop all `stream.getTracks()` in a `finally`/cleanup path, including on `cancel()`.
  - Reject payloads `> MAX_AMBIENT_DATA_URL_BYTES` (`120_000`) via `onError?.('too-large', '音訊檔案過大，請重試')`.
- `playAmbientAudio(dataUrl, callbacks)`: validate `isSafeAudioDataUrl(dataUrl)` first; instantiate `new Audio(dataUrl)`, wire `onended` / `onerror`, call `.play().catch(() => callbacks?.onError?.())`, and return `{ stop }` which pauses and clears handlers.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/client/ambient-audio.test.ts`
Expected: PASS (6 tests passing)

- [ ] **Step 5: Commit**

```bash
git add src/client/lib/ambientAudio.ts tests/client/ambient-audio.test.ts
git commit -m "feat(polaroid): add 5-second ambient audio recorder and player engine"
```

---

### Task 4: `PolaroidBackFace` & 3D Flip `PolaroidModal` Integration

**Files:**
- Create: `src/client/components/PolaroidBackFace.tsx`
- Modify: `src/client/components/PolaroidModal.tsx`
- Create: `tests/client/polaroid-3d-flip-modal.test.tsx`
- Modify: `tests/client/marker-clusters.test.tsx:126-163`

**Interfaces:**
- Consumes:
  - `PolaroidBackExtension`, `PolaroidMarkerColor`, `PolaroidMarkerStroke`, `PolaroidAmbientAudio` from `src/shared/types.ts`
  - `MARKER_COLORS`, `DEFAULT_MARKER_WIDTH_RATIO`, `encodeNormalizedStrokePath`, `appendStrokeWithCap`, `renderMarkerStrokes`, `getPolaroidBack`, `hasPolaroidBackContent`, `mergePolaroidBackIntoExtensions`, `computeFlipDragAngle`, `resolveFlipReleaseAngle`, `isBackFaceUp`, `computeSheenOpacity` from `src/client/lib/polaroidBack.ts`
  - `startAmbientRecording`, `playAmbientAudio`, `MAX_AMBIENT_DURATION_SEC`, `ActiveAmbientRecording`, `ActiveAmbientPlayback` from `src/client/lib/ambientAudio.ts`
- Produces `PolaroidBackFaceProps` in `src/client/components/PolaroidBackFace.tsx`:
  ```ts
  export interface PolaroidBackFaceProps {
    footprintId: string;
    visitedAt: string;
    coordinates: Coordinates;
    backData: PolaroidBackExtension;
    isVisible: boolean;
    markerActive: boolean;
    onToggleMarker: (next: boolean) => void;
    onFlipToFront: () => void;
    onCommitBackPatch: (
      targetFootprintId: string,
      patch: Partial<Pick<PolaroidBackExtension, 'strokes' | 'ambientAudio'>>
    ) => void;
    sheenOpacity: number;
  }
  ```

- [ ] **Step 1: Write failing integration tests in `tests/client/polaroid-3d-flip-modal.test.tsx` and update `tests/client/marker-clusters.test.tsx`**

```tsx
// tests/client/polaroid-3d-flip-modal.test.tsx
// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { PolaroidModal } from '../../src/client/components/PolaroidModal';
import type { Footprint } from '../../src/shared/types';

function makeFp(id = 'fp-1', title = '七里濱日落', extensions: Record<string, unknown> = {}): Footprint {
  return {
    id,
    title,
    coordinates: { lat: 35.306, lng: 139.502 },
    countryCode: 'JP',
    countryName: '日本',
    cityName: '鎌倉',
    visitedAt: '2026-12-14',
    photos: [{ id: 'p1', url: '/uploads/kamakura.jpg' }],
    note: '海風很舒服',
    rating: 5,
    weather: null,
    companions: [],
    tripId: null,
    tripDayId: null,
    extensions,
    createdAt: '2026-12-14T08:00:00.000Z',
  };
}

describe('PolaroidModal 3D flip, blank marker canvas & 5s ambient audio', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); delete (globalThis as any).MediaRecorder; });

  it('flips 180deg to back via horizontal drag or button, and locks flip while editing front', () => {
    render(<PolaroidModal footprint={makeFp()} onClose={() => {}} onDelete={() => {}} onUpdate={vi.fn()} />);
    const rotator = screen.getByTestId('polaroid-3d-rotator');
    const card = screen.getByTestId('polaroid-modal-card');
    expect(rotator).toHaveAttribute('data-face', 'front');

    fireEvent.pointerDown(card, { pointerId: 1, clientX: 250, clientY: 160 });
    fireEvent.pointerMove(card, { pointerId: 1, clientX: 150, clientY: 162 });
    fireEvent.pointerUp(card, { pointerId: 1, clientX: 150, clientY: 162 });
    expect(rotator).toHaveAttribute('data-face', 'back');

    fireEvent.click(screen.getByRole('button', { name: '翻回正面' }));
    expect(rotator).toHaveAttribute('data-face', 'front');

    fireEvent.click(screen.getByRole('button', { name: '編輯足跡' }));
    fireEvent.pointerDown(card, { pointerId: 2, clientX: 250, clientY: 160 });
    fireEvent.pointerMove(card, { pointerId: 2, clientX: 140, clientY: 160 });
    fireEvent.pointerUp(card, { pointerId: 2, clientX: 140, clientY: 160 });
    expect(rotator).toHaveAttribute('data-face', 'front');
  });

  it('starts with a strictly blank back canvas and draws/saves the very first stroke when marker is uncapped', () => {
    const fillTextSpy = vi.fn();
    const strokeSpy = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      clearRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      stroke: strokeSpy,
      fillText: fillTextSpy,
    } as any);

    const onUpdate = vi.fn();
    render(<PolaroidModal footprint={makeFp()} onClose={() => {}} onDelete={() => {}} onUpdate={onUpdate} />);
    expect(fillTextSpy).not.toHaveBeenCalled();
    expect(strokeSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '翻到背面' }));
    fireEvent.click(screen.getByRole('button', { name: '拔開馬克筆' }));

    const canvas = screen.getByTestId('polaroid-marker-canvas');
    fireEvent.pointerDown(canvas, { pointerId: 1, clientX: 80, clientY: 100 });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 140, clientY: 120 });
    fireEvent.pointerUp(canvas, { pointerId: 1, clientX: 140, clientY: 120 });

    expect(fillTextSpy).not.toHaveBeenCalled();
    expect(strokeSpy).toHaveBeenCalled();
    expect(screen.getByTestId('polaroid-3d-rotator')).toHaveAttribute('data-face', 'back');

    act(() => { vi.advanceTimersByTime(400); });
    expect(onUpdate).toHaveBeenCalledWith(
      'fp-1',
      expect.objectContaining({
        extensions: expect.objectContaining({
          polaroidBack: expect.objectContaining({
            strokes: [expect.objectContaining({ color: '#262320' })],
          }),
        }),
      })
    );
  });

  it('records 5s ambient audio on press-and-hold, cancels hold on drag, and plays audio on double-click', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) },
    });
    class FakeRecorder {
      static isTypeSupported = () => true;
      state = 'inactive';
      mimeType = 'audio/webm';
      ondataavailable: any = null;
      onstop: any = null;
      start() { this.state = 'recording'; }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob([new Uint8Array([9, 8, 7])], { type: 'audio/webm' }) });
        this.onstop?.();
      }
    }
    (globalThis as any).MediaRecorder = FakeRecorder;
    const playSpy = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(globalThis, 'Audio').mockImplementation(() => ({ play: playSpy, pause: vi.fn() } as any));

    const onUpdate = vi.fn();
    const fpWithAudio = makeFp('fp-audio', '鎌倉海邊', {
      polaroidBack: {
        strokes: [],
        ambientAudio: {
          dataUrl: 'data:audio/webm;base64,CQgH',
          mimeType: 'audio/webm',
          durationSec: 3.2,
          recordedAt: '2026-12-14T09:00:00.000Z',
        },
        updatedAt: '2026-12-14T09:00:00.000Z',
      },
    });

    render(<PolaroidModal footprint={fpWithAudio} onClose={() => {}} onDelete={() => {}} onUpdate={onUpdate} />);
    fireEvent.click(screen.getByRole('button', { name: '翻到背面' }));

    const backFace = screen.getByTestId('polaroid-back-face');
    fireEvent.doubleClick(backFace);
    expect(playSpy).toHaveBeenCalledTimes(1);

    fireEvent.pointerDown(backFace, { pointerId: 3, clientX: 150, clientY: 200 });
    await act(async () => { await vi.advanceTimersByTimeAsync(420); });
    expect(screen.getByTestId('ambient-record-overlay')).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
    await act(async () => { fireEvent.pointerUp(backFace, { pointerId: 3, clientX: 150, clientY: 200 }); });
    expect(onUpdate).toHaveBeenCalledWith('fp-audio', expect.objectContaining({ extensions: expect.any(Object) }));
  });

  it('flushes pending stroke edits to the original footprint ID and resets to front when switching stacked cards', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      clearRect: vi.fn(), save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(),
      moveTo: vi.fn(), lineTo: vi.fn(), quadraticCurveTo: vi.fn(), stroke: vi.fn(),
    } as any);
    const stack = [makeFp('fp-a', '第一張'), makeFp('fp-b', '第二張')];
    const onUpdate = vi.fn();

    render(<PolaroidModal footprint={stack[0]} stack={stack} onClose={() => {}} onDelete={() => {}} onUpdate={onUpdate} />);
    fireEvent.click(screen.getByRole('button', { name: '翻到背面' }));
    fireEvent.click(screen.getByRole('button', { name: '拔開馬克筆' }));

    const canvas = screen.getByTestId('polaroid-marker-canvas');
    fireEvent.pointerDown(canvas, { pointerId: 1, clientX: 50, clientY: 60 });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 120, clientY: 90 });
    fireEvent.pointerUp(canvas, { pointerId: 1, clientX: 120, clientY: 90 });

    // Switch stack card BEFORE the 350ms debounce fires
    fireEvent.click(screen.getByRole('button', { name: /^下一張拍立得$/ }));
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate).toHaveBeenCalledWith('fp-a', expect.any(Object));
    expect(screen.getByTestId('polaroid-3d-rotator')).toHaveAttribute('data-face', 'front');
  });
});
```

In `tests/client/marker-clusters.test.tsx` (`PolaroidModal swipeable stack` around line 147):
- Update the touch-swipe assertions on `polaroid-modal-card` so horizontal touch swipe verifies `screen.getByTestId('polaroid-3d-rotator')` flips to `data-face="back"`, and stack navigation across the 3 cards is verified via `下一張拍立得`, `上一張拍立得`, and `切換至第 3 張：最早拍立得`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/client/polaroid-3d-flip-modal.test.tsx tests/client/marker-clusters.test.tsx`
Expected: FAIL (`polaroid-3d-rotator` / `PolaroidBackFace` not yet implemented)

- [ ] **Step 3: Implement `src/client/components/PolaroidBackFace.tsx`**

Build `PolaroidBackFace` with:
- Warm matte paper surface (`bg-[#f6f2e9] text-[#2f2a24]` with subtle radial dot paper texture and `rotateY(180deg)`, `backfaceVisibility: 'hidden'`).
- Specular sheen overlay (`opacity: sheenOpacity`).
- Full-bleed `<canvas data-testid="polaroid-marker-canvas">` sized dynamically via `ResizeObserver` (fallback `660×860` in jsdom when `clientWidth === 0`), calling `renderMarkerStrokes` whenever `localStrokes` or canvas size changes — **strictly zero placeholder/sample drawings when `localStrokes` is empty**.
- Top bar (`z-15`):
  - Left: Ambient audio pill (`data-testid="ambient-audio-badge"`): shows `"長按背面錄下 5s 環境音"` when empty, `"Xs 環境音 · 雙擊播放"` when recorded (with subtle `×` button `aria-label="刪除環境音"` to clear `ambientAudio: null`), and active orange pulse while playing.
  - Right: Low-profile flip-to-front icon button (`aria-label="翻回正面"`, `RotateCw` icon) + Marker Pen toggle button (`aria-label={markerActive ? '蓋上筆蓋' : '拔開馬克筆'}`, `PenTool` icon).
- Marker mode (`markerActive === true`):
  - Canvas captures `onPointerDown` / `onPointerMove` / `onPointerUp`, normalizes coordinates against `getBoundingClientRect()` (with safe `width || 330`, `height || 430` fallback for jsdom), live-renders the in-progress stroke immediately on the very first `pointerDown` + `pointerMove`, appends to `localStrokes`, and schedules a `350ms` debounced `onCommitBackPatch(footprintId, { strokes })` (with a `flushPendingStrokes` ref flushed immediately on pen-cap, footprint switch, or unmount using the captured `footprintId`!).
  - Floating bottom capsule palette: 3 color swatches (`MARKER_COLORS`), `復原` (`aria-label="復原上一筆"`), and `清空` (`aria-label="清空筆跡"`).
- Hold & Inspect mode (`markerActive === false`):
  - Press-and-hold (`380ms` timer started on `onPointerDown` when not clicking a `<button>`; cancelled immediately if parent reports pointer moved `>= 10px` or pointer lifts early): invokes `startAmbientRecording`, renders `data-testid="ambient-record-overlay"` with SVG circular 5.0s progress ring + live timer, and commits `ambientAudio` on release (`>= 0.4s`) or 5.0s auto-complete.
  - Double-click (`onDoubleClick`) and mobile double-tap (`< 300ms` between clean taps when not recording/dragging): plays `backData.ambientAudio.dataUrl` via `playAmbientAudio` and animates `data-testid="ambient-sound-ripple"`.
  - Inline gentle error notice (`role="status"`) auto-dismissing after `3.5s` if `onError` fires (`permission-denied` or `unsupported`).
  - Bottom-right subtle film watermark: `${visitedAt.slice(0, 10).replace(/-/g, '.')} · ${Math.abs(coordinates.lat).toFixed(3)}°${coordinates.lat >= 0 ? 'N' : 'S'}`.

- [ ] **Step 4: Upgrade `src/client/components/PolaroidModal.tsx` with the 3D Flip Stage**

- Wrap the Polaroid card in a 3D perspective stage (`style={{ perspective: '1200px' }}`) and an inner rotator (`data-testid="polaroid-3d-rotator"`, `data-face={backUp ? 'back' : 'front'}`, `style={{ transformStyle: 'preserve-3d', transform: ... }}`).
- Keep the existing front card (`data-testid="polaroid-modal-card"`, `style={{ backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden' }}`) in normal flow so its natural adaptive height (`3:4`, `1:1`, `4:3`) defines the exact bounding box, and mount `<PolaroidBackFace />` as `position: absolute; inset: 0` on the reverse face (`rotateY(180deg)`).
- Replace the old card-body stack-swipe handlers with unified pointer/touch 3D flip drag handlers:
  - Disabled when `editing === true` (front) or `markerActive === true` (back) or when starting on interactive controls (`button, input, textarea, select, label, a`).
  - Updates live drag angle via `computeFlipDragAngle(baseAngle, dx, cardWidth)` once `Math.abs(dx) >= 10 && Math.abs(dx) > Math.abs(dy) * 1.15`; snaps to `resolveFlipReleaseAngle(baseAngle, dx, elapsedMs)` on pointer/touch release with smooth CSS cubic-bezier spring transition (`0.52s cubic-bezier(0.22, 1.12, 0.36, 1)`).
- Update the top stack bar subtitle (`PolaroidModal.tsx:403`) from `"左右滑動切換同區拍立得"` to `"點選左右切換同區拍立得 · 滑動卡片翻面"`.
- Add a subtle flip button (`aria-label="翻到背面"`, `RotateCw` icon) in the front top controls bar (next to edit/delete/close when `!editing && !confirmingDelete`), plus a subtle corner memory indicator pill in the front date/companions footer when `hasPolaroidBackContent(activeFootprint.extensions)` is true (clicking it also flips `baseAngle` by `+180°`).
- Implement `handleCommitBackPatch(targetFpId, backPatch)`: looks up the target footprint in `stackItems` (or `activeFootprint`), builds `nextExtensions = mergePolaroidBackIntoExtensions(target.extensions, backPatch)`, and calls `onUpdate?.(targetFpId, { extensions: nextExtensions })`.
- On `activeFootprint.id` change or `editing` becoming `true`, reset `baseAngle = 0`, `dragAngleOffset = 0`, and `markerActive = false`.

- [ ] **Step 5: Run targeted and full test suites + typecheck**

Run: `npx vitest run tests/client/polaroid-3d-flip-modal.test.tsx tests/client/marker-clusters.test.tsx`
Expected: PASS

Run: `npm run typecheck; npm test`
Expected: `tsc --noEmit` exits `0` and all Vitest suites pass with `0` failures.

- [ ] **Step 6: Commit**

```bash
git add src/client/components/PolaroidBackFace.tsx src/client/components/PolaroidModal.tsx tests/client/polaroid-3d-flip-modal.test.tsx tests/client/marker-clusters.test.tsx
git commit -m "feat(polaroid): upgrade PolaroidModal with 3D swipe flip, marker back, and 5s ambient audio"
```
