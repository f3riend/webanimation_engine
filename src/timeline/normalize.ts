/** Scroll position ↔ normalised progress, and pixel-based tolerances expressed in progress units. */
import { clamp } from "./interpolate";

/** Two keyframes closer than this (px of scroll) are "the same point" (legacy: ±10 px). */
export const SAME_POINT_TOLERANCE_PX = 10;
/** Minimum distance between neighbouring timeline markers (legacy: 10 px). */
export const MIN_MARKER_GAP_PX = 10;

export function progressFromScroll(scrollY: number, maxScroll: number): number {
  return maxScroll > 0 ? clamp(scrollY / maxScroll, 0, 1) : 0;
}

export function scrollFromProgress(progress: number, maxScroll: number): number {
  return clamp(progress, 0, 1) * Math.max(0, maxScroll);
}

export function pxToProgress(px: number, maxScroll: number): number {
  return maxScroll > 0 ? px / maxScroll : 0;
}

/** Index of the keyframe within `tolerancePx` of `p` (closest wins), or -1. */
export function findNearIndex(
  progresses: readonly number[],
  p: number,
  maxScroll: number,
  tolerancePx = SAME_POINT_TOLERANCE_PX,
): number {
  const tol = pxToProgress(tolerancePx, maxScroll);
  let best = -1;
  let bestDist = Infinity;
  progresses.forEach((q, i) => {
    const d = Math.abs(q - p);
    if (d <= tol + 1e-12 && d < bestDist) {
      best = i;
      bestDist = d;
    }
  });
  return best;
}

/** Index of the closest keyframe, or -1 when empty. */
export function findNearestIndex(progresses: readonly number[], p: number): number {
  let best = -1;
  let bestDist = Infinity;
  progresses.forEach((q, i) => {
    const d = Math.abs(q - p);
    if (d < bestDist) {
      best = i;
      bestDist = d;
    }
  });
  return best;
}

/** Sorted insertion index for `p`. */
export function insertionIndex(progresses: readonly number[], p: number): number {
  let i = 0;
  while (i < progresses.length && (progresses[i] as number) <= p) i++;
  return i;
}

/** Index of the keyframe at or before `p` (the one "remove point" deletes), or -1. */
export function indexAtOrBefore(progresses: readonly number[], p: number): number {
  return insertionIndex(progresses, p) - 1;
}

/** Clamps a dragged marker between its neighbours with a minimum gap. */
export function clampMarker(
  progresses: readonly number[],
  index: number,
  p: number,
  maxScroll: number,
  minGapPx = MIN_MARKER_GAP_PX,
): number {
  const gap = pxToProgress(minGapPx, maxScroll);
  const prev = progresses[index - 1];
  const next = progresses[index + 1];
  const lo = prev === undefined ? 0 : prev + gap;
  const hi = next === undefined ? 1 : next - gap;
  return lo > hi ? (prev ?? 0) + ((next ?? 1) - (prev ?? 0)) / 2 : clamp(p, lo, hi);
}
