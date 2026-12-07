/**
 * Compiles keyframes into flat numeric channels so that sampling a scroll position is a binary
 * search plus a lerp over a Float64Array: no allocation, no object lookups per frame.
 *
 * Layout per keyframe (stride = BASE + meshCount * MESH_STRIDE):
 *   box      x, y, width, height, opacity, rotate
 *   camera   position xyz, target xyz
 *   per mesh position xyz, metalness, roughness, colour rgb (linear)
 */
import type { Keyframe, MeshState } from "../types";
import { hexToLinearInto } from "./interpolate";
import { locate, type SegmentPosition } from "./segments";

export const BOX = 0;
export const CAMERA_POSITION = 6;
export const CAMERA_TARGET = 9;
export const BASE_STRIDE = 12;
export const MESH_STRIDE = 8;
/** offsets inside a mesh block */
export const M_POSITION = 0;
export const M_METALNESS = 3;
export const M_ROUGHNESS = 4;
export const M_COLOR = 5;

export interface CompiledTimeline {
  readonly keyframes: readonly Keyframe[];
  readonly progresses: Float64Array;
  readonly meshKeys: readonly string[];
  readonly stride: number;
  readonly values: Float64Array;
}

/**
 * Box channels ease with power1.out inside each segment: the legacy box tweens never set an ease, so
 * GSAP's default (power1.out) applied, while the 3D values were lerped linearly in onUpdate. Measured in
 * the baseline (e.g. local t 0.3287 → box at 0.549 = 1-(1-t)²). Kept for visual equivalence.
 */
export const easeBox = (t: number): number => 1 - (1 - t) * (1 - t);
export const BOX_CHANNELS = 6;

export const meshOffset = (meshIndex: number): number => BASE_STRIDE + meshIndex * MESH_STRIDE;

/**
 * @param meshKeys stable keys of the model's meshes, in registry order
 * @param fallback mesh state used when a keyframe has no entry for a mesh (e.g. the model's initial state)
 */
export function compileTimeline(
  keyframes: readonly Keyframe[],
  meshKeys: readonly string[],
  fallback: Readonly<Record<string, MeshState>>,
): CompiledTimeline {
  const sorted = [...keyframes].sort((a, b) => a.progress - b.progress);
  const stride = BASE_STRIDE + meshKeys.length * MESH_STRIDE;
  const values = new Float64Array(sorted.length * stride);
  const progresses = new Float64Array(sorted.length);

  sorted.forEach((k, i) => {
    progresses[i] = k.progress;
    const o = i * stride;
    const b = k.box;
    values.set([b.x, b.y, b.width, b.height, b.opacity, b.rotate], o + BOX);
    const c = k.camera;
    values.set(
      [c.position.x, c.position.y, c.position.z, c.target.x, c.target.y, c.target.z],
      o + CAMERA_POSITION,
    );
    meshKeys.forEach((key, m) => {
      const s = k.meshes[key] ?? nearestMeshState(sorted, i, key) ?? fallback[key];
      if (!s) return;
      const mo = o + meshOffset(m);
      values[mo + M_POSITION] = s.position.x;
      values[mo + M_POSITION + 1] = s.position.y;
      values[mo + M_POSITION + 2] = s.position.z;
      values[mo + M_METALNESS] = s.metalness;
      values[mo + M_ROUGHNESS] = s.roughness;
      hexToLinearInto(s.color, values, mo + M_COLOR);
    });
  });

  return { keyframes: sorted, progresses, meshKeys, stride, values };
}

function nearestMeshState(sorted: readonly Keyframe[], i: number, key: string): MeshState | undefined {
  for (let d = 1; d < sorted.length; d++) {
    const s = sorted[i - d]?.meshes[key] ?? sorted[i + d]?.meshes[key];
    if (s) return s;
  }
  return undefined;
}

/** Samples all channels at `progress` into `out` (length >= stride). Returns false when there are no keyframes. */
export function sampleInto(
  tl: CompiledTimeline,
  progress: number,
  seg: SegmentPosition,
  out: Float64Array,
): boolean {
  locate(tl.progresses, progress, seg);
  if (seg.index < 0) return false;
  const { stride, values } = tl;
  const a = seg.index * stride;
  if (tl.progresses.length === 1) {
    for (let i = 0; i < stride; i++) out[i] = values[a + i] as number;
    return true;
  }
  const b = a + stride;
  const t = seg.t;
  const te = easeBox(t);
  for (let i = 0; i < BOX_CHANNELS; i++) {
    const va = values[a + i] as number;
    out[i] = va + ((values[b + i] as number) - va) * te;
  }
  for (let i = BOX_CHANNELS; i < stride; i++) {
    const va = values[a + i] as number;
    out[i] = va + ((values[b + i] as number) - va) * t;
  }
  return true;
}
