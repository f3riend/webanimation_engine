/**
 * Model (.gltf/.glb, .obj + .mtl) and HDRI loading. Each loader reports a 0–1 fraction (or null when
 * the size is unknown) so the instance can show one combined progress value.
 */
import {
  Color,
  DoubleSide,
  EquirectangularReflectionMapping,
  FileLoader,
  LinearSRGBColorSpace,
  LoaderUtils,
  LoadingManager,
  Mesh,
  MeshStandardMaterial,
  REVISION,
  SRGBColorSpace,
  TextureLoader,
  type AnimationClip,
  type DataTexture,
  type Material,
  type Object3D,
  type WebGLRenderer,
} from "three";
import { getLocalModel, isLocalModel } from "./modelStore";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { SpecGlossPlugin } from "./specGloss";

export type ProgressFn = (fraction: number | null) => void;

export interface LoadedModel {
  root: Object3D;
  clips: AnimationClip[];
}

const progressOf = (e: ProgressEvent): number | null =>
  e.lengthComputable && e.total > 0 ? e.loaded / e.total : null;

/** True for `.obj` paths and for OBJ files embedded as data URLs (`data:model/obj;…`, editor uploads). */
export function isObjPath(url: string): boolean {
  if (url.startsWith("data:")) return /^data:model\/obj[;,]/i.test(url);
  return /\.obj(\?|#|$)/i.test(url);
}

/**
 * Short label for a model path: the file name, or for an uploaded (data URL) model the name stored in its
 * `#name=` fragment. Fragments are dropped by fetch, so they never reach the loaders.
 */
export function modelDisplayName(path: string): string {
  const hash = path.lastIndexOf("#name=");
  if (hash >= 0) return decodeURIComponent(path.slice(hash + 6));
  if (path.startsWith("data:")) return "model";
  const clean = path.split(/[?#]/)[0] ?? path;
  return clean.split("/").pop() || path;
}

/**
 * A model link as people paste it → a URL the browser can download:
 *   - surrounding quotes / <> / whitespace are removed
 *   - GitHub "blob" pages → raw files; Dropbox share links → direct download
 * Relative links (`models/a.gltf`, `/a.glb`) stay relative to the page; the files a .gltf / .obj references
 * are resolved relative to the model's own URL, wherever it is.
 */
export function normalizeModelUrl(input: string): string {
  let url = input.trim().replace(/^["'<]+|["'>]+$/g, "");
  const gh = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/i.exec(url);
  if (gh) url = `https://raw.githubusercontent.com/${gh[1]}/${gh[2]}/${gh[3]}`;
  if (/^https?:\/\/(www\.)?dropbox\.com\//i.test(url)) {
    const u = new URL(url);
    u.searchParams.delete("dl");
    u.searchParams.set("raw", "1");
    url = u.href;
  }
  return url;
}

/** True for paths on the user's computer (`C:\…`, `file://…`, `\\server\…`), which a web page cannot load. */
export function isLocalFilePath(input: string): boolean {
  const v = input.trim().replace(/^["']|["']$/g, "");
  return /^[a-z]:[\\/]/i.test(v) || /^file:/i.test(v) || /^\\\\/.test(v);
}

function networkError(url: string, e: unknown): Error {
  const msg = e instanceof Error ? e.message : String(e);
  // fetch() reports CORS refusals and unreachable hosts the same way
  if (
    /failed to fetch|networkerror|load failed/i.test(msg) &&
    !url.startsWith("blob:") &&
    !url.startsWith("data:")
  )
    return new Error(
      `${modelDisplayName(url)}: the server could not be reached or does not allow loading from this site (CORS: Access-Control-Allow-Origin).`,
    );
  return e instanceof Error ? e : new Error(msg);
}

export { isLocalModel };

/** Where the glTF decoders are fetched from (only when a model actually uses that compression). */
export interface DecoderPaths {
  /** Draco (`KHR_draco_mesh_compression`) decoder folder */
  draco?: string;
  /** Basis transcoder folder for KTX2 textures (`KHR_texture_basisu`) */
  basis?: string;
}

export interface ModelLoadOptions {
  /** needed for KTX2 textures (GPU format detection) */
  renderer?: WebGLRenderer;
  decoders?: DecoderPaths;
}

export const DEFAULT_DECODERS: Required<DecoderPaths> = {
  draco: "https://www.gstatic.com/draco/versioned/decoders/1.5.7/",
  basis: `https://cdn.jsdelivr.net/npm/three@0.${REVISION}.0/examples/jsm/libs/basis/`,
};

interface GltfHead {
  extensionsUsed?: string[];
  buffers?: Array<{ uri?: string }>;
  images?: Array<{ uri?: string }>;
}

/** JSON part of a .glb or .gltf file (null when it is neither). */
export function readGltfHead(data: ArrayBuffer): GltfHead | null {
  const bytes = new Uint8Array(data);
  const dv = new DataView(data);
  try {
    if (bytes.length >= 20 && dv.getUint32(0, true) === 0x46546c67) {
      const len = dv.getUint32(12, true);
      return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + len))) as GltfHead;
    }
    return JSON.parse(new TextDecoder().decode(bytes)) as GltfHead;
  } catch {
    return null;
  }
}

/** Relative file references of a glTF (buffers / images that are neither data URIs nor in the GLB). */
export function externalReferences(head: GltfHead): string[] {
  return [...(head.buffers ?? []), ...(head.images ?? [])]
    .map((x) => x.uri)
    .filter((u): u is string => !!u && !u.startsWith("data:"));
}

export async function loadModel(
  url: string,
  onProgress: ProgressFn,
  opts: ModelLoadOptions = {},
): Promise<LoadedModel> {
  if (isLocalModel(url)) {
    // uploaded model kept in this browser's IndexedDB (see modelStore.ts)
    const blobUrl = URL.createObjectURL(await getLocalModel(url));
    try {
      return await loadModel(blobUrl, onProgress, opts);
    } finally {
      URL.revokeObjectURL(blobUrl);
    }
  }
  url = normalizeModelUrl(url);
  if (isObjPath(url)) return loadObj(url, onProgress);
  let data: ArrayBuffer;
  try {
    data = (await new FileLoader()
      .setResponseType("arraybuffer")
      .loadAsync(url, (e) => onProgress(progressOf(e)))) as ArrayBuffer;
  } catch (e) {
    throw networkError(url, e);
  }
  const head = readGltfHead(data);
  if (!head) {
    // links without a file extension (/api/model/42): recognise OBJ by its content
    const text = new TextDecoder().decode(new Uint8Array(data, 0, Math.min(data.byteLength, 65536)));
    if (/^\s*(v|vt|vn|f|o|g|mtllib|usemtl)\s/m.test(text))
      return loadObj(url, onProgress, new TextDecoder().decode(data));
    throw new Error(`not a glTF / GLB / OBJ file: ${modelDisplayName(url)}`);
  }

  const embedded = url.startsWith("data:") || url.startsWith("blob:");
  if (embedded) {
    // an uploaded .gltf that was stored without its .bin / textures can never resolve them
    const refs = externalReferences(head);
    if (refs.length)
      throw new Error(
        `"${modelDisplayName(url)}" references files that were not uploaded with it (${refs.slice(0, 5).join(", ")}${refs.length > 5 ? ", …" : ""}). Upload the model again together with its files (or as .glb / .zip).`,
      );
  }

  const loader = new GLTFLoader();
  loader.register((parser) => new SpecGlossPlugin(parser));
  const used = new Set(head.extensionsUsed ?? []);
  const paths = { ...DEFAULT_DECODERS, ...opts.decoders };
  const disposers: Array<() => void> = [];
  if (used.has("KHR_draco_mesh_compression")) {
    const { DRACOLoader } = await import("three/addons/loaders/DRACOLoader.js");
    const draco = new DRACOLoader().setDecoderPath(paths.draco);
    loader.setDRACOLoader(draco);
    disposers.push(() => draco.dispose());
  }
  if (used.has("KHR_texture_basisu") && opts.renderer) {
    const { KTX2Loader } = await import("three/addons/loaders/KTX2Loader.js");
    const ktx2 = new KTX2Loader().setTranscoderPath(paths.basis).detectSupport(opts.renderer);
    loader.setKTX2Loader(ktx2);
    disposers.push(() => ktx2.dispose());
  }
  if (used.has("EXT_meshopt_compression")) {
    const { MeshoptDecoder } = await import("three/addons/libs/meshopt_decoder.module.js");
    loader.setMeshoptDecoder(MeshoptDecoder);
  }
  try {
    const base = embedded ? "" : LoaderUtils.extractUrlBase(new URL(url, location.href).href);
    const gltf = await loader.parseAsync(data, base);
    return { root: gltf.scene, clips: gltf.animations };
  } finally {
    for (const d of disposers) d();
  }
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
  // an embedded OBJ has no location to resolve a material library against
  if (objUrl.startsWith("data:")) return [];
  const urls: string[] = [];
  const lib = /^mtllib\s+(.+?)\s*$/m.exec(objText)?.[1];
  if (lib) urls.push(new URL(lib, objUrl).href);
  const same = new URL(objUrl.replace(/\.obj(?=(\?|#|$))/i, ".mtl"), location.href).href;
  if (!urls.includes(same)) urls.push(same);
  return urls;
}

async function loadObj(url: string, onProgress: ProgressFn, fetched?: string): Promise<LoadedModel> {
  const abs = new URL(url, location.href).href;
  let text = fetched;
  if (text === undefined) {
    const res = await fetch(abs);
    if (!res.ok) throw new Error(`HTTP ${res.status} ${abs}`);
    text = await res.text();
  }
  onProgress(0.6);

  let mtlText: string | null = null;
  let mtlBase = abs;
  for (const mtlUrl of mtlUrlsFor(abs, text)) {
    try {
      const r = await fetch(mtlUrl);
      if (!r.ok) continue;
      mtlText = await r.text();
      mtlBase = mtlUrl;
      break;
    } catch {
      // try the next candidate
    }
  }
  const root = await buildObj(text, {
    mtlText,
    texture: (file) => new URL(file.replace(/\\/g, "/"), mtlBase).href,
  });
  onProgress(1);
  return { root, clips: [] };
}

export interface ObjSources {
  mtlText: string | null;
  /** URL for a texture named in the MTL file, or null when it is not available */
  texture: (file: string) => string | null;
}

/**
 * Builds the OBJ scene with legacy-compatible materials and resolves once every texture has loaded
 * (or failed). Shared by URL loading and by the editor's upload packer (OBJ → GLB).
 */
export async function buildObj(text: string, src: ObjSources): Promise<Object3D> {
  const mtl = src.mtlText ? parseMtl(src.mtlText) : null;
  const manager = new LoadingManager();
  const textureState = { pending: false };
  // onLoad fires once every requested texture has finished (errors included)
  const texturesDone = new Promise<void>((resolve) => (manager.onLoad = resolve));
  const textures = new TextureLoader(manager);
  const tex = (file: string | null, srgb: boolean) => {
    if (!file) return null;
    const url = src.texture(file);
    if (!url) return null;
    textureState.pending = true;
    const t = textures.load(url);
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
  return root;
}
