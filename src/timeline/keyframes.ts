/** Pure keyframe editing rules used by the editor (not on the hot path). */
import type { Keyframe } from "../types";
import { clampMarker, findNearIndex, findNearestIndex, insertionIndex } from "./normalize";

export interface UpsertResult {
  keyframes: Keyframe[];
  index: number;
  mode: "update" | "insert";
}

/**
 * Saves a captured state as a keyframe (legacy rule):
 * - within ±10 px of an existing keyframe → replace it, keeping its animation setting;
 * - otherwise insert at the sorted position, copying the animation setting from the nearest keyframe.
 */
export function upsertKeyframe(
  keyframes: readonly Keyframe[],
  captured: Keyframe,
  maxScroll: number,
): UpsertResult {
  const progresses = keyframes.map((k) => k.progress);
  const near = findNearIndex(progresses, captured.progress, maxScroll);
  const next = [...keyframes];
  if (near >= 0) {
    const old = keyframes[near] as Keyframe;
    next[near] = { ...captured, progress: old.progress, animation: old.animation ?? captured.animation };
    return { keyframes: next, index: near, mode: "update" };
  }
  const nearest = findNearestIndex(progresses, captured.progress);
  const source = nearest >= 0 ? keyframes[nearest]?.animation : null;
  const kf: Keyframe = { ...captured, animation: source ? { ...source } : captured.animation };
  const index = insertionIndex(progresses, captured.progress);
  next.splice(index, 0, kf);
  return { keyframes: next, index, mode: "insert" };
}

/** Applies a partial change to the keyframe at the current position (or a new one) – inspector edits. */
export function patchAt(
  keyframes: readonly Keyframe[],
  captured: Keyframe,
  maxScroll: number,
  patch: (k: Keyframe) => Keyframe,
): UpsertResult {
  const r = upsertKeyframe(keyframes, captured, maxScroll);
  const k = r.keyframes[r.index] as Keyframe;
  r.keyframes[r.index] = patch(k);
  return r;
}

export function removeKeyframe(keyframes: readonly Keyframe[], index: number): Keyframe[] {
  if (index < 0 || index >= keyframes.length) return [...keyframes];
  return keyframes.filter((_, i) => i !== index);
}

export function moveKeyframe(
  keyframes: readonly Keyframe[],
  index: number,
  progress: number,
  maxScroll: number,
): Keyframe[] {
  const k = keyframes[index];
  if (!k) return [...keyframes];
  const p = clampMarker(
    keyframes.map((x) => x.progress),
    index,
    progress,
    maxScroll,
  );
  const next = [...keyframes];
  next[index] = { ...k, progress: p };
  return next;
}
