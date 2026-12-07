/**
 * Active-segment resolution. A segment is (keyframe[index], keyframe[index + 1]); `t` is the local
 * progress inside it. Discrete values (lighting preset, animation setting, links) are resolved here.
 */
import type { AnimationSetting, Keyframe, LightingPresetName, MeshState } from "../types";

export interface SegmentPosition {
  /** start keyframe index, -1 when there are no keyframes */
  index: number;
  /** 0–1 inside the segment */
  t: number;
}

/** Links switch to the end keyframe's value after this local progress (legacy: 95 %). */
export const LINK_SWITCH_T = 0.95;

/** Locates `p` in a sorted progress list. Writes into `out` (no allocation). */
export function locate(progresses: ArrayLike<number>, p: number, out: SegmentPosition): SegmentPosition {
  const n = progresses.length;
  if (n === 0) {
    out.index = -1;
    out.t = 0;
    return out;
  }
  if (n === 1 || p <= (progresses[0] as number)) {
    out.index = 0;
    out.t = 0;
    return out;
  }
  if (p >= (progresses[n - 1] as number)) {
    out.index = n - 2;
    out.t = 1;
    return out;
  }
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((progresses[mid] as number) <= p) lo = mid;
    else hi = mid;
  }
  const a = progresses[lo] as number;
  const span = (progresses[lo + 1] as number) - a;
  out.index = lo;
  out.t = span > 0 ? (p - a) / span : 1;
  return out;
}

/** Start keyframe of the segment: owns lighting and animation. */
export function segmentStart(keyframes: readonly Keyframe[], seg: SegmentPosition): Keyframe | undefined {
  return seg.index < 0 ? undefined : keyframes[seg.index];
}

export function resolveLighting(
  keyframes: readonly Keyframe[],
  seg: SegmentPosition,
): LightingPresetName | undefined {
  return segmentStart(keyframes, seg)?.lighting;
}

export function resolveAnimation(
  keyframes: readonly Keyframe[],
  seg: SegmentPosition,
): AnimationSetting | null | undefined {
  return segmentStart(keyframes, seg)?.animation;
}

/** Link source: start keyframe until LINK_SWITCH_T, then the end keyframe. */
export function linkKeyframe(keyframes: readonly Keyframe[], seg: SegmentPosition): Keyframe | undefined {
  if (seg.index < 0) return undefined;
  const useEnd = seg.t >= LINK_SWITCH_T && seg.index + 1 < keyframes.length;
  return keyframes[useEnd ? seg.index + 1 : seg.index];
}

export function resolveLink(
  keyframes: readonly Keyframe[],
  seg: SegmentPosition,
  meshKey: string,
): Pick<MeshState, "link" | "newTab"> | undefined {
  const m = linkKeyframe(keyframes, seg)?.meshes[meshKey];
  return m ? { link: m.link, newTab: m.newTab } : undefined;
}
