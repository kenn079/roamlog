export type PhotoOrientation = 'portrait' | 'landscape' | 'square';

export interface PhotoFrameMetrics {
  rawRatio: number;
  clampedRatio: number;
  orientation: PhotoOrientation;
  needsContainBackdrop: boolean;
}

export const MIN_POLAROID_RATIO = 0.68;
export const MAX_POLAROID_RATIO = 1.85;
export const DEFAULT_POLAROID_RATIO = 4 / 3;

export const DEFAULT_PHOTO_FRAME_METRICS: PhotoFrameMetrics = {
  rawRatio: DEFAULT_POLAROID_RATIO,
  clampedRatio: DEFAULT_POLAROID_RATIO,
  orientation: 'landscape',
  needsContainBackdrop: false,
};

/**
 * Classifies a photo's natural aspect ratio into portrait / square / landscape
 * and computes a comfortable Polaroid frame ratio that eliminates harsh cropping.
 */
export function classifyPhotoAspectRatio(
  naturalWidth: number,
  naturalHeight: number
): PhotoFrameMetrics {
  if (
    !Number.isFinite(naturalWidth) ||
    !Number.isFinite(naturalHeight) ||
    naturalWidth <= 0 ||
    naturalHeight <= 0
  ) {
    return DEFAULT_PHOTO_FRAME_METRICS;
  }

  const rawRatio = naturalWidth / naturalHeight;
  const orientation: PhotoOrientation =
    rawRatio < 0.94 ? 'portrait' : rawRatio > 1.06 ? 'landscape' : 'square';

  const roundedRaw = Number(rawRatio.toFixed(4));
  const clampedRatio = Math.max(MIN_POLAROID_RATIO, Math.min(MAX_POLAROID_RATIO, roundedRaw));
  const needsContainBackdrop =
    rawRatio < MIN_POLAROID_RATIO - 0.02 || rawRatio > MAX_POLAROID_RATIO + 0.02;

  return {
    rawRatio,
    clampedRatio,
    orientation,
    needsContainBackdrop,
  };
}
