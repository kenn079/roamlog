export type PhotoOrientation = 'portrait' | 'landscape' | 'square';

export interface PhotoFrameMetrics {
  rawRatio: number;
  frameRatio: number;
  orientation: PhotoOrientation;
}

export const PORTRAIT_POLAROID_RATIO = 3 / 4;
export const SQUARE_POLAROID_RATIO = 1;
export const LANDSCAPE_POLAROID_RATIO = 4 / 3;

export const DEFAULT_PHOTO_FRAME_METRICS: PhotoFrameMetrics = {
  rawRatio: LANDSCAPE_POLAROID_RATIO,
  frameRatio: LANDSCAPE_POLAROID_RATIO,
  orientation: 'landscape',
};

/**
 * Classifies a photo into one of three classic Polaroid film formats:
 * - portrait  -> fixed 3:4
 * - square    -> fixed 1:1
 * - landscape -> fixed 4:3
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

  if (rawRatio < 0.94) {
    return {
      rawRatio,
      frameRatio: PORTRAIT_POLAROID_RATIO,
      orientation: 'portrait',
    };
  }

  if (rawRatio > 1.06) {
    return {
      rawRatio,
      frameRatio: LANDSCAPE_POLAROID_RATIO,
      orientation: 'landscape',
    };
  }

  return {
    rawRatio,
    frameRatio: SQUARE_POLAROID_RATIO,
    orientation: 'square',
  };
}
