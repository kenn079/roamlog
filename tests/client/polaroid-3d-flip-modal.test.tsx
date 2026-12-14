// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { PolaroidModal } from '../../src/client/components/PolaroidModal';
import type { Footprint } from '../../src/shared/types';

function makeFp(
  id = 'fp-1',
  title = '七里濱日落',
  extensions: Record<string, unknown> = {}
): Footprint {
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
  const OriginalPointerEvent = globalThis.PointerEvent;

  beforeEach(() => {
    vi.useFakeTimers();
    if (typeof globalThis.PointerEvent === 'undefined') {
      (globalThis as any).PointerEvent = MouseEvent;
    }
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete (globalThis as any).MediaRecorder;
    if (OriginalPointerEvent === undefined) {
      delete (globalThis as any).PointerEvent;
    } else {
      globalThis.PointerEvent = OriginalPointerEvent;
    }
  });

  it('flips 180deg to back via horizontal drag or button, and locks flip while editing front', () => {
    render(
      <PolaroidModal footprint={makeFp()} onClose={() => {}} onDelete={() => {}} onUpdate={vi.fn()} />
    );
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
    render(
      <PolaroidModal footprint={makeFp()} onClose={() => {}} onDelete={() => {}} onUpdate={onUpdate} />
    );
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

    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(onUpdate).toHaveBeenCalledWith(
      'fp-1',
      expect.objectContaining({
        extensions: expect.objectContaining({
          polaroidBack: expect.objectContaining({
            strokes: [
              expect.objectContaining({
                color: '#262320',
                path: expect.stringMatching(/^M\d+\.\d{4},\d+\.\d{4} L\d+\.\d{4},\d+\.\d{4}$/),
              }),
            ],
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
      start() {
        this.state = 'recording';
      }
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

    render(
      <PolaroidModal
        footprint={fpWithAudio}
        onClose={() => {}}
        onDelete={() => {}}
        onUpdate={onUpdate}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: '翻到背面' }));

    const backFace = screen.getByTestId('polaroid-back-face');
    fireEvent.doubleClick(backFace);
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('ambient-sound-ripple')).toBeInTheDocument();

    // Dragging >15px within 150ms cancels hold and flips back to front instead of recording
    fireEvent.pointerDown(backFace, { pointerId: 2, clientX: 220, clientY: 200 });
    act(() => {
      vi.advanceTimersByTime(120);
    });
    fireEvent.pointerMove(backFace, { pointerId: 2, clientX: 120, clientY: 202 });
    fireEvent.pointerUp(backFace, { pointerId: 2, clientX: 120, clientY: 202 });
    expect(screen.queryByTestId('ambient-record-overlay')).not.toBeInTheDocument();
    expect(screen.getByTestId('polaroid-3d-rotator')).toHaveAttribute('data-face', 'front');

    // Flip back and hold stationary to record
    fireEvent.click(screen.getByRole('button', { name: '翻到背面' }));
    fireEvent.pointerDown(backFace, { pointerId: 3, clientX: 150, clientY: 200 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(420);
    });
    expect(screen.getByTestId('ambient-record-overlay')).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });
    await act(async () => {
      fireEvent.pointerUp(backFace, { pointerId: 3, clientX: 150, clientY: 200 });
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(onUpdate).toHaveBeenCalledWith(
      'fp-audio',
      expect.objectContaining({ extensions: expect.any(Object) })
    );
  });

  it('shows inline error hint without calling window.alert when microphone permission is denied', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    (globalThis as any).MediaRecorder = class {};
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError')),
      },
    });

    render(
      <PolaroidModal footprint={makeFp()} onClose={() => {}} onDelete={() => {}} onUpdate={vi.fn()} />
    );
    fireEvent.click(screen.getByRole('button', { name: '翻到背面' }));
    const backFace = screen.getByTestId('polaroid-back-face');
    fireEvent.pointerDown(backFace, { pointerId: 4, clientX: 150, clientY: 200 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(420);
    });

    expect(alertSpy).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent(/麥克風/);
  });

  it('flushes pending stroke edits to the original footprint ID and resets to front when switching stacked cards', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      clearRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      stroke: vi.fn(),
    } as any);
    const stack = [makeFp('fp-a', '第一張'), makeFp('fp-b', '第二張')];
    const onUpdate = vi.fn();

    render(
      <PolaroidModal
        footprint={stack[0]}
        stack={stack}
        onClose={() => {}}
        onDelete={() => {}}
        onUpdate={onUpdate}
      />
    );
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

  it('preserves sequential back edits (stroke + immediate delete audio) even before parent props refresh', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      clearRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      stroke: vi.fn(),
    } as any);

    const onUpdate = vi.fn();
    const fpWithAudio = makeFp('fp-seq', '連續編輯', {
      polaroidStyle: 'classic',
      polaroidBack: {
        strokes: [],
        ambientAudio: {
          dataUrl: 'data:audio/webm;base64,CQgH',
          mimeType: 'audio/webm',
          durationSec: 2.5,
          recordedAt: '2026-12-14T09:00:00.000Z',
        },
        updatedAt: '2026-12-14T09:00:00.000Z',
      },
    });

    render(
      <PolaroidModal footprint={fpWithAudio} onClose={() => {}} onDelete={() => {}} onUpdate={onUpdate} />
    );
    fireEvent.click(screen.getByRole('button', { name: '翻到背面' }));
    fireEvent.click(screen.getByRole('button', { name: '拔開馬克筆' }));

    const canvas = screen.getByTestId('polaroid-marker-canvas');
    fireEvent.pointerDown(canvas, { pointerId: 1, clientX: 60, clientY: 80 });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 160, clientY: 120 });
    fireEvent.pointerUp(canvas, { pointerId: 1, clientX: 160, clientY: 120 });

    // Cap pen (flushes stroke commit #1) and immediately delete audio before parent prop refreshes
    fireEvent.click(screen.getByRole('button', { name: '蓋上筆蓋' }));
    fireEvent.click(screen.getByRole('button', { name: '刪除環境音' }));

    expect(onUpdate).toHaveBeenCalledTimes(2);
    const secondPatch = onUpdate.mock.calls[1][1];
    expect(secondPatch.extensions.polaroidStyle).toBe('classic');
    expect(secondPatch.extensions.polaroidBack.ambientAudio).toBeNull();
    expect(secondPatch.extensions.polaroidBack.strokes).toHaveLength(1);
  });

  it('does not bleed card A async audio recording onto card B when switching stack cards mid-encoding', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) },
    });
    const stopHolder: { release?: () => void } = {};
    class DeferredRecorder {
      static isTypeSupported = () => true;
      state = 'inactive';
      mimeType = 'audio/webm';
      ondataavailable: any = null;
      onstop: any = null;
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob([new Uint8Array([5, 6, 7])], { type: 'audio/webm' }) });
        stopHolder.release = () => this.onstop?.();
      }
    }
    (globalThis as any).MediaRecorder = DeferredRecorder;

    const stack = [makeFp('fp-rec-a', '卡片A'), makeFp('fp-rec-b', '卡片B')];
    const onUpdate = vi.fn();
    render(
      <PolaroidModal
        footprint={stack[0]}
        stack={stack}
        onClose={() => {}}
        onDelete={() => {}}
        onUpdate={onUpdate}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: '翻到背面' }));
    const backFace = screen.getByTestId('polaroid-back-face');
    fireEvent.pointerDown(backFace, { pointerId: 1, clientX: 150, clientY: 200 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(420);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(900);
    });
    // Release pointer on card A, starting async stopAndSave
    fireEvent.pointerUp(backFace, { pointerId: 1, clientX: 150, clientY: 200 });
    // Immediately switch to card B before card A's recorder finishes onstop/encoding
    fireEvent.click(screen.getByRole('button', { name: /^下一張拍立得$/ }));
    // Now finish card A's encoding
    await act(async () => {
      stopHolder.release?.();
      await vi.advanceTimersByTimeAsync(50);
    });

    // Card A's audio saved to fp-rec-a, but card B must NOT display card A's audio badge!
    expect(onUpdate).toHaveBeenCalledWith('fp-rec-a', expect.any(Object));
    expect(screen.queryByTestId('ambient-audio-badge')).not.toBeInTheDocument();
  });

  it('completes 3D flip on off-card backdrop release without closing modal, enforces pan-y, and disables pointer-events on hidden face', () => {
    const onClose = vi.fn();
    const { container } = render(
      <PolaroidModal footprint={makeFp()} onClose={onClose} onDelete={() => {}} onUpdate={vi.fn()} />
    );

    const backdrop = container.firstElementChild as HTMLElement;
    const rotator = screen.getByTestId('polaroid-3d-rotator');
    const frontCard = screen.getByTestId('polaroid-modal-card');
    const backFace = screen.getByTestId('polaroid-back-face');

    expect(rotator.style.touchAction).toBe('pan-y');
    expect(backFace.className).toContain('pointer-events-none');
    expect(frontCard.className).not.toContain('pointer-events-none');

    // Drag starts on card, moves past edge, and releases on window/backdrop followed by backdrop click
    fireEvent.pointerDown(frontCard, { pointerId: 7, clientX: 280, clientY: 160 });
    fireEvent.pointerMove(window, { pointerId: 7, clientX: 120, clientY: 162 });
    fireEvent.pointerUp(window, { pointerId: 7, clientX: 120, clientY: 162 });
    fireEvent.click(backdrop);

    expect(onClose).not.toHaveBeenCalled();
    expect(rotator).toHaveAttribute('data-face', 'back');
    expect(frontCard.className).toContain('pointer-events-none');
    expect(backFace.className).not.toContain('pointer-events-none');
  });

  it('does not re-open closed PolaroidModal in App when flushed stroke save resolves asynchronously after close', async () => {
    vi.useRealTimers();
    if (!window.URL.createObjectURL) {
      window.URL.createObjectURL = () => 'blob:mock';
    }
    const { api } = await import('../../src/client/lib/api');
    const fp = makeFp('fp-app-close', '鎌倉海岸');

    let resolveUpdate!: (val: Footprint) => void;
    const deferredUpdate = new Promise<Footprint>((resolve) => {
      resolveUpdate = resolve;
    });

    vi.spyOn(api, 'getStats').mockResolvedValue({
      countryCount: 1,
      cityCount: 1,
      visitedCountryCodes: ['JP'],
      years: ['2026'],
    });
    vi.spyOn(api, 'listCompanions').mockResolvedValue([]);
    vi.spyOn(api, 'listFootprints').mockResolvedValue([fp]);
    vi.spyOn(api, 'listTrips').mockResolvedValue([]);
    vi.spyOn(api, 'listWishes').mockResolvedValue([]);
    vi.spyOn(api, 'getWishStats').mockResolvedValue({ totalCount: 0, unfulfilledCount: 0 });
    vi.spyOn(api, 'updateFootprint').mockReturnValue(deferredUpdate);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      clearRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      stroke: vi.fn(),
    } as any);

    const { App } = await import('../../src/client/App');
    render(<App />);

    // Open Polaroid tab and open the PolaroidModal
    fireEvent.click(await screen.findByRole('button', { name: /拍立得/ }));
    fireEvent.click(await screen.findByText('鎌倉海岸'));
    expect(await screen.findByTestId('polaroid-3d-rotator')).toBeInTheDocument();

    // Flip to back, uncap marker, draw one stroke, then immediately close modal
    fireEvent.click(screen.getByRole('button', { name: '翻到背面' }));
    fireEvent.click(screen.getByRole('button', { name: '拔開馬克筆' }));
    const canvas = screen.getByTestId('polaroid-marker-canvas');
    fireEvent.pointerDown(canvas, { pointerId: 1, clientX: 60, clientY: 70 });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 130, clientY: 95 });
    fireEvent.pointerUp(canvas, { pointerId: 1, clientX: 130, clientY: 95 });

    fireEvent.click(screen.getByRole('button', { name: '關閉卡片' }));
    expect(screen.queryByTestId('polaroid-3d-rotator')).not.toBeInTheDocument();

    // Now resolve the flushed async updateFootprint
    await act(async () => {
      resolveUpdate({ ...fp, updatedAt: '2026-12-14T10:00:00.000Z' });
      await deferredUpdate;
    });

    // Modal MUST remain closed!
    expect(screen.queryByTestId('polaroid-3d-rotator')).not.toBeInTheDocument();
  });

  it('matches back color to dark theme classic polaroid, defaults marker ink to white, allows changing color & thickness, and omits all instructional copy', () => {
    document.documentElement.dataset.theme = 'dark';
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      clearRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      stroke: vi.fn(),
    } as any);

    const onUpdate = vi.fn();
    try {
      render(
        <PolaroidModal footprint={makeFp()} onClose={() => {}} onDelete={() => {}} onUpdate={onUpdate} />
      );
      fireEvent.click(screen.getByRole('button', { name: '翻到背面' }));

      const backFace = screen.getByTestId('polaroid-back-face');
      expect(backFace).toHaveAttribute('data-back-theme', 'dark');
      expect(backFace).toHaveAttribute('data-back-bg', '#182238');

      // Zero instructional text on the card back
      expect(backFace.textContent).not.toContain('長按背面');
      expect(backFace.textContent).not.toContain('雙擊播放');
      expect(backFace.textContent).not.toContain('滑動翻回正面');
      expect(backFace.textContent).not.toContain('長按重錄');

      // Uncap marker on dark classic card -> stroke #1 defaults to white (#f8fafc) with medium width (0.014)
      fireEvent.click(screen.getByRole('button', { name: '拔開馬克筆' }));
      const canvas = screen.getByTestId('polaroid-marker-canvas');
      fireEvent.pointerDown(canvas, { pointerId: 1, clientX: 50, clientY: 60 });
      fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 110, clientY: 80 });
      fireEvent.pointerUp(canvas, { pointerId: 1, clientX: 110, clientY: 80 });

      // Change color to red & brush thickness to bold (0.024), draw stroke #2
      fireEvent.click(screen.getByRole('button', { name: '復古紅馬克筆' }));
      fireEvent.click(screen.getByRole('button', { name: '粗筆頭' }));
      fireEvent.pointerDown(canvas, { pointerId: 2, clientX: 120, clientY: 140 });
      fireEvent.pointerMove(canvas, { pointerId: 2, clientX: 190, clientY: 170 });
      fireEvent.pointerUp(canvas, { pointerId: 2, clientX: 190, clientY: 170 });

      act(() => {
        vi.advanceTimersByTime(400);
      });

      const savedStrokes = onUpdate.mock.calls[0][1].extensions.polaroidBack.strokes;
      expect(savedStrokes).toHaveLength(2);
      expect(savedStrokes[0]).toMatchObject({ color: '#f8fafc', widthRatio: 0.014 });
      expect(savedStrokes[1]).toMatchObject({ color: '#c93b2b', widthRatio: 0.024 });
    } finally {
      document.documentElement.dataset.theme = 'light';
    }
  });
});
