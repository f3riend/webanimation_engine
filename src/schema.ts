/** Validation of untrusted scene JSON (backend, localStorage, files). Never throws: bad input → null. */
import { safeLink } from "./runtime/safeLink";
import {
  LIGHTING_PRESETS,
  SCHEMA_VERSION,
  type AnimationSetting,
  type BoxState,
  type Keyframe,
  type LightingPresetName,
  type MeshState,
  type SceneDocument,
  type Vec3,
} from "./types";

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown, fallback: number): number =>
  typeof v === "number" && Number.isFinite(v) ? v : fallback;
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === "boolean" ? v : fallback);

export const HEX_COLOR = /^#[0-9a-f]{6}$/;

export function normalizeHex(v: unknown, fallback = "#ffffff"): string {
  if (typeof v !== "string") return fallback;
  let s = v.trim().toLowerCase();
  if (!s.startsWith("#")) s = `#${s}`;
  if (/^#[0-9a-f]{3}$/.test(s)) s = `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  return HEX_COLOR.test(s) ? s : fallback;
}

function vec3(v: unknown): Vec3 | null {
  if (!isObj(v)) return null;
  const { x, y, z } = v;
  if (typeof x !== "number" || typeof y !== "number" || typeof z !== "number") return null;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
  return { x, y, z };
}

function box(v: unknown): BoxState | null {
  if (!isObj(v)) return null;
  const width = num(v.width, NaN);
  const height = num(v.height, NaN);
  if (!(width > 0) || !(height > 0)) return null;
  return {
    x: num(v.x, 0),
    y: num(v.y, 0),
    width,
    height,
    opacity: Math.min(1, Math.max(0, num(v.opacity, 1))),
    rotate: num(v.rotate, 0),
  };
}

function mesh(v: unknown): MeshState | null {
  if (!isObj(v)) return null;
  const position = vec3(v.position);
  if (!position) return null;
  return {
    position,
    metalness: Math.min(1, Math.max(0, num(v.metalness, 0))),
    roughness: Math.min(1, Math.max(0, num(v.roughness, 1))),
    color: normalizeHex(v.color),
    // stored data reaches every visitor: an unsafe link (javascript:, data:, …) is dropped here already
    link: safeLink(v.link) ?? "",
    newTab: bool(v.newTab, false),
  };
}

export function parseAnimation(v: unknown): AnimationSetting | null {
  if (!isObj(v)) return null;
  return {
    enabled: bool(v.enabled, false),
    index: Math.max(0, Math.trunc(num(v.index, 0))),
    speed: num(v.speed, 1),
    loop: bool(v.loop, true),
    time: Math.max(0, num(v.time, 0)),
  };
}

const isPreset = (v: unknown): v is LightingPresetName =>
  typeof v === "string" && (LIGHTING_PRESETS as readonly string[]).includes(v);

function keyframe(v: unknown): Keyframe | null {
  if (!isObj(v)) return null;
  const progress = num(v.progress, NaN);
  if (!(progress >= 0 && progress <= 1)) return null;
  const b = box(v.box);
  const cam = isObj(v.camera) ? v.camera : null;
  const position = cam ? vec3(cam.position) : null;
  const target = cam ? vec3(cam.target) : null;
  if (!b || !position || !target) return null;
  const meshes: Record<string, MeshState> = {};
  if (isObj(v.meshes)) {
    for (const [key, raw] of Object.entries(v.meshes)) {
      const m = mesh(raw);
      if (m) meshes[key] = m;
    }
  }
  return {
    progress,
    box: b,
    camera: { position, target },
    meshes,
    lighting: isPreset(v.lighting) ? v.lighting : "studio",
    animation: parseAnimation(v.animation),
  };
}

/** Parses a scene document (object or JSON string). Invalid keyframes are dropped, the rest is sorted. */
export function parseScene(input: unknown): SceneDocument | null {
  let v = input;
  if (typeof v === "string") {
    if (v.trim() === "") return null;
    try {
      v = JSON.parse(v) as unknown;
    } catch {
      return null;
    }
  }
  if (!isObj(v) || v.version !== SCHEMA_VERSION) return null;
  const options = isObj(v.options) ? v.options : {};
  const keyframes = Array.isArray(v.keyframes)
    ? v.keyframes.map(keyframe).filter((k): k is Keyframe => k !== null)
    : [];
  keyframes.sort((a, b) => a.progress - b.progress);
  return {
    version: SCHEMA_VERSION,
    options: { rotateEnabled: bool(options.rotateEnabled, true) },
    keyframes,
  };
}
