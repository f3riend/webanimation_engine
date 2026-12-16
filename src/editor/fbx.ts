/**
 * FBX support for uploads (editor only, loaded on demand). FBXLoader builds a three.js scene; its Phong /
 * Lambert materials are turned into MeshStandardMaterial so the GLB exporter writes proper PBR materials.
 * Texture files are handed to the loader through a LoadingManager URL modifier, so they come from the
 * picked files (or the .zip), never from the network.
 */
import {
  LoadingManager,
  Mesh,
  MeshStandardMaterial,
  type AnimationClip,
  type Material,
  type MeshLambertMaterial,
  type MeshPhongMaterial,
  type Object3D,
} from "three";

/** 1×1 white PNG used for textures that were not supplied. */
export const PLACEHOLDER_IMAGE =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";

export interface ParsedFbx {
  root: Object3D;
  clips: AnimationClip[];
  /** textures stored inside the .fbx */
  embedded: number;
  /** texture file names the model referenced and `texture` resolved */
  found: string[];
  /** texture file names the model referenced but `texture` could not resolve */
  missing: string[];
}

/**
 * Parses an .fbx (binary or ASCII 7.x). `texture(name)` returns a URL for a referenced texture file name,
 * or null when it is not available (a placeholder is used instead). With `wait`, resolves only after every
 * texture finished loading (needed before exporting).
 */
export async function parseFbx(
  data: ArrayBuffer,
  texture: (name: string) => string | null,
  opts: { wait?: boolean } = {},
): Promise<ParsedFbx> {
  const { FBXLoader } = await import("three/addons/loaders/FBXLoader.js");
  const state = { started: false };
  let settle: () => void = () => undefined;
  const settled = new Promise<void>((resolve) => (settle = resolve));
  const manager = new LoadingManager(settle);
  manager.onStart = () => (state.started = true);
  const out = { found: [] as string[], missing: [] as string[] };
  // one embedded image is requested once per material that uses it: count each image once
  const embedded = new Set<string>();
  manager.setURLModifier((url) => {
    if (url.startsWith("blob:") || url.startsWith("data:")) {
      if (url !== PLACEHOLDER_IMAGE) embedded.add(url);
      return url;
    }
    const hit = texture(url);
    if (hit) {
      if (!out.found.includes(url)) out.found.push(url);
      return hit;
    }
    if (!out.missing.includes(url)) out.missing.push(url);
    return PLACEHOLDER_IMAGE;
  });
  const root = new FBXLoader(manager).parse(data, "");
  if (opts.wait && state.started) await settled;
  return { root, clips: root.animations, embedded: embedded.size, ...out };
}

const roughnessFromShininess = (s: number): number => Math.min(1, Math.sqrt(2 / (Math.max(0, s) + 2)));

// checked by `type`, not instanceof: importing these classes would put them into the three.js chunk that
// the viewer shares with the editor
const isPhong = (m: Material): m is MeshPhongMaterial => m.type === "MeshPhongMaterial";
const isLambert = (m: Material): m is MeshLambertMaterial => m.type === "MeshLambertMaterial";

function toStandard(m: Material): Material {
  if (!isPhong(m) && !isLambert(m)) return m;
  const s = new MeshStandardMaterial({
    name: m.name,
    color: m.color,
    map: m.map,
    normalMap: isPhong(m) ? m.normalMap : null,
    emissive: m.emissive,
    emissiveMap: m.emissiveMap,
    emissiveIntensity: m.emissiveIntensity,
    alphaMap: m.alphaMap,
    opacity: m.opacity,
    transparent: m.transparent,
    side: m.side,
    vertexColors: m.vertexColors,
    metalness: 0,
    roughness: isPhong(m) ? roughnessFromShininess(m.shininess) : 1,
  });
  m.dispose();
  return s;
}

/** Phong / Lambert materials (what FBXLoader creates) → MeshStandardMaterial, so the GLB has PBR materials. */
export function toStandardMaterials(root: Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const mesh = o as Mesh;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(toStandard) : toStandard(mesh.material);
  });
}
