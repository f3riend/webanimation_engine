/**
 * The public data format: what the editor hands to the site (`onSave`, `onChange`, `getData()`) and what
 * the site gives back (`mount({ data })`). The site stores it however it likes; this library has no
 * backend. JSON Schema: `schema/scene-data.v2.json`.
 *
 *   { "version": 2, "id": "hero", "model": "https://…/bee.glb", "hdri": "", "options": {…}, "keyframes": […] }
 *
 * Older data is still read and converted: version 1 scene documents (`{ version: 1, options, keyframes }`)
 * and the legacy backend row (`bls_id`, `points`, `path`, …).
 */
import { parseScene } from "./schema";
import { fromWire } from "./storage/wire";
import { SCHEMA_VERSION, type ElementRecord, type Keyframe, type SceneOptions } from "./types";

export const DATA_VERSION = 2;

export interface SceneData {
  /** format version; always 2 for data written by this release */
  version: typeof DATA_VERSION;
  /** the element id given to `mount()` */
  id: string;
  /** model URL (.glb / .gltf / .obj), or "" for none */
  model: string;
  /** environment map URL (.hdr), or "" for the built-in lighting */
  hdri: string;
  options: SceneOptions;
  /** the animation, ordered by scroll progress 0–1 */
  keyframes: Keyframe[];
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A deep copy in the public format. */
export function toSceneData(r: ElementRecord): SceneData {
  const copy = JSON.parse(JSON.stringify({ options: r.scene.options, keyframes: r.scene.keyframes })) as {
    options: SceneOptions;
    keyframes: Keyframe[];
  };
  return {
    version: DATA_VERSION,
    id: r.id,
    model: r.model,
    hdri: r.hdri,
    options: copy.options,
    keyframes: copy.keyframes,
  };
}

function record(id: string, model: unknown, hdri: unknown, scene: ElementRecord["scene"]): ElementRecord {
  return {
    id,
    // legacy backend fields, not part of the public format
    siteNo: "",
    title: null,
    selected: scene.keyframes.length > 0,
    model: typeof model === "string" ? model : "",
    hdri: typeof hdri === "string" ? hdri : "",
    scene,
  };
}

/**
 * Reads scene data from any supported version (object or JSON string) for the element `id`. Everything
 * is validated like untrusted input: bad keyframes and unsafe links are dropped. Null when the input is
 * not scene data at all.
 */
export function parseSceneData(input: unknown, id: string): ElementRecord | null {
  let v = input;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v) as unknown;
    } catch {
      return null;
    }
  }
  if (!isObject(v)) return null;
  if ("bls_id" in v) {
    const legacy = fromWire(v);
    return legacy ? { ...legacy, id } : null;
  }
  if (v.version === SCHEMA_VERSION) {
    const scene = parseScene(v);
    return scene ? record(id, "", "", scene) : null;
  }
  if (v.version !== DATA_VERSION || !Array.isArray(v.keyframes)) return null;
  const scene = parseScene({ version: SCHEMA_VERSION, options: v.options, keyframes: v.keyframes });
  return scene ? record(id, v.model, v.hdri, scene) : null;
}
