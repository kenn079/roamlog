import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Mic, PenTool, RotateCw, Trash2, Undo2, Volume2, X } from 'lucide-react';
import type {
  Coordinates,
  PolaroidAmbientAudio,
  PolaroidBackExtension,
  PolaroidMarkerColor,
  PolaroidMarkerStroke,
} from '../../shared/types';
import type { PolaroidPresetId } from '../lib/polaroidStyles';
import type { Theme } from '../lib/theme';
import {
  appendStrokeWithCap,
  DEFAULT_MARKER_WIDTH_RATIO,
  encodeNormalizedStrokePath,
  MARKER_COLORS,
  MARKER_WIDTH_PRESETS,
  renderMarkerStrokes,
  resolvePolaroidBackSurface,
  type NormalizedPoint,
} from '../lib/polaroidBack';
import {
  MAX_AMBIENT_DURATION_SEC,
  playAmbientAudio,
  startAmbientRecording,
  type ActiveAmbientPlayback,
  type ActiveAmbientRecording,
} from '../lib/ambientAudio';

const HOLD_TO_RECORD_DELAY_MS = 380;
const HOLD_CANCEL_MOVE_PX = 10;
const STROKE_COMMIT_DEBOUNCE_MS = 350;
const PROGRESS_RING_RADIUS = 36;
const PROGRESS_RING_CIRCUMFERENCE = 2 * Math.PI * PROGRESS_RING_RADIUS;

const INK_LABELS: Record<PolaroidMarkerColor, string> = {
  '#262320': '炭黑馬克筆',
  '#f8fafc': '純白馬克筆',
  '#c93b2b': '復古紅馬克筆',
  '#264b82': '靛藍馬克筆',
  '#e5a93c': '暖金馬克筆',
  '#2f855a': '松木綠馬克筆',
};

function readDocumentTheme(): Theme {
  if (typeof document === 'undefined') return 'light';
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

export interface PolaroidBackFaceProps {
  footprintId: string;
  polaroidStyle: PolaroidPresetId;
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
  onRecordingChange?: (recording: boolean) => void;
  sheenOpacity: number;
}

export function PolaroidBackFace({
  footprintId,
  polaroidStyle,
  visitedAt,
  coordinates,
  backData,
  isVisible,
  markerActive,
  onToggleMarker,
  onFlipToFront,
  onCommitBackPatch,
  onRecordingChange,
  sheenOpacity,
}: PolaroidBackFaceProps): React.ReactElement {
  const [appTheme, setAppTheme] = useState<Theme>(readDocumentTheme);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    setAppTheme(readDocumentTheme());
    if (typeof MutationObserver === 'undefined') return;
    const observer = new MutationObserver(() => {
      setAppTheme(readDocumentTheme());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, []);

  const surface = useMemo(
    () => resolvePolaroidBackSurface(polaroidStyle, appTheme),
    [polaroidStyle, appTheme]
  );

  const [localStrokes, setLocalStrokes] = useState<PolaroidMarkerStroke[]>(backData.strokes);
  const [localAudio, setLocalAudio] = useState<PolaroidAmbientAudio | null>(backData.ambientAudio);
  const [canRestoreCleared, setCanRestoreCleared] = useState(false);
  const [selectedColor, setSelectedColor] = useState<PolaroidMarkerColor>(
    surface.defaultMarkerColor
  );
  const [selectedWidthRatio, setSelectedWidthRatio] = useState<number>(DEFAULT_MARKER_WIDTH_RATIO);
  const [isRecording, setIsRecording] = useState(false);
  const [recordElapsedSec, setRecordElapsedSec] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [rippleKey, setRippleKey] = useState(0);
  const [showRipple, setShowRipple] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Sync default marker ink color (black on light, white on dark) whenever the card/style/theme changes
  useEffect(() => {
    setSelectedColor(surface.defaultMarkerColor);
  }, [footprintId, surface.defaultMarkerColor]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({
    width: 660,
    height: 860,
  });

  const activeDraftPointsRef = useRef<NormalizedPoint[] | null>(null);
  const pendingCommitRef = useRef<{
    footprintId: string;
    strokes: PolaroidMarkerStroke[];
  } | null>(null);
  const commitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCommitRef = useRef(onCommitBackPatch);
  onCommitRef.current = onCommitBackPatch;
  const currentFootprintIdRef = useRef(footprintId);
  currentFootprintIdRef.current = footprintId;

  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdOriginRef = useRef<{ x: number; y: number } | null>(null);
  const recordingSessionRef = useRef<ActiveAmbientRecording | null>(null);
  const recordingStartingRef = useRef(false);
  const recordingCancelledBeforeStartRef = useRef(false);
  const playbackRef = useRef<ActiveAmbientPlayback | null>(null);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rippleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTouchTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const lastTouchDoubleTapAtRef = useRef<number>(0);
  const clearedBackupRef = useRef<PolaroidMarkerStroke[] | null>(null);

  const flushPendingStrokes = useCallback(() => {
    if (commitTimerRef.current !== null) {
      clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }
    const pending = pendingCommitRef.current;
    if (pending) {
      pendingCommitRef.current = null;
      onCommitRef.current(pending.footprintId, { strokes: pending.strokes });
    }
  }, []);

  const scheduleStrokeCommit = useCallback((targetId: string, strokes: PolaroidMarkerStroke[]) => {
    pendingCommitRef.current = { footprintId: targetId, strokes };
    if (commitTimerRef.current !== null) {
      clearTimeout(commitTimerRef.current);
    }
    commitTimerRef.current = setTimeout(() => {
      commitTimerRef.current = null;
      const pending = pendingCommitRef.current;
      if (pending) {
        pendingCommitRef.current = null;
        onCommitRef.current(pending.footprintId, { strokes: pending.strokes });
      }
    }, STROKE_COMMIT_DEBOUNCE_MS);
  }, []);

  const showTransientStatus = useCallback((msg: string) => {
    setStatusMessage(msg);
    if (statusTimerRef.current !== null) {
      clearTimeout(statusTimerRef.current);
    }
    statusTimerRef.current = setTimeout(() => {
      statusTimerRef.current = null;
      setStatusMessage(null);
    }, 3500);
  }, []);

  const stopPlayback = useCallback(() => {
    if (playbackRef.current) {
      playbackRef.current.stop();
      playbackRef.current = null;
    }
    setIsPlaying(false);
  }, []);

  const cancelHoldAndRecording = useCallback(() => {
    if (holdTimerRef.current !== null) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    holdOriginRef.current = null;
    if (recordingStartingRef.current) {
      recordingCancelledBeforeStartRef.current = true;
    }
    if (recordingSessionRef.current) {
      recordingSessionRef.current.cancel();
      recordingSessionRef.current = null;
    }
    setIsRecording(false);
    setRecordElapsedSec(0);
    onRecordingChange?.(false);
  }, [onRecordingChange]);

  // Flush pending strokes to the previous footprint when switching footprintId or unmounting
  useEffect(() => {
    setLocalStrokes(backData.strokes);
    setLocalAudio(backData.ambientAudio);
    activeDraftPointsRef.current = null;
    clearedBackupRef.current = null;
    setCanRestoreCleared(false);
    return () => {
      flushPendingStrokes();
      cancelHoldAndRecording();
      stopPlayback();
    };
  }, [footprintId, flushPendingStrokes, cancelHoldAndRecording, stopPlayback]);

  // Keep synced when external props update for the same footprint
  useEffect(() => {
    if (!pendingCommitRef.current && !activeDraftPointsRef.current) {
      setLocalStrokes(backData.strokes);
    }
    setLocalAudio(backData.ambientAudio);
  }, [backData.updatedAt, backData.strokes, backData.ambientAudio]);

  // Flush strokes when capping marker pen; stop audio/recording when flipping away or uncapping pen
  useEffect(() => {
    if (!markerActive) {
      flushPendingStrokes();
    } else {
      cancelHoldAndRecording();
      stopPlayback();
    }
  }, [markerActive, flushPendingStrokes, cancelHoldAndRecording, stopPlayback]);

  useEffect(() => {
    if (!isVisible) {
      flushPendingStrokes();
      cancelHoldAndRecording();
      stopPlayback();
    }
  }, [isVisible, flushPendingStrokes, cancelHoldAndRecording, stopPlayback]);

  useEffect(() => {
    return () => {
      if (statusTimerRef.current !== null) clearTimeout(statusTimerRef.current);
      if (rippleTimerRef.current !== null) clearTimeout(rippleTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
        const w = Math.round(rect.width * dpr);
        const h = Math.round(rect.height * dpr);
        setCanvasSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
      }
    };

    updateSize();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateSize);
      observer.observe(el);
      return () => observer.disconnect();
    }
    return undefined;
  }, []);

  const redrawCanvas = useCallback((strokesToDraw: PolaroidMarkerStroke[]) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      return;
    }
    if (!ctx) return;
    renderMarkerStrokes(ctx, canvas.width, canvas.height, strokesToDraw);
  }, []);

  useEffect(() => {
    if (!isVisible && localStrokes.length === 0) return;
    redrawCanvas(localStrokes);
  }, [isVisible, localStrokes, canvasSize, redrawCanvas]);

  const toNormalizedPoint = useCallback((clientX: number, clientY: number): NormalizedPoint => {
    const canvas = canvasRef.current;
    const rect = canvas?.getBoundingClientRect();
    const width = rect && rect.width > 0 ? rect.width : 330;
    const height = rect && rect.height > 0 ? rect.height : 430;
    const left = rect ? rect.left : 0;
    const top = rect ? rect.top : 0;
    return {
      x: Math.min(1, Math.max(0, (clientX - left) / width)),
      y: Math.min(1, Math.max(0, (clientY - top) / height)),
    };
  }, []);

  function handleCanvasPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!markerActive) return;
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // ignore synthetic jsdom pointer capture errors
    }
    const pt = toNormalizedPoint(e.clientX, e.clientY);
    activeDraftPointsRef.current = [pt];
    const draftPath = encodeNormalizedStrokePath([pt]);
    if (draftPath) {
      redrawCanvas([
        ...localStrokes,
        { color: selectedColor, widthRatio: selectedWidthRatio, path: draftPath },
      ]);
    }
  }

  function handleCanvasPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!markerActive || !activeDraftPointsRef.current) return;
    e.stopPropagation();
    const pt = toNormalizedPoint(e.clientX, e.clientY);
    activeDraftPointsRef.current.push(pt);
    const draftPath = encodeNormalizedStrokePath(activeDraftPointsRef.current);
    if (draftPath) {
      redrawCanvas([
        ...localStrokes,
        { color: selectedColor, widthRatio: selectedWidthRatio, path: draftPath },
      ]);
    }
  }

  function finishCanvasStroke(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!markerActive || !activeDraftPointsRef.current) return;
    e.stopPropagation();
    const points = activeDraftPointsRef.current;
    activeDraftPointsRef.current = null;
    const path = encodeNormalizedStrokePath(points);
    if (!path) {
      redrawCanvas(localStrokes);
      return;
    }
    const nextStrokes = appendStrokeWithCap(localStrokes, {
      color: selectedColor,
      widthRatio: selectedWidthRatio,
      path,
    });
    clearedBackupRef.current = null;
    setCanRestoreCleared(false);
    setLocalStrokes(nextStrokes);
    scheduleStrokeCommit(footprintId, nextStrokes);
  }

  function handleUndoStroke(e: React.MouseEvent) {
    e.stopPropagation();
    if (localStrokes.length === 0) {
      if (clearedBackupRef.current && clearedBackupRef.current.length > 0) {
        const restored = clearedBackupRef.current;
        clearedBackupRef.current = null;
        setCanRestoreCleared(false);
        setLocalStrokes(restored);
        scheduleStrokeCommit(footprintId, restored);
      }
      return;
    }
    const nextStrokes = localStrokes.slice(0, -1);
    setLocalStrokes(nextStrokes);
    scheduleStrokeCommit(footprintId, nextStrokes);
  }

  function handleClearStrokes(e: React.MouseEvent) {
    e.stopPropagation();
    if (localStrokes.length === 0) return;
    clearedBackupRef.current = localStrokes;
    setCanRestoreCleared(true);
    setLocalStrokes([]);
    scheduleStrokeCommit(footprintId, []);
  }

  const triggerPlayback = useCallback(() => {
    if (!isVisible || markerActive || isRecording || !localAudio) return;
    stopPlayback();

    setRippleKey((k) => k + 1);
    setShowRipple(true);
    if (rippleTimerRef.current !== null) clearTimeout(rippleTimerRef.current);
    rippleTimerRef.current = setTimeout(() => {
      rippleTimerRef.current = null;
      setShowRipple(false);
    }, 1200);

    setIsPlaying(true);
    const handle = playAmbientAudio(localAudio.dataUrl, {
      onEnded: () => {
        playbackRef.current = null;
        setIsPlaying(false);
      },
      onError: () => {
        playbackRef.current = null;
        setIsPlaying(false);
        showTransientStatus('無法播放環境音');
      },
    });
    if (!handle) {
      setIsPlaying(false);
      return;
    }
    playbackRef.current = handle;
  }, [isVisible, markerActive, isRecording, localAudio, stopPlayback, showTransientStatus]);

  function beginHoldRecording(targetFpId: string) {
    if (recordingStartingRef.current || recordingSessionRef.current) return;
    stopPlayback();
    recordingStartingRef.current = true;
    recordingCancelledBeforeStartRef.current = false;

    void startAmbientRecording({
      onProgress: (elapsedSec) => {
        setRecordElapsedSec(elapsedSec);
      },
      onAutoComplete: (audio) => {
        recordingSessionRef.current = null;
        if (currentFootprintIdRef.current === targetFpId) {
          setIsRecording(false);
          setRecordElapsedSec(0);
          onRecordingChange?.(false);
          setLocalAudio(audio);
        }
        onCommitRef.current(targetFpId, { ambientAudio: audio });
      },
      onError: (_code, messageZh) => {
        recordingSessionRef.current = null;
        if (currentFootprintIdRef.current === targetFpId) {
          setIsRecording(false);
          setRecordElapsedSec(0);
          onRecordingChange?.(false);
          showTransientStatus(messageZh);
        }
      },
    }).then((session) => {
      recordingStartingRef.current = false;
      if (!session) return;
      if (recordingCancelledBeforeStartRef.current || currentFootprintIdRef.current !== targetFpId) {
        session.cancel();
        return;
      }
      recordingSessionRef.current = session;
      setIsRecording(true);
      setRecordElapsedSec(0);
      onRecordingChange?.(true);
    });
  }

  function handleBackPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!isVisible || markerActive) return;
    if ((e.target as HTMLElement | null)?.closest('button')) return;

    holdOriginRef.current = { x: e.clientX, y: e.clientY };
    if (holdTimerRef.current !== null) clearTimeout(holdTimerRef.current);
    const capturedFpId = footprintId;
    holdTimerRef.current = setTimeout(() => {
      holdTimerRef.current = null;
      if (holdOriginRef.current) {
        beginHoldRecording(capturedFpId);
      }
    }, HOLD_TO_RECORD_DELAY_MS);
  }

  function handleBackPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!holdOriginRef.current) return;
    const dist = Math.hypot(
      e.clientX - holdOriginRef.current.x,
      e.clientY - holdOriginRef.current.y
    );
    if (dist >= HOLD_CANCEL_MOVE_PX) {
      holdOriginRef.current = null;
      if (holdTimerRef.current !== null) {
        clearTimeout(holdTimerRef.current);
        holdTimerRef.current = null;
      }
    }
  }

  function handleBackPointerRelease() {
    if (holdTimerRef.current !== null) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    holdOriginRef.current = null;

    if (recordingStartingRef.current) {
      recordingCancelledBeforeStartRef.current = true;
      return;
    }

    const activeSession = recordingSessionRef.current;
    if (activeSession) {
      recordingSessionRef.current = null;
      setIsRecording(false);
      setRecordElapsedSec(0);
      onRecordingChange?.(false);
      const capturedFpId = footprintId;
      void activeSession.stopAndSave().then((saved) => {
        if (saved) {
          if (currentFootprintIdRef.current === capturedFpId) {
            setLocalAudio(saved);
          }
          onCommitRef.current(capturedFpId, { ambientAudio: saved });
        }
      });
    }
  }

  const releaseRef = useRef(handleBackPointerRelease);
  releaseRef.current = handleBackPointerRelease;
  useEffect(() => {
    if (!isRecording) return;
    const onWinUp = () => releaseRef.current();
    window.addEventListener('pointerup', onWinUp);
    window.addEventListener('pointercancel', onWinUp);
    return () => {
      window.removeEventListener('pointerup', onWinUp);
      window.removeEventListener('pointercancel', onWinUp);
    };
  }, [isRecording]);

  function handleBackTouchEnd(e: React.TouchEvent<HTMLDivElement>) {
    if (!isVisible || markerActive || isRecording) return;
    if ((e.target as HTMLElement | null)?.closest('button, [data-testid="ambient-audio-badge"]')) return;
    const touch = e.changedTouches[0];
    if (!touch) return;
    const now = Date.now();
    const prev = lastTouchTapRef.current;
    if (
      prev &&
      now - prev.time < 300 &&
      Math.hypot(touch.clientX - prev.x, touch.clientY - prev.y) < 28
    ) {
      lastTouchTapRef.current = null;
      lastTouchDoubleTapAtRef.current = now;
      triggerPlayback();
    } else {
      lastTouchTapRef.current = { time: now, x: touch.clientX, y: touch.clientY };
    }
  }

  function handleDeleteAudio(e: React.MouseEvent) {
    e.stopPropagation();
    stopPlayback();
    setLocalAudio(null);
    onCommitBackPatch(footprintId, { ambientAudio: null });
  }

  const progressRatio = Math.min(1, Math.max(0, recordElapsedSec / MAX_AMBIENT_DURATION_SEC));
  const strokeDashoffset = PROGRESS_RING_CIRCUMFERENCE * (1 - progressRatio);
  const formattedDate = (visitedAt || '').slice(0, 10).replace(/-/g, '.');
  const latLabel = `${Math.abs(coordinates.lat).toFixed(3)}°${coordinates.lat >= 0 ? 'N' : 'S'}`;

  return (
    <div
      ref={containerRef}
      data-testid="polaroid-back-face"
      data-marker-active={markerActive ? 'true' : 'false'}
      data-back-theme={surface.isDark ? 'dark' : 'light'}
      data-back-bg={surface.backgroundColor}
      onPointerDown={handleBackPointerDown}
      onPointerMove={handleBackPointerMove}
      onPointerUp={handleBackPointerRelease}
      onPointerCancel={handleBackPointerRelease}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement | null)?.closest('button, [data-testid="ambient-audio-badge"]')) {
          return;
        }
        if (Date.now() - lastTouchDoubleTapAtRef.current < 450) {
          return;
        }
        triggerPlayback();
      }}
      onContextMenu={(e) => e.preventDefault()}
      onTouchEnd={handleBackTouchEnd}
      style={{
        transform: 'rotateY(180deg)',
        backfaceVisibility: 'hidden',
        WebkitBackfaceVisibility: 'hidden',
        WebkitTouchCallout: 'none',
        backgroundColor: surface.backgroundColor,
        backgroundImage: `radial-gradient(${surface.grainColor} 1px, transparent 0), ${surface.gradientOverlay}`,
        backgroundSize: '10px 10px, 100% 100%',
        borderColor: surface.borderColor,
        color: surface.textColor,
      }}
      className={`absolute inset-0 z-10 w-full h-full rounded-sm border shadow-xl overflow-hidden flex flex-col justify-between select-none ${
        !isVisible
          ? 'pointer-events-none'
          : markerActive
            ? 'cursor-crosshair'
            : 'cursor-grab active:cursor-grabbing'
      }`}
    >
      {/* Dynamic 3D Paper Sheen */}
      <div
        aria-hidden="true"
        style={{
          opacity: sheenOpacity,
          background:
            'linear-gradient(105deg, transparent 20%, rgba(255,255,255,0.3) 48%, transparent 64%)',
        }}
        className="pointer-events-none absolute inset-0 z-30 transition-opacity duration-200"
      />

      {/* Blank Marker Canvas (Strictly zero placeholder text drawn on canvas) */}
      <canvas
        ref={canvasRef}
        data-testid="polaroid-marker-canvas"
        width={canvasSize.width}
        height={canvasSize.height}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={finishCanvasStroke}
        onPointerCancel={finishCanvasStroke}
        style={{ touchAction: markerActive && isVisible ? 'none' : 'auto' }}
        className={`absolute inset-0 w-full h-full z-10 ${
          markerActive && isVisible ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
      />

      {/* Top Controls Bar (Minimal — zero instructional text) */}
      <div className="relative z-20 p-3 flex items-center justify-between gap-2 pointer-events-none">
        {localAudio ? (
          <div
            data-testid="ambient-audio-badge"
            role="button"
            tabIndex={isVisible ? 0 : -1}
            aria-label={isPlaying ? '停止播放環境音' : '播放環境音'}
            title={isPlaying ? '點擊停止播放' : '點擊播放環境音'}
            onClick={(e) => {
              e.stopPropagation();
              if (isRecording) return;
              if (isPlaying) {
                stopPlayback();
              } else {
                triggerPlayback();
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                if (isRecording) return;
                if (isPlaying) stopPlayback();
                else triggerPlayback();
              }
            }}
            className={`${isVisible ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'} inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold tabular-nums transition-all ${
              isPlaying
                ? 'bg-[#f2722b] text-white shadow-sm ring-4 ring-[#f2722b]/25'
                : surface.isDark
                  ? 'bg-white/14 text-white/92 hover:bg-white/22 backdrop-blur-xs'
                  : 'bg-[#f2722b]/14 text-[#b84c12] hover:bg-[#f2722b]/22'
            }`}
          >
            <Volume2 className={`w-3.5 h-3.5 shrink-0 ${isPlaying ? 'animate-pulse' : ''}`} />
            <span>{localAudio.durationSec.toFixed(1)}s</span>
            {!isRecording && (
              <button
                type="button"
                aria-label="刪除環境音"
                title="刪除環境音"
                onClick={handleDeleteAudio}
                className={`ml-0.5 p-0.5 rounded-full transition cursor-pointer ${
                  isPlaying || surface.isDark
                    ? 'hover:bg-white/25 text-white/85 hover:text-white'
                    : 'hover:bg-[#2f2a24]/15 text-[#7d7264] hover:text-[#2f2a24]'
                }`}
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        ) : (
          <div />
        )}

        <div
          className={`${isVisible ? 'pointer-events-auto' : 'pointer-events-none'} flex items-center gap-1.5 shrink-0`}
        >
          <button
            type="button"
            aria-label={markerActive ? '蓋上筆蓋' : '拔開馬克筆'}
            title={markerActive ? '蓋上筆蓋' : '拔開馬克筆'}
            onClick={(e) => {
              e.stopPropagation();
              onToggleMarker(!markerActive);
            }}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition cursor-pointer shadow-xs ${
              markerActive
                ? surface.isDark
                  ? 'bg-white text-[#182238] border-white'
                  : 'bg-[#2f2a24] text-[#faf6ed] border-[#2f2a24]'
                : surface.isDark
                  ? 'bg-white/14 text-white border-white/20 hover:bg-white/22 backdrop-blur-xs'
                  : 'bg-white/85 text-[#2f2a24] border-[#2f2a24]/15 hover:bg-white'
            }`}
          >
            <PenTool className="w-3 h-3" />
            <span>{markerActive ? '蓋上筆蓋' : '馬克筆'}</span>
          </button>

          <button
            type="button"
            aria-label="翻回正面"
            title="翻回正面"
            onClick={(e) => {
              e.stopPropagation();
              onFlipToFront();
            }}
            className={`p-1.5 rounded-full border transition cursor-pointer shadow-xs ${
              surface.isDark
                ? 'bg-white/14 hover:bg-white/22 text-white/90 border-white/20 backdrop-blur-xs'
                : 'bg-white/80 hover:bg-white text-[#5c5347] hover:text-[#2f2a24] border-[#2f2a24]/12'
            }`}
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Double-Tap Sound Ripple */}
      {showRipple && (
        <div
          key={rippleKey}
          data-testid="ambient-sound-ripple"
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20"
        >
          <span className="block w-16 h-16 rounded-full border-2 border-[#f2722b]/75 animate-ping" />
        </div>
      )}

      {/* Press-and-Hold 5s Recording Progress Ring (Minimal — zero instructional copy) */}
      {isRecording && (
        <div
          data-testid="ambient-record-overlay"
          style={{
            backgroundColor: surface.isDark
              ? 'rgba(14, 19, 31, 0.72)'
              : 'rgba(255, 255, 255, 0.76)',
          }}
          className="pointer-events-none absolute inset-0 z-25 flex flex-col items-center justify-center backdrop-blur-[2px]"
        >
          <div className="relative flex items-center justify-center">
            <svg width="88" height="88" viewBox="0 0 88 88" aria-hidden="true">
              <circle
                cx="44"
                cy="44"
                r={PROGRESS_RING_RADIUS}
                fill="none"
                stroke={surface.isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(47, 42, 36, 0.12)'}
                strokeWidth="6"
              />
              <circle
                cx="44"
                cy="44"
                r={PROGRESS_RING_RADIUS}
                fill="none"
                stroke="#f2722b"
                strokeWidth="6"
                strokeLinecap="round"
                strokeDasharray={PROGRESS_RING_CIRCUMFERENCE}
                strokeDashoffset={strokeDashoffset}
                transform="rotate(-90 44 44)"
              />
            </svg>
            <Mic className="w-6 h-6 text-[#f2722b] absolute animate-pulse" />
          </div>
          <div
            className={`mt-2.5 text-sm font-bold tabular-nums ${
              surface.isDark ? 'text-white' : 'text-[#c95112]'
            }`}
          >
            {recordElapsedSec.toFixed(1)} / {MAX_AMBIENT_DURATION_SEC.toFixed(1)}s
          </div>
        </div>
      )}

      {/* Inline Permission / Error Status */}
      {statusMessage && (
        <div
          role="status"
          className="relative z-25 mx-auto mb-2 px-3 py-1 rounded-full bg-[#2f2a24]/88 text-[#faf6ed] text-[11px] font-medium shadow-md"
        >
          {statusMessage}
        </div>
      )}

      {/* Bottom Area: Color + Thickness Marker Palette (Marker Mode) OR Subtle Date/Coord Stamp */}
      {markerActive ? (
        <div
          onClick={(e) => e.stopPropagation()}
          className={`relative z-20 mx-auto mb-3 max-w-[94%] flex flex-col items-center gap-1.5 px-3 py-2 rounded-2xl border shadow-md backdrop-blur-md ${
            surface.isDark
              ? 'bg-[#101828]/88 border-white/18 text-white'
              : 'bg-white/92 border-[#2f2a24]/14 text-[#2f2a24]'
          }`}
        >
          {/* Row 1: Ink Colors */}
          <div className="flex items-center gap-2">
            {MARKER_COLORS.map((color) => {
              const active = selectedColor === color;
              const isWhiteSwatch = color === '#f8fafc';
              return (
                <button
                  key={color}
                  type="button"
                  aria-label={INK_LABELS[color]}
                  title={INK_LABELS[color]}
                  onClick={() => setSelectedColor(color)}
                  style={{ backgroundColor: color }}
                  className={`w-5 h-5 rounded-full transition-transform cursor-pointer ${
                    isWhiteSwatch ? 'border border-[#2f2a24]/30' : ''
                  } ${active ? 'scale-120 ring-2 ring-offset-1 ring-[#f2722b]' : 'hover:scale-110'}`}
                />
              );
            })}
          </div>

          {/* Row 2: Brush Thickness + Undo / Clear */}
          <div className="flex items-center gap-1.5">
            <div className="inline-flex items-center gap-1">
              {MARKER_WIDTH_PRESETS.map((preset) => {
                const active = selectedWidthRatio === preset.widthRatio;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-label={preset.label}
                    title={preset.label}
                    onClick={() => setSelectedWidthRatio(preset.widthRatio)}
                    className={`w-6 h-6 rounded-full inline-flex items-center justify-center transition cursor-pointer ${
                      active
                        ? surface.isDark
                          ? 'bg-white/22 ring-1 ring-[#f2722b]'
                          : 'bg-[#f2722b]/15 ring-1 ring-[#f2722b]'
                        : surface.isDark
                          ? 'hover:bg-white/12'
                          : 'hover:bg-[#2f2a24]/8'
                    }`}
                  >
                    <span
                      style={{
                        width: `${preset.dotPx}px`,
                        height: `${preset.dotPx}px`,
                        backgroundColor: selectedColor,
                        border:
                          selectedColor === '#f8fafc'
                            ? '1px solid rgba(47,42,36,0.35)'
                            : surface.isDark && selectedColor === '#262320'
                              ? '1px solid rgba(255,255,255,0.45)'
                              : undefined,
                      }}
                      className="block rounded-full"
                    />
                  </button>
                );
              })}
            </div>

            <div
              className={`w-px h-4 mx-0.5 ${
                surface.isDark ? 'bg-white/20' : 'bg-[#2f2a24]/15'
              }`}
            />

            <button
              type="button"
              aria-label="復原上一筆"
              onClick={handleUndoStroke}
              disabled={localStrokes.length === 0 && !canRestoreCleared}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold disabled:opacity-35 transition cursor-pointer ${
                surface.isDark
                  ? 'bg-white/12 hover:bg-white/20 text-white'
                  : 'bg-[#2f2a24]/8 hover:bg-[#2f2a24]/14 text-[#4a4238]'
              }`}
            >
              <Undo2 className="w-3 h-3" />
              <span>復原</span>
            </button>

            <button
              type="button"
              aria-label="清空筆跡"
              onClick={handleClearStrokes}
              disabled={localStrokes.length === 0}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold disabled:opacity-35 transition cursor-pointer ${
                surface.isDark
                  ? 'bg-white/12 hover:bg-red-500/25 text-white hover:text-red-200'
                  : 'bg-[#2f2a24]/8 hover:bg-red-500/12 text-[#4a4238] hover:text-red-600'
              }`}
            >
              <Trash2 className="w-3 h-3" />
              <span>清空</span>
            </button>
          </div>
        </div>
      ) : (
        <div
          style={{ color: surface.mutedTextColor }}
          className="relative z-15 px-4 pb-3 flex items-center justify-end text-[10px] pointer-events-none"
        >
          <span className="font-mono tracking-wider">
            {formattedDate} · {latLabel}
          </span>
        </div>
      )}
    </div>
  );
}
