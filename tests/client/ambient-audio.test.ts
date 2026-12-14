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

  it('validates safe base64 audio data URLs including browser MIME parameters with spaces and quotes', () => {
    expect(isSafeAudioDataUrl('data:audio/webm;codecs=opus;base64,GkXfo59ChoEB')).toBe(true);
    expect(isSafeAudioDataUrl('data:audio/mp4;base64,AAAAIGZ0eXA=')).toBe(true);
    expect(isSafeAudioDataUrl('data:audio/ogg; codecs=opus;base64,GkXfo59ChoEB')).toBe(true);
    expect(isSafeAudioDataUrl('data:audio/mp4; codecs="mp4a.40.2";base64,AAAAIGZ0eXA=')).toBe(true);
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
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob(['tiny'], { type: 'audio/webm' }) });
        this.onstop?.();
      }
    }
    (globalThis as any).MediaRecorder = FakeMediaRecorder;

    expect(selectSupportedAudioMimeType()).toBe('audio/webm;codecs=opus');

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
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({
          data: new Blob([new Uint8Array([1, 2, 3, 4])], { type: this.mimeType }),
        });
        this.onstop?.();
      }
    }
    (globalThis as any).MediaRecorder = FakeMediaRecorder;

    let completed: any = null;
    const onAutoComplete = vi.fn((audio) => {
      completed = audio;
    });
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

  it('suppresses onAutoComplete when cancel() is called while async stop/encoding is already in flight', async () => {
    const stopTrack = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: stopTrack }] }),
      },
    });

    const stopHolder: { trigger?: () => void } = {};
    class SlowStopRecorder {
      static isTypeSupported = () => true;
      state = 'inactive';
      mimeType = 'audio/webm';
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm' }) });
        stopHolder.trigger = () => this.onstop?.();
      }
    }
    (globalThis as any).MediaRecorder = SlowStopRecorder;

    const onAutoComplete = vi.fn();
    const session = await startAmbientRecording({ onAutoComplete });
    expect(session).not.toBeNull();

    // Reach 5.0s auto-stop while MediaRecorder.onstop has not fired yet
    vi.advanceTimersByTime(5010);
    // Cancel mid-flight (e.g. user switches cards before onstop finishes)
    session!.cancel();
    stopHolder.trigger?.();
    await vi.advanceTimersByTimeAsync(50);

    expect(onAutoComplete).not.toHaveBeenCalled();
    expect(stopTrack).toHaveBeenCalled();
  });
});
