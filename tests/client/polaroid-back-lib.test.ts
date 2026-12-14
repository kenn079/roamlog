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
  resolvePolaroidBackSurface,
  MARKER_COLORS,
  MARKER_WIDTH_PRESETS,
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

  it('resolves back surface color matching front polaroid preset and auto-inverts default marker color (black on light, white on dark)', () => {
    const classicLight = resolvePolaroidBackSurface('classic', 'light');
    expect(classicLight.backgroundColor).toBe('#ffffff');
    expect(classicLight.isDark).toBe(false);
    expect(classicLight.defaultMarkerColor).toBe('#262320');

    const classicDark = resolvePolaroidBackSurface('classic', 'dark');
    expect(classicDark.backgroundColor).toBe('#182238');
    expect(classicDark.isDark).toBe(true);
    expect(classicDark.defaultMarkerColor).toBe('#f8fafc');

    const xmasHatLight = resolvePolaroidBackSurface('xmas-hat', 'light');
    expect(xmasHatLight.backgroundColor).toBe('#b64c40');
    expect(xmasHatLight.isDark).toBe(true);
    expect(xmasHatLight.defaultMarkerColor).toBe('#f8fafc');

    // xmas-sleigh is dark in light theme and light cream in dark theme
    const sleighLight = resolvePolaroidBackSurface('xmas-sleigh', 'light');
    expect(sleighLight.backgroundColor).toBe('#27354b');
    expect(sleighLight.isDark).toBe(true);
    expect(sleighLight.defaultMarkerColor).toBe('#f8fafc');

    const sleighDark = resolvePolaroidBackSurface('xmas-sleigh', 'dark');
    expect(sleighDark.backgroundColor).toBe('#f3ede0');
    expect(sleighDark.isDark).toBe(false);
    expect(sleighDark.defaultMarkerColor).toBe('#262320');

    const hpExpressLight = resolvePolaroidBackSurface('hp-express', 'light');
    expect(hpExpressLight.backgroundColor).toBe('#f3e8db');
    expect(hpExpressLight.isDark).toBe(false);
    expect(hpExpressLight.defaultMarkerColor).toBe('#262320');

    const pokeMoonLight = resolvePolaroidBackSurface('poke-moon', 'light');
    expect(pokeMoonLight.backgroundColor).toBe('#21293c');
    expect(pokeMoonLight.isDark).toBe(true);
    expect(pokeMoonLight.defaultMarkerColor).toBe('#f8fafc');

    expect(MARKER_COLORS).toContain('#262320');
    expect(MARKER_COLORS).toContain('#f8fafc');
    expect(MARKER_WIDTH_PRESETS.map((p) => p.id)).toEqual(['fine', 'medium', 'bold']);
  });
});
