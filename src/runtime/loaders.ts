/**
 * Model (.gltf/.glb, .obj + .mtl) and HDRI loading. Each loader reports a 0–1 fraction (or null when
 * the size is unknown) so the instance can show one combined progress value.
 */
import {
  Color,
  DoubleSide,
  EquirectangularReflectionMapping,
  LinearSRGBColorSpace,
  LoadingManager,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  TextureLoader,
  type AnimationClip,
  type DataTexture,
  type Material,
  type Object3D,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";

export type ProgressFn = (fraction: number | null) => void;

export interface LoadedModel {
  root: Object3D;
  clips: AnimationClip[];
}

const progressOf = (e: ProgressEvent): number | null =>
  e.lengthComputable && e.total > 0 ? e.loaded / e.total : null;

export function isObjPath(url: string): boolean {
  return /\.obj(\?|#|$)/i.test(url);
}

export async function loadModel(url: string, onProgress: ProgressFn): Promise<LoadedModel> {
  if (isObjPath(url)) return loadObj(url, onProgress);
  const gltf = await new GLTFLoader().loadAsync(url, (e) => onProgress(progressOf(e)));
  return { root: gltf.scene, clips: gltf.animations };
}

export async function loadHdri(url: string, onProgress: ProgressFn): Promise<DataTexture> {
  const tex = await new HDRLoader().loadAsync(url, (e) => onProgress(progressOf(e)));
  tex.mapping = EquirectangularReflectionMapping;
  return tex;
}

// ---------------------------------------------------------------- OBJ + MTL

interface MtlEntry {
  kd: [number, number, number] | null;
  map: string | null;
  metalnessMap: string | null;
  roughnessMap: string | null;
  normalMap: string | null;
}

/** Minimal MTL parser for what the legacy supported (Kd + colour/metal/rough/normal maps). */
export function parseMtl(text: string): Map<string, MtlEntry> {
  const out = new Map<string, MtlEntry>();
  let cur: MtlEntry | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [keyword = "", ...rest] = line.split(/\s+/);
    const key = keyword.toLowerCase();
    const value = rest.join(" ");
    // map statements can carry options (-bm 1 file.png): the file name is the last token
    const file = rest[rest.length - 1] ?? null;
    if (key === "newmtl") {
      cur = { kd: null, map: null, metalnessMap: null, roughnessMap: null, normalMap: null };
      out.set(value, cur);
    } else if (cur) {
      if (key === "kd") {
        const [r, g, b] = rest.map(Number);
        if ([r, g, b].every((n) => n !== undefined && Number.isFinite(n))) cur.kd = [r ?? 1, g ?? 1, b ?? 1];
      } else if (key === "map_kd") cur.map = file;
      else if (key === "map_pm" || key === "map_metallic") cur.metalnessMap = file;
      else if (key === "map_pr" || key === "map_roughness") cur.roughnessMap = file;
      else if (key === "norm" || key === "map_bump" || key === "bump" || key === "map_normal")
        cur.normalMap = file;
    }
  }
  return out;
}

export function mtlUrlsFor(objUrl: string, objText: string): string[] {
  const urls: string[] = [];
  const lib = /^mtllib\s+(.+?)\s*$/m.exec(objText)?.[1];
  if (lib) urls.push(new URL(lib, objUrl).href);
  const same = new URL(objUrl.replace(/\.obj(?=(\?|#|$))/i, ".mtl"), location.href).href;
  if (!urls.includes(same)) urls.push(same);
  return urls;
}

async function loadObj(url: string, onProgress: ProgressFn): Promise<LoadedModel> {
  const abs = new URL(url, location.href).href;
  const res = await fetch(abs);
  if (!res.ok) throw new Error(`HTTP ${res.status} ${abs}`);
  const text = await res.text();
  onProgress(0.6);

  let mtl: Map<string, MtlEntry> | null = null;
  let mtlBase = abs;
  for (const mtlUrl of mtlUrlsFor(abs, text)) {
    try {
      const r = await fetch(mtlUrl);
      if (!r.ok) continue;
      mtl = parseMtl(await r.text());
      mtlBase = mtlUrl;
      break;
    } catch {
      // try the next candidate
    }
  }

  const manager = new LoadingManager();
  const textureState = { pending: false };
  // onLoad fires once every requested texture has finished (errors included)
  const texturesDone = new Promise<void>((resolve) => (manager.onLoad = resolve));
  const textures = new TextureLoader(manager);
  const tex = (file: string | null, srgb: boolean) => {
    if (!file) return null;
    textureState.pending = true;
    const t = textures.load(new URL(file, mtlBase).href);
    t.colorSpace = srgb ? SRGBColorSpace : LinearSRGBColorSpace;
    return t;
  };
  const cache = new Map<string, MeshStandardMaterial>();
  const build = (name: string): MeshStandardMaterial => {
    const hit = cache.get(name);
    if (hit) return hit;
    const e = mtl?.get(name);
    // legacy: colours were linear values; unmatched meshes got 0xcccccc
    const color = e?.kd
      ? new Color().setRGB(...e.kd, LinearSRGBColorSpace)
      : new Color().setHex(0xcccccc, LinearSRGBColorSpace);
    const m = new MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.5, side: DoubleSide });
    m.name = name;
    if (e) {
      m.map = tex(e.map, true);
      m.metalnessMap = tex(e.metalnessMap, false);
      m.roughnessMap = tex(e.roughnessMap, false);
      m.normalMap = tex(e.normalMap, false);
    }
    cache.set(name, m);
    return m;
  };

  const { OBJLoader } = await import("three/addons/loaders/OBJLoader.js");
  const root = new OBJLoader().parse(text);
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const old = o.material as Material | Material[];
    o.material = Array.isArray(old) ? old.map((m) => build(m.name)) : build(old.name);
    for (const m of Array.isArray(old) ? old : [old]) m.dispose();
  });
  if (textureState.pending) await texturesDone;
  onProgress(1);
  return { root, clips: [] };
}
