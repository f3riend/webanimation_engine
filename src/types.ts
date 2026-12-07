/** Data model. Everything here is plain JSON (the backend stores it as an opaque string). */

export const SCHEMA_VERSION = 1;

export const LIGHTING_PRESETS = ["studio", "outdoor", "dramatic", "warm", "cool"] as const;
export type LightingPresetName = (typeof LIGHTING_PRESETS)[number];

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** DOM box in page coordinates (px). `rotate` in degrees. */
export interface BoxState {
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
  rotate: number;
}

export interface CameraState {
  position: Vec3;
  target: Vec3;
}

/** Per-mesh state. `color` is an sRGB hex string `#rrggbb`. */
export interface MeshState {
  position: Vec3;
  metalness: number;
  roughness: number;
  color: string;
  link: string;
  newTab: boolean;
}

export interface AnimationSetting {
  enabled: boolean;
  /** clip index in the model's animation list */
  index: number;
  /** time scale, 0.1–2.0 in the editor */
  speed: number;
  loop: boolean;
  /** clip time (s) applied when the clip starts in this segment */
  time: number;
}

export interface Keyframe {
  /** normalised scroll progress 0–1 */
  progress: number;
  box: BoxState;
  camera: CameraState;
  /** keyed by the stable mesh key (see runtime/meshRegistry) */
  meshes: Record<string, MeshState>;
  lighting: LightingPresetName;
  /** null when the model has no animation clips */
  animation: AnimationSetting | null;
}

export interface SceneOptions {
  /** drag-to-rotate (right button in the editor, left button / one finger in the viewer) */
  rotateEnabled: boolean;
}

export interface SceneDocument {
  version: typeof SCHEMA_VERSION;
  options: SceneOptions;
  keyframes: Keyframe[];
}

/** One stored element (one row of the backend table). */
export interface ElementRecord {
  id: string;
  siteNo: string;
  title: string | null;
  /** "has an animation" flag kept for the backend contract */
  selected: boolean;
  model: string;
  hdri: string;
  scene: SceneDocument;
}

export function emptyScene(): SceneDocument {
  return { version: SCHEMA_VERSION, options: { rotateEnabled: true }, keyframes: [] };
}
