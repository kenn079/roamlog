# RoamLog Comprehensive Upgrade Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans and superpowers:test-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade RoamLog across type safety, badge accuracy, bidirectional cloud sync, IndexedDB static storage, server security/indexing, full CRUD editing/reordering UI, trail management, map auto-focus, and Vite bundle splitting.

**Architecture:** Preserve the dual-mode client/server architecture (`src/server` Express + SQLite and `src/client/lib/api.ts` static browser fallback) while introducing IndexedDB persistence for static mode, timestamp-aware deep reconciliation in `syncEngine.ts`, sanitized photo uploads + schema migrations in `src/server`, and cohesive camp-themed inline editing/management controls in React components.

**Tech Stack:** TypeScript 5.7, React 18, Tailwind CSS v4, MapLibre GL 5, Firebase Auth/Firestore 13, Express 4, Node SQLite (`node:sqlite`), Vite 6, Vitest 3 + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-04-comprehensive-upgrade-design.md`

## Global Constraints
- Traditional Chinese (`zh-Hant`) UI copy matching the existing warm Yuru-Camp journal aesthetic.
- Zero regressions across all existing 28 test files; `npx tsc --noEmit`, `npx vitest run`, and `npm run build` must exit 0.
- Backward-compatible with existing SQLite `data/` databases, `localStorage` static stores, and `index.html` GitHub Pages entry loader.

## Review Focus
1. Legacy backups/records missing `updatedAt` or `wishes` / `trails` arrays must merge and import without crashing or losing data.
2. Filtering footprints in `App.tsx` must filter the map & Polaroid grid without shrinking lifetime badge counts in `StampCabinetModal`.
3. Deleting a trip, trip stop, or trail must record tombstones so cloud sync does not resurrect deleted items.
4. Uploading malicious `data:image/svg+xml;base64,...` or non-image data URLs to `/api/photos` must return HTTP 400 instead of writing executable files to `/uploads`.
5. Non-WebGL / jsdom environments must render `WorldMapView` cleanly without throwing unhandled Canvas exceptions.

---

### Task 1: Type System Cleanup & Accurate Lifetime Badge Evaluation
**Files:**
- Modify: `src/shared/types.ts`, `src/client/lib/badges.ts`, `src/client/lib/googleDrive.ts`, `src/client/components/TripsView.tsx`, `src/client/App.tsx`, `package.json`
- Test: `tests/client/badges.test.ts`, `tests/client/illumination-mode.test.tsx`, `tests/client/reviewer-fixes.test.ts`, `tests/client/syncEngine.test.ts`, `tests/client/firebaseSync.test.ts`

- [ ] **Step 1:** Add failing tests in `tests/client/badges.test.ts` verifying `evaluateBadges` unlocks `b-wish-fulfilled` when `fulfilledFootprintId` is non-null, and in `tests/client/stamp-cabinet-ui.test.tsx` (or `badges.test.ts`) for lifetime wish/footprint evaluation.
- [ ] **Step 2:** Run `npx vitest run tests/client/badges.test.ts` and verify RED failure.
- [ ] **Step 3:** Update `src/shared/types.ts` (`updatedAt?: string` on `Footprint`, `Wish`, `Trip`, `Companion`; expand `Trail['source']` to include `'timeline_json'`), fix `badges.ts` (`Boolean(w.fulfilledFootprintId || (w as { fulfilled?: boolean }).fulfilled)`), separate `allFootprints` / `allWishes` in `App.tsx`, fix all 13 `tsc --noEmit` errors, and add `"typecheck": "tsc --noEmit"` to `package.json`.
- [ ] **Step 4:** Run `npx tsc --noEmit` and `npx vitest run` and verify GREEN.

### Task 2: Deep Bidirectional Sync & Tombstone Propagation
**Files:**
- Modify: `src/client/lib/syncEngine.ts`, `src/client/App.tsx`, `src/client/components/TripsView.tsx`
- Test: `tests/client/syncEngine.test.ts`

- [ ] **Step 1:** Add failing tests in `tests/client/syncEngine.test.ts` for note/rating edits triggering `localChanged`/`remoteChanged`, `updatedAt` conflict resolution, deep merging `TripDay.items` across two devices on the same day, and filtering tombstoned `Trip` / `TripItem` / `Trail` IDs.
- [ ] **Step 2:** Run `npx vitest run tests/client/syncEngine.test.ts` and verify RED failure.
- [ ] **Step 3:** Upgrade `syncEngine.ts` (`serializeForDiff`, `mergeFootprints`, `mergeWishes`, `mergeTrips`, `mergeCompanions`, `mergeTrails`) and wire tombstone recording + cloud sync triggers in `App.tsx` for trips, trip items, footprint/wish edits, and trails.
- [ ] **Step 4:** Run `npx vitest run tests/client/syncEngine.test.ts` and `npx tsc --noEmit` and verify GREEN.

### Task 3: IndexedDB Static Storage Migration & Server Security/Indexing
**Files:**
- Create: `src/client/lib/localStore.ts`
- Modify: `src/client/lib/api.ts`, `src/server/app.ts`, `src/server/repository.ts`
- Test: `tests/client/localStore.test.ts`, `tests/server/app.test.ts`, `tests/server/repository.test.ts`

- [ ] **Step 1:** Write failing tests in `tests/client/localStore.test.ts` (migrates legacy `roamlog_static_store_v1` from `localStorage` into IndexedDB/async store and persists updates with `updatedAt`) and `tests/server/app.test.ts` (rejects `data:image/svg+xml;base64,...` with 400 on `POST /api/photos` and persists `updatedAt` on `PATCH /api/footprints/:id`).
- [ ] **Step 2:** Run those tests and verify RED failure.
- [ ] **Step 3:** Implement `localStore.ts` + wire into `api.ts`, add MIME whitelist validation in `src/server/app.ts`, and add `updated_at` column migration + SQLite indexes + WAL mode in `src/server/repository.ts`.
- [ ] **Step 4:** Run `npx vitest run` and `npx tsc --noEmit` and verify GREEN.

### Task 4: Polaroid & Wish Editing, Trail Manager, Delete Guards, and Gallery Search/Sort
**Files:**
- Modify: `src/client/components/PolaroidModal.tsx`, `src/client/components/WishCardModal.tsx`, `src/client/components/TimelineImportModal.tsx`, `src/client/components/WorldMapView.tsx`, `src/client/App.tsx`
- Test: `tests/client/polaroid-and-stats.test.tsx`, `tests/client/wishes.test.tsx`, `tests/client/timeline-import-ui.test.tsx`

- [ ] **Step 1:** Write failing UI tests for editing a footprint in `PolaroidModal` (plus two-step delete confirmation), editing a wish in `WishCardModal`, managing/deleting imported trails in `TimelineImportModal`, and searching/sorting Polaroid cards in `WorldMapView`.
- [ ] **Step 2:** Run the targeted UI tests and verify RED failure.
- [ ] **Step 3:** Implement inline edit modes, keyboard shortcuts, two-step delete confirmations, trail list/delete controls, and Polaroid search/sort bar.
- [ ] **Step 4:** Run `npx vitest run` and `npx tsc --noEmit` and verify GREEN.

### Task 5: Map Route Auto-Focus, WebGL Guard & Trip Editing/Reordering
**Files:**
- Modify: `src/client/components/WorldMapView.tsx`, `src/client/components/TripsView.tsx`
- Test: `tests/client/illumination-mode.test.tsx`, `tests/client/trips-view.test.tsx`

- [ ] **Step 1:** Write failing tests in `tests/client/trips-view.test.tsx` (editing trip metadata/status and reordering trip items up/down) and `tests/client/illumination-mode.test.tsx` (graceful WebGL fallback without Canvas errors).
- [ ] **Step 2:** Run those tests and verify RED failure.
- [ ] **Step 3:** Implement `isWebGLSupported()` precheck, `fitBounds`/`flyTo` on `routeCoordinates`, map reset/locate control in `WorldMapView.tsx`, and trip header editing + stop up/down reordering + two-step delete confirmation in `TripsView.tsx`.
- [ ] **Step 4:** Run `npx vitest run` and `npx tsc --noEmit` and verify GREEN.

### Task 6: Build Chunk Optimization, Static Cache Sync & Independent Code Review
**Files:**
- Modify: `vite.config.ts`, `index.html`

- [ ] **Step 1:** Configure vendor `manualChunks` in `vite.config.ts` while preserving `assets/app.js` entry and `assets/index.css`, update cache version query in `index.html`, and run `npm run build`.
- [ ] **Step 2:** Run full verification (`npx tsc --noEmit`, `npx vitest run`, `npm run build`) and dispatch independent code-reviewer subagent; address any Critical/Important findings via TDD.
