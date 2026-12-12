# Journey Replay & Adaptive Polaroid Orientation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an interactive chronological Journey Replay flight mode on the world map and make opened Polaroid cards in `PolaroidModal` automatically adapt to portrait, square, and landscape photos without harsh cropping.

**Architecture:** Extract pure geometry/timing logic (`photoOrientation.ts` and `journeyReplay.ts`) separate from React UI so aspect-ratio clamping, chronological sorting, great-circle progressive line slicing, and camera flight timings are deterministic and unit-tested. Render the replay transport HUD and floating mini-polaroid arrival card in a dedicated `JourneyReplayOverlay.tsx` component coordinated by `WorldMapView.tsx` (which already owns the MapLibre instance, fog/city/country sources, and marker lifecycle) and `App.tsx` (which hides the bottom navigation dock while replay is active).

**Tech Stack:** React 18, TypeScript, Tailwind CSS v4, MapLibre GL JS v5, Lucide React, Vitest + React Testing Library.

**Spec:** User-approved inline specification in conversation (2026-12-12): (1) Map Journey Replay mode flying chronologically stop-by-stop with progressive route & city illumination, mini polaroid preview, and playback controls; (2) Adaptive portrait/landscape `PolaroidModal` photo frame preventing heavy cropping while keeping unopened gallery/map thumbnails uniform.

## Global Constraints

- Zero new npm runtime dependencies (reuse `calculateGreatCirclePoints` from `src/client/lib/flightArcs.ts` and existing Lucide icons).
- Unopened polaroid thumbnails in `PolaroidGalleryView.tsx` and `WorldMapView.tsx` markers must remain uniform `aspect-[4/3]` `object-cover`.
- Works in both Light and Dark themes using existing semantic CSS tokens (`--paper`, `--accent`, `--surface`, `.liquid-glass`, `.polaroid`).
- Works cleanly when `maplibregl.Map` is mocked in jsdom tests or falls back to the 2D SVG map when WebGL is unavailable.
- Do not break any of the existing 34 test suites (160 tests).

## Review Focus

1. **Multi-photo polaroid mixing portrait and landscape images:** Switching `photoIndex` inside `PolaroidModal` must re-adapt the frame to the newly active photo's cached aspect ratio instead of staying stuck on Photo 1's orientation.
2. **Same-coordinates or ultra-close consecutive stops in Replay:** Two photos taken at the exact same spot (`distanceKm === 0`) must not cause `NaN` in great-circle interpolation or stall `flyTo`, and must use a short hop timing rather than a slow intercontinental arc.
3. **Filter or tab change mid-replay:** Changing the active `footprints` filter or exiting replay must cancel all pending `requestAnimationFrame` / `setTimeout` timers and restore all lifetime/filtered map layers (`fog-mask`, `visited-cities`, `visited-countries`, `flight-arcs`, markers).
4. **Clicking the mini arrival card during replay:** Opening the full `PolaroidModal` from the replay arrival card must pause auto-advance so the camera does not fly away behind the open modal.
5. **Images with zero/unloaded dimensions (or SVG/broken URLs):** When `naturalWidth` or `naturalHeight` is `0`, `classifyPhotoAspectRatio` must safely fall back to default `4 / 3` landscape without `NaN` or `Infinity`.

---

### File Structure Overview

- **Create:** `src/client/lib/photoOrientation.ts` — Pure aspect-ratio classification & clamping math for adaptive Polaroid frames.
- **Modify:** `src/client/components/PolaroidModal.tsx` — Track per-photo natural dimensions on `<img>` load, resize card container (`max-w-sm` for portrait vs `max-w-md` for landscape/square), apply dynamic `aspectRatio`, and render blurred photo backdrop + `object-contain` for extreme aspect ratios (`< 0.68` or `> 1.85`).
- **Create:** `src/client/lib/journeyReplay.ts` — Chronological footprint sorting, distance-aware flight/dwell timing calculation, and progressive great-circle GeoJSON slicing (`0..1` segment interpolation).
- **Create:** `src/client/components/JourneyReplayOverlay.tsx` — Floating mini-polaroid arrival card + `.liquid-glass` playback control bar (Prev, Play/Pause/Restart, Next, progress scrubber, `1x`/`1.5x`/`2x` speed toggle, Exit).
- **Modify:** `src/client/components/WorldMapView.tsx` — Top-right `飛行回放` trigger button (`footprints.length >= 2`), `replay-route-glow` / `replay-route-line` / `replay-head-dot` MapLibre layers, flight + dwell playback loop, progressive reveal of cities/countries/fog/markers, and full restoration on exit.
- **Modify:** `src/client/App.tsx` — Track `isReplaying` from `WorldMapView` to hide the bottom floating dock/orb during replay so mobile viewports stay unobstructed.
- **Test:**
  - `tests/client/polaroid-orientation.test.tsx`
  - `tests/client/journey-replay-engine.test.ts`
  - `tests/client/journey-replay-overlay.test.tsx`
  - `tests/client/journey-replay-integration.test.tsx`

---

### Task 1: Adaptive Portrait & Landscape Photo Frame in `PolaroidModal`

**Files:**
- Create: `src/client/lib/photoOrientation.ts`
- Modify: `src/client/components/PolaroidModal.tsx`
- Test: `tests/client/polaroid-orientation.test.tsx`

**Interfaces:**
- Produces in `src/client/lib/photoOrientation.ts`:
  ```ts
  export type PhotoOrientation = 'portrait' | 'landscape' | 'square';

  export interface PhotoFrameMetrics {
    rawRatio: number;
    clampedRatio: number;
    orientation: PhotoOrientation;
    needsContainBackdrop: boolean;
  }

  export const MIN_POLAROID_RATIO = 0.68; // ~2:3 / 3:4.4 tall portrait floor
  export const MAX_POLAROID_RATIO = 1.85; // wide panorama ceiling
  export const DEFAULT_POLAROID_RATIO = 4 / 3;

  export function classifyPhotoAspectRatio(
    naturalWidth: number,
    naturalHeight: number
  ): PhotoFrameMetrics;
  ```

- [ ] **Step 1: Write failing tests in `tests/client/polaroid-orientation.test.tsx`**
  - Test `classifyPhotoAspectRatio`:
    - `960 × 1280` (3:4 portrait) → `orientation: 'portrait'`, `clampedRatio: 0.75`, `needsContainBackdrop: false`.
    - `1280 × 960` (4:3 landscape) → `orientation: 'landscape'`, `clampedRatio: 4/3`, `needsContainBackdrop: false`.
    - `1080 × 1080` (1:1 square) → `orientation: 'square'`, `clampedRatio: 1`, `needsContainBackdrop: false`.
    - `540 × 1280` (ultra-tall 9:21) → `orientation: 'portrait'`, `clampedRatio: 0.68`, `needsContainBackdrop: true`.
    - `0 × 0` (unloaded/fallback) → `orientation: 'landscape'`, `clampedRatio: 4/3`, `needsContainBackdrop: false`.
  - Test `PolaroidModal` DOM adaptation:
    - Render `PolaroidModal` with a 2-photo footprint (`p-portrait` and `p-landscape`).
    - Simulate `load` on `<img>` with `naturalWidth = 900, naturalHeight = 1200`: assert `[data-testid="polaroid-photo-frame"]` has `data-orientation="portrait"`, style `aspect-ratio` matching `0.75`, and outer container narrows to portrait width (`max-w-sm`).
    - Click `下一張照片`, simulate `load` with `naturalWidth = 1600, naturalHeight = 1000`: assert `[data-testid="polaroid-photo-frame"]` updates to `data-orientation="landscape"` and outer container expands to `max-w-md`.
    - Simulate `load` with extreme tall `naturalWidth = 500, naturalHeight = 1200`: assert main `<img>` switches from `object-cover` to `object-contain` and renders `[data-testid="polaroid-photo-backdrop"]`.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx vitest run tests/client/polaroid-orientation.test.tsx`
  - Expected: FAIL (`Failed to resolve import "../../src/client/lib/photoOrientation"`).

- [ ] **Step 3: Implement `src/client/lib/photoOrientation.ts` and update `src/client/components/PolaroidModal.tsx`**
  - In `photoOrientation.ts`:
    - If `!Number.isFinite(naturalWidth) || !Number.isFinite(naturalHeight) || naturalWidth <= 0 || naturalHeight <= 0`, return `{ rawRatio: 4/3, clampedRatio: 4/3, orientation: 'landscape', needsContainBackdrop: false }`.
    - `rawRatio = naturalWidth / naturalHeight`.
    - `orientation = rawRatio < 0.94 ? 'portrait' : rawRatio > 1.06 ? 'landscape' : 'square'`.
    - `clampedRatio = Math.max(MIN_POLAROID_RATIO, Math.min(MAX_POLAROID_RATIO, Number(rawRatio.toFixed(4))))`.
    - `needsContainBackdrop = rawRatio < MIN_POLAROID_RATIO - 0.02 || rawRatio > MAX_POLAROID_RATIO + 0.02`.
  - In `PolaroidModal.tsx`:
    - Maintain `photoMetricsMap: Record<string, PhotoFrameMetrics>` keyed by `photo.id || photo.url`.
    - For `currentPhoto`, resolve `metrics = (currentPhoto && photoMetricsMap[currentPhoto.id || currentPhoto.url]) ?? { rawRatio: 4/3, clampedRatio: 4/3, orientation: 'landscape', needsContainBackdrop: false }`.
    - Outer modal width wrapper: use `metrics.orientation === 'portrait' && !editing ? 'max-w-sm' : 'max-w-md'` with `transition-[max-width] duration-200`.
    - Photo frame container (`data-testid="polaroid-photo-frame"`, `data-orientation={metrics.orientation}`):
      - Replace hardcoded `aspect-[4/3]` with inline `style={{ aspectRatio: String(editing ? 4 / 3 : metrics.clampedRatio) }}` and `max-h-[58dvh]` (`max-h-52` when `editing` is true so edit fields remain visible).
      - When `metrics.needsContainBackdrop && !editing`, render an `aria-hidden="true"` `data-testid="polaroid-photo-backdrop"` blurred background `<img>` (`absolute inset-0 w-full h-full object-cover blur-xl scale-110 opacity-45`) behind the foreground `<img>` (`relative z-10 w-full h-full object-contain`); otherwise render the foreground `<img>` with `w-full h-full object-cover`.
      - In `<img onLoad={(e) => ...}>`, compute `classifyPhotoAspectRatio(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)` and store in `photoMetricsMap`.

- [ ] **Step 4: Run test to verify it passes**
  - Run: `npx vitest run tests/client/polaroid-orientation.test.tsx tests/client/polaroid-and-stats.test.tsx tests/client/marker-clusters.test.tsx`
  - Expected: PASS.

---

### Task 2: Journey Replay Pure Engine (`journeyReplay.ts`)

**Files:**
- Create: `src/client/lib/journeyReplay.ts`
- Test: `tests/client/journey-replay-engine.test.ts`

**Interfaces:**
- Consumes: `calculateGreatCirclePoints` from `src/client/lib/flightArcs.ts`; `Coordinates`, `Footprint` from `src/shared/types.ts`.
- Produces in `src/client/lib/journeyReplay.ts`:
  ```ts
  export type ReplaySpeed = 1 | 1.5 | 2;

  export interface ReplayStepTiming {
    distanceKm: number;
    targetZoom: number;
    curve: number;
    flightDurationMs: number;
    dwellDurationMs: number;
  }

  export function sortFootprintsChronologically(footprints: Footprint[]): Footprint[];
  export function computeStepDistanceKm(a: Coordinates, b: Coordinates): number;
  export function computeReplayStepTiming(
    from: Coordinates | null,
    to: Coordinates,
    speed: ReplaySpeed
  ): ReplayStepTiming;
  export function buildReplayRouteGeoJSON(
    stops: Footprint[],
    activeIndex: number,
    segmentProgress: number
  ): {
    route: GeoJSON.FeatureCollection;
    head: GeoJSON.FeatureCollection;
  };
  ```

- [ ] **Step 1: Write failing tests in `tests/client/journey-replay-engine.test.ts`**
  - `sortFootprintsChronologically`: sorts ascending by `visitedAt`, tie-breaks by `createdAt` then `id`, and filters out non-finite coordinates.
  - `computeReplayStepTiming`:
    - First stop (`from === null`) → `flightDurationMs` ~ `1100 / speed`, `targetZoom: 11.5`.
    - Same-spot stop (`distanceKm < 0.5`) → short `flightDurationMs <= 550`, high street zoom (`14.2`), `dwellDurationMs` scaled by `1 / speed`.
    - Long flight (`distanceKm > 500`) → parabolic `curve: 1.45`, regional arrival `targetZoom: 10.8`, longer `flightDurationMs` (`~1900 / speed`).
  - `buildReplayRouteGeoJSON`:
    - At `activeIndex === 0`, `route.features` is empty and `head` sits at `stops[0].coordinates`.
    - At `activeIndex === 1, segmentProgress === 0.5`, `route.features` has 1 partial `LineString` starting at `stops[0]` and ending midway along the great circle, and `head` matches the last point of that partial line.
    - At `activeIndex === 2, segmentProgress === 1`, `route.features` contains completed segment `0→1` and completed segment `1→2`, and handles identical `stops[1]` & `stops[2]` coordinates without `NaN`.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx vitest run tests/client/journey-replay-engine.test.ts`
  - Expected: FAIL (`Failed to resolve import "../../src/client/lib/journeyReplay"`).

- [ ] **Step 3: Implement `src/client/lib/journeyReplay.ts`**
  - Haversine distance in `computeStepDistanceKm`.
  - Distance tiers in `computeReplayStepTiming`:
    - `from === null`: `{ targetZoom: 11.5, curve: 1.25, flightDurationMs: Math.round(1100 / speed), dwellDurationMs: Math.round(2300 / speed) }`
    - `dist <= 0.5`: `{ targetZoom: 14.2, curve: 1.0, flightDurationMs: Math.round(480 / speed), dwellDurationMs: Math.round(2000 / speed) }`
    - `dist <= 25`: `{ targetZoom: 13.0, curve: 1.12, flightDurationMs: Math.round(1050 / speed), dwellDurationMs: Math.round(2200 / speed) }`
    - `dist <= 350`: `{ targetZoom: 11.6, curve: 1.28, flightDurationMs: Math.round(1500 / speed), dwellDurationMs: Math.round(2400 / speed) }`
    - `dist > 350`: `{ targetZoom: 10.8, curve: 1.45, flightDurationMs: Math.round(2000 / speed), dwellDurationMs: Math.round(2500 / speed) }`
  - In `buildReplayRouteGeoJSON`:
    - Completed segments `0 .. activeIndex - 2` use full `calculateGreatCirclePoints(a, b, dist > 150 ? 32 : 10)`.
    - Active segment `(activeIndex - 1) -> activeIndex` interpolates smoothly along the pre-sampled great-circle polyline according to `clampedProgress = Math.max(0, Math.min(1, segmentProgress))` (including fractional interpolation between adjacent sample vertices so 60fps flight motion is completely smooth).

- [ ] **Step 4: Run test to verify it passes**
  - Run: `npx vitest run tests/client/journey-replay-engine.test.ts`
  - Expected: PASS.

---

### Task 3: `JourneyReplayOverlay` HUD Component

**Files:**
- Create: `src/client/components/JourneyReplayOverlay.tsx`
- Test: `tests/client/journey-replay-overlay.test.tsx`

**Interfaces:**
- Consumes: `Footprint` from `src/shared/types.ts`; `ReplaySpeed` from `src/client/lib/journeyReplay.ts`.
- Produces in `src/client/components/JourneyReplayOverlay.tsx`:
  ```ts
  export interface JourneyReplayOverlayProps {
    stops: Footprint[];
    currentIndex: number;
    isPlaying: boolean;
    isFinished: boolean;
    speed: ReplaySpeed;
    onTogglePlay: () => void;
    onPrev: () => void;
    onNext: () => void;
    onSeek: (index: number) => void;
    onCycleSpeed: () => void;
    onInspectStop: (footprint: Footprint) => void;
    onExit: () => void;
  }

  export function JourneyReplayOverlay(props: JourneyReplayOverlayProps): React.ReactElement;
  ```

- [ ] **Step 1: Write failing tests in `tests/client/journey-replay-overlay.test.tsx`**
  - Renders current stop title, date, city/country, weather badge, and `2 / 4` step counter.
  - Clicking pause/play calls `onTogglePlay`; when `isFinished` is true, primary button shows `重播` (`aria-label="重新播放旅程"`) and calls `onTogglePlay`.
  - Clicking `上一站` / `下一站` calls `onPrev` / `onNext`; clicking speed button (`1x`) calls `onCycleSpeed`; clicking `結束回放` or pressing `Escape` calls `onExit`.
  - Clicking the floating mini-polaroid arrival card (`data-testid="replay-arrival-card"`) calls `onInspectStop(stops[currentIndex])`.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx vitest run tests/client/journey-replay-overlay.test.tsx`
  - Expected: FAIL (`Failed to resolve import "../../src/client/components/JourneyReplayOverlay"`).

- [ ] **Step 3: Implement `src/client/components/JourneyReplayOverlay.tsx`**
  - Bottom-centered responsive overlay (`absolute inset-x-3 bottom-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:bottom-5 z-30 flex flex-col items-center gap-2.5 pointer-events-none`) so users can still drag/rotate the map around it.
  - **Mini Polaroid Arrival Card** (`pointer-events-auto`, `.polaroid`, subtle `-0.8deg` tilt with smooth keyframe pop-in on `currentStop.id` change):
    - Left `w-16 h-16` rounded-xs thumbnail (or `<Tent>` placeholder), right metadata column (`第 X / N 站 · YYYY-MM-DD`, bold title, `城市 · 國家`, optional weather pill, 1-line truncated note), subtle `"點擊查看拍立得"` hint.
  - **Liquid-Glass Transport Bar** (`pointer-events-auto`, `.liquid-glass rounded-full px-3 py-2 flex items-center gap-2`):
    - `上一站` (`SkipBack`, disabled at index 0), `暫停回放` / `繼續回放` / `重新播放旅程` (`Pause` / `Play` / `RotateCcw` in `.btn-primary w-9 h-9`), `下一站` (`SkipForward`, disabled at last stop), clickable progress track (`range` / segmented progress bar), speed pill (`1x` / `1.5x` / `2x`), and `結束飛行回放` (`X`).

- [ ] **Step 4: Run test to verify it passes**
  - Run: `npx vitest run tests/client/journey-replay-overlay.test.tsx`
  - Expected: PASS.

---

### Task 4: Map & App Integration for Journey Replay

**Files:**
- Modify: `src/client/components/WorldMapView.tsx`
- Modify: `src/client/App.tsx`
- Test: `tests/client/journey-replay-integration.test.tsx`

**Interfaces:**
- Consumes: Tasks 2 & 3 exports (`sortFootprintsChronologically`, `computeReplayStepTiming`, `buildReplayRouteGeoJSON`, `ReplaySpeed`, `JourneyReplayOverlay`).
- Produces on `WorldMapViewProps`:
  ```ts
  onReplayActiveChange?: (active: boolean) => void;
  ```

- [ ] **Step 1: Write failing integration tests in `tests/client/journey-replay-integration.test.tsx`**
  - With `< 2` footprints, `WorldMapView` does NOT render the `飛行回放` button.
  - With `>= 2` footprints (unsorted input dates `2025-11-10`, `2024-03-05`, `2026-01-20`), `WorldMapView` renders `aria-label="開始旅程飛行回放"`.
  - Clicking `開始旅程飛行回放`:
    - Invokes `onReplayActiveChange(true)` and starts at the earliest footprint (`2024-03-05`, counter `1 / 3`).
    - Clicking `下一站` advances immediately to `2025-11-10` (`2 / 3`).
    - Clicking the mini arrival card pauses playback and invokes `onSelectFootprint` with the active stop's footprint.
    - Clicking `結束飛行回放` closes the overlay and invokes `onReplayActiveChange(false)`.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx vitest run tests/client/journey-replay-integration.test.tsx`
  - Expected: FAIL (`Unable to find an accessible element with the role "button" and name /開始旅程飛行回放/i`).

- [ ] **Step 3: Integrate Replay into `WorldMapView.tsx` and `App.tsx`**
  - In `WorldMapView.tsx`:
    - Render the top-right `開始旅程飛行回放` button (with `<Play>` icon, `text-accent`) whenever `!replayActive && footprints.length >= 2` in BOTH WebGL mode and 2D SVG fallback mode (placed in the top-right control column so it works even when WebGL is unavailable).
    - Add MapLibre sources `replay-route` and `replay-head` plus layers `replay-route-glow` (blurred warm orange glow), `replay-route-line` (crisp `#f97316` / `#fbbf24` flight line), and `replay-head-dot` (glowing aircraft/pulse dot at the leading tip).
    - Derive `effectiveFootprints = replayActive ? replayStops.slice(0, replayIndex + 1) : footprints` so `visited-cities`, `visited-countries`, `fog-mask`, and polaroid markers progressively unlock stop-by-stop during replay (while hiding static `flight-arcs-line` during replay so only the progressive replay flight line draws).
    - Drive playback phases:
      1. `'flying'`: call `map.flyTo({ center, zoom: timing.targetZoom, curve: timing.curve, duration: timing.flightDurationMs })` and animate `segmentProgress` `0 -> 1` via `requestAnimationFrame` over `timing.flightDurationMs`.
      2. `'dwelling'`: hold at destination for `timing.dwellDurationMs`, then advance `replayIndex + 1` (or set `replayFinished = true` at the final stop).
    - Pause automatically when `onInspectStop` opens `PolaroidModal`; cancel and exit cleanly if the `footprints` prop identity/ids change due to filter switching or unmount.
  - In `App.tsx`:
    - Add `const [isMapReplaying, setIsMapReplaying] = useState(false)` (reset to `false` when switching `activeTab !== 'world'`).
    - Pass `onReplayActiveChange={setIsMapReplaying}` to `WorldMapView`.
    - Hide the bottom floating tab dock & `+` orb while `isMapReplaying && activeTab === 'world'` so the Replay HUD has full breathing room on mobile and desktop.

- [ ] **Step 4: Run full verification suite**
  - Run: `npm run typecheck; npm test; npm run build`
  - Expected: `tsc --noEmit` exits 0, all 38 test suites pass, `vite build` succeeds.
