import type { PolaroidAmbientAudio } from '../../shared/types';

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
  stopAndSave: () => Promise<PolaroidAmbientAudio | null>;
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

const PREFERRED_AUDIO_MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/mp4',
  'audio/webm',
  'audio/ogg;codecs=opus',
] as const;

export function selectSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  if (typeof MediaRecorder.isTypeSupported !== 'function') return '';
  for (const mime of PREFERRED_AUDIO_MIME_TYPES) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    } catch {
      // ignore unsupported check errors
    }
  }
  return '';
}

export function isSafeAudioDataUrl(dataUrl: string): boolean {
  if (!dataUrl || typeof dataUrl !== 'string') return false;
  return /^data:audio\/(webm|mp4|ogg|mpeg|wav|aac|x-m4a)(;\s*[a-z0-9-]+=(?:[a-z0-9._-]+|"[a-z0-9._-]+"))*;base64,[a-z0-9+/=\s]+$/i.test(
    dataUrl.trim()
  );
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function blobToAudioDataUrl(blob: Blob, fallbackMime: string): Promise<string> {
  const mime = (blob.type || fallbackMime || 'audio/webm').trim();
  if (typeof blob.arrayBuffer === 'function') {
    const buffer = await blob.arrayBuffer();
    const b64 = uint8ArrayToBase64(new Uint8Array(buffer));
    return `data:${mime};base64,${b64}`;
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to encode audio blob'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

function stopStreamTracks(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  try {
    for (const track of stream.getTracks()) {
      try {
        track.stop();
      } catch {
        // ignore track stop error
      }
    }
  } catch {
    // ignore getTracks error
  }
}

export async function startAmbientRecording(
  options: StartAmbientRecordingOptions = {}
): Promise<ActiveAmbientRecording | null> {
  const { onProgress, onAutoComplete, onError } = options;

  const hasGetUserMedia =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices) &&
    typeof navigator.mediaDevices.getUserMedia === 'function';

  if (!hasGetUserMedia || typeof MediaRecorder === 'undefined') {
    onError?.('unsupported', '目前瀏覽器環境不支援錄音功能');
    return null;
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: false,
        noiseSuppression: false,
      },
    });
  } catch {
    onError?.('permission-denied', '無法存取麥克風，請允許麥克風權限後再長按錄音');
    return null;
  }

  const preferredMime = selectSupportedAudioMimeType();
  let recorder: MediaRecorder;
  try {
    const recorderOpts: MediaRecorderOptions = {
      audioBitsPerSecond: AMBIENT_AUDIO_BITS_PER_SECOND,
    };
    if (preferredMime) {
      recorderOpts.mimeType = preferredMime;
    }
    recorder = new MediaRecorder(stream, recorderOpts);
  } catch {
    try {
      recorder = new MediaRecorder(stream);
    } catch {
      stopStreamTracks(stream);
      onError?.('recorder-failed', '錄音元件初始化失敗，請稍後再試');
      return null;
    }
  }

  const chunks: Blob[] = [];
  const startedAtMs = Date.now();
  let settled = false;
  let aborted = false;
  let finalizePromise: Promise<PolaroidAmbientAudio | null> | null = null;
  let progressInterval: ReturnType<typeof setInterval> | null = null;
  let autoStopTimeout: ReturnType<typeof setTimeout> | null = null;

  const clearTimers = () => {
    if (progressInterval !== null) {
      clearInterval(progressInterval);
      progressInterval = null;
    }
    if (autoStopTimeout !== null) {
      clearTimeout(autoStopTimeout);
      autoStopTimeout = null;
    }
  };

  recorder.ondataavailable = (ev: BlobEvent) => {
    if (ev?.data && ev.data.size > 0) {
      chunks.push(ev.data);
    }
  };

  const finalize = (mode: 'save' | 'cancel'): Promise<PolaroidAmbientAudio | null> => {
    if (mode === 'cancel') {
      aborted = true;
      clearTimers();
      stopStreamTracks(stream);
    }
    if (finalizePromise) {
      return mode === 'cancel' ? Promise.resolve(null) : finalizePromise;
    }
    settled = true;
    clearTimers();

    const elapsedSec = Math.min(MAX_AMBIENT_DURATION_SEC, Math.max(0, (Date.now() - startedAtMs) / 1000));

    finalizePromise = new Promise<PolaroidAmbientAudio | null>((resolve) => {
      const finish = async () => {
        stopStreamTracks(stream);
        if (mode === 'cancel' || aborted) {
          resolve(null);
          return;
        }
        if (elapsedSec < MIN_AMBIENT_DURATION_SEC) {
          resolve(null);
          return;
        }
        if (chunks.length === 0) {
          onError?.('recorder-failed', '未擷取到環境音訊，請再長按一次');
          resolve(null);
          return;
        }
        try {
          const resolvedMime = recorder.mimeType || preferredMime || chunks[0]?.type || 'audio/webm';
          const mergedBlob = new Blob(chunks, { type: resolvedMime });
          const dataUrl = await blobToAudioDataUrl(mergedBlob, resolvedMime);
          if (aborted) {
            resolve(null);
            return;
          }
          if (!isSafeAudioDataUrl(dataUrl)) {
            onError?.('recorder-failed', '音訊格式不相容，請再試一次');
            resolve(null);
            return;
          }
          if (dataUrl.length > MAX_AMBIENT_DATA_URL_BYTES) {
            onError?.('too-large', '音訊檔案過大，請縮短錄音時間後重試');
            resolve(null);
            return;
          }
          const durationSec = Number(
            Math.min(MAX_AMBIENT_DURATION_SEC, Math.max(MIN_AMBIENT_DURATION_SEC, elapsedSec)).toFixed(1)
          );
          resolve({
            dataUrl,
            mimeType: resolvedMime,
            durationSec,
            recordedAt: new Date().toISOString(),
          });
        } catch {
          if (!aborted) {
            onError?.('recorder-failed', '音訊儲存失敗，請重試');
          }
          resolve(null);
        }
      };

      recorder.onstop = () => {
        void finish();
      };

      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          void finish();
        }
      } else {
        void finish();
      }
    });

    return finalizePromise;
  };

  try {
    recorder.start();
  } catch {
    stopStreamTracks(stream);
    onError?.('recorder-failed', '無法啟動麥克風錄音');
    return null;
  }

  progressInterval = setInterval(() => {
    if (settled || aborted) return;
    const elapsed = Math.min(MAX_AMBIENT_DURATION_SEC, (Date.now() - startedAtMs) / 1000);
    onProgress?.(elapsed);
  }, 50);

  autoStopTimeout = setTimeout(() => {
    if (settled || aborted) return;
    onProgress?.(MAX_AMBIENT_DURATION_SEC);
    void finalize('save').then((audio) => {
      if (audio && !aborted) {
        onAutoComplete?.(audio);
      }
    });
  }, MAX_AMBIENT_DURATION_SEC * 1000);

  return {
    stopAndSave: () => finalize('save'),
    cancel: () => {
      void finalize('cancel');
    },
  };
}

export function playAmbientAudio(
  dataUrl: string,
  callbacks?: { onEnded?: () => void; onError?: () => void }
): ActiveAmbientPlayback | null {
  if (!isSafeAudioDataUrl(dataUrl) || typeof Audio === 'undefined') {
    callbacks?.onError?.();
    return null;
  }

  let audio: HTMLAudioElement;
  try {
    audio = new Audio(dataUrl);
  } catch {
    callbacks?.onError?.();
    return null;
  }

  let stopped = false;
  audio.onended = () => {
    if (!stopped) callbacks?.onEnded?.();
  };
  audio.onerror = () => {
    if (!stopped) callbacks?.onError?.();
  };

  try {
    const playResult = audio.play();
    if (playResult && typeof playResult.catch === 'function') {
      playResult.catch(() => {
        if (!stopped) callbacks?.onError?.();
      });
    }
  } catch {
    callbacks?.onError?.();
    return null;
  }

  return {
    stop: () => {
      stopped = true;
      audio.onended = null;
      audio.onerror = null;
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch {
        // ignore pause errors
      }
    },
  };
}
