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
});
