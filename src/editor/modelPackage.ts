/**
 * Turns whatever the user picked (one file, several files, a folder or a .zip) into ONE self-contained
 * `.glb` file. A stored model must not depend on files next to it: a `.gltf` uploaded alone references
 * `scene.bin` / `textures/*.png` relative to its own location, and a data URL or an upload endpoint has
 * no such location (that produced `data:model/scene.bin … ERR_INVALID_URL`).
 *
 *   .glb                         → used as is
 *   .gltf + .bin + textures      → repacked into a GLB (buffers and images moved into the BIN chunk)
 *   .obj (+ .mtl + textures)     → loaded and exported as a GLB (materials and textures embedded)
 *   .zip containing any of these → unpacked first
 */
import type { Object3D } from "three";

export interface PackedModel {
  /** always a `.glb` */
  file: File;
  /** files that were referenced but not found (textures are replaced by a neutral 1×1 pixel) */
  missing: string[];
}

export class ModelPackageError extends Error {
  constructor(
    message: string,
    readonly missing: string[] = [],
    /** true when the model cannot be built without the missing files (geometry), false for textures */
    readonly fatal = true,
  ) {
    super(message);
    this.name = "ModelPackageError";
  }
}

/** What the upload input accepts. */
export const MODEL_PACKAGE_ACCEPT =
  ".glb,.gltf,.obj,.mtl,.fbx,.bin,.zip,.png,.jpg,.jpeg,.webp,.avif,.gif,.bmp,.ktx2,image/*";

export const MAIN_EXT = ["glb", "gltf", "obj", "fbx"] as const;
export type MainExt = (typeof MAIN_EXT)[number];

export const extOf = (name: string): string => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";

export const MIME_BY_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  avif: "image/avif",
  gif: "image/gif",
  bmp: "image/bmp",
  ktx2: "image/ktx2",
};

/** 1×1 opaque white PNG, used for textures that were not supplied. */
const PLACEHOLDER_PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=="),
  (c) => c.charCodeAt(0),
);

// ------------------------------------------------------------------ file set

/** A picked file with the path it had inside its folder / zip (forward slashes, no leading folder). */
export interface PackageEntry {
  path: string;
  data: Blob;
}

const normalizePath = (p: string): string =>
  p
    .replace(/\\/g, "/")
    .split("/")
    .reduce<string[]>((out, seg) => {
      if (seg === "" || seg === ".") return out;
      if (seg === "..") out.pop();
      else out.push(seg);
      return out;
    }, [])
    .join("/");

/** Lookup of picked files by relative path, falling back to the bare file name (case-insensitive). */
export class FileSet {
  private readonly byPath = new Map<string, PackageEntry>();
  private readonly byName = new Map<string, PackageEntry>();

  constructor(readonly entries: PackageEntry[]) {
    for (const e of entries) {
      const p = normalizePath(e.path).toLowerCase();
      this.byPath.set(p, e);
      const name = p.split("/").pop() ?? p;
      if (!this.byName.has(name)) this.byName.set(name, e);
    }
  }

  /** `uri` as written in the model file, resolved against the directory of the file that references it. */
  find(uri: string, fromPath: string): PackageEntry | null {
    let clean = uri.split(/[?#]/)[0] ?? uri;
    try {
      clean = decodeURIComponent(clean);
    } catch {
      // keep the raw text
    }
    clean = clean.replace(/\\/g, "/");
    const dir = normalizePath(fromPath).split("/").slice(0, -1).join("/");
    const candidates = [normalizePath(dir ? `${dir}/${clean}` : clean), normalizePath(clean)];
    for (const c of candidates) {
      const hit = this.byPath.get(c.toLowerCase());
      if (hit) return hit;
    }
    // exported files often reference absolute paths of the author's machine (C:\Users\…\wood.png)
    const name = (clean.split("/").pop() ?? clean).toLowerCase();
    return this.byName.get(name) ?? null;
  }

  main(): PackageEntry | null {
    for (const ext of MAIN_EXT) {
      // shallowest first: a zip may contain extra copies in sub folders
      const list = this.entries
        .filter((e) => extOf(e.path) === ext)
        .sort((a, b) => a.path.split("/").length - b.path.split("/").length);
      if (list[0]) return list[0];
    }
    return null;
  }
}

/** Files from an `<input type=file multiple>` (optionally `webkitdirectory`) or a drop, zips expanded. */
export async function collectEntries(files: Iterable<File>): Promise<PackageEntry[]> {
  const out: PackageEntry[] = [];
  for (const f of files) {
    const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
    if (extOf(f.name) === "zip") out.push(...(await unzip(f)));
    else out.push({ path: stripRoot(rel), data: f });
  }
  return out;
}

/** "MyModel/scene.gltf" (folder pick) → "scene.gltf"; keeps sub folders such as "textures/". */
function stripRoot(rel: string): string {
  const parts = normalizePath(rel).split("/");
  return parts.length > 1 ? parts.slice(1).join("/") : (parts[0] ?? rel);
}

async function unzip(file: Blob): Promise<PackageEntry[]> {
  const { unzipSync } = await import("three/addons/libs/fflate.module.js");
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(await file.arrayBuffer()));
  } catch (e) {
    throw new ModelPackageError(`zip: ${e instanceof Error ? e.message : String(e)}`);
  }
  return Object.entries(files)
    .filter(([path, data]) => data.length > 0 && !path.endsWith("/") && !path.startsWith("__MACOSX/"))
    .map(([path, data]) => ({
      path: normalizePath(path),
      data: new Blob([data as Uint8Array<ArrayBuffer>]),
    }));
}

/**
 * Opens a folder picker (`webkitdirectory`; the user may also cancel). Must run during a user activation,
 * e.g. right after a button click. Resolves with the picked files, or [] when cancelled.
 */
export function pickFiles(doc: Document): Promise<File[]> {
  return new Promise((resolve) => {
    const input = doc.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.setAttribute("webkitdirectory", "");
    input.dataset.testid = "model-folder-prompt";
    input.style.display = "none";
    const done = (files: File[]) => {
      input.remove();
      resolve(files);
    };
    input.addEventListener("change", () => done(input.files ? [...input.files] : []), { once: true });
    input.addEventListener("cancel", () => done([]), { once: true });
    doc.body.append(input);
    input.click();
  });
}

// ------------------------------------------------------------------ entry point

/**
 * Builds a self-contained GLB from the picked files. Throws `ModelPackageError` when no model file is
 * present or a geometry buffer is missing; missing textures only produce a warning (`missing`).
 */
export async function packModel(files: Iterable<File>, opts: { main?: string } = {}): Promise<PackedModel> {
  const set = new FileSet(await collectEntries(files));
  // `main`: the model the user chose in the folder summary (a path relative to the picked folder)
  const main = opts.main ? (set.entries.find((e) => e.path === opts.main) ?? null) : set.main();
  if (opts.main && !main) throw new ModelPackageError(`${opts.main}: not among the picked files`);
  if (!main) throw new ModelPackageError("no .glb, .gltf or .obj file");
  const ext = extOf(main.path) as MainExt;
  const base = (main.path.split("/").pop() ?? "model").replace(/\.[^.]+$/, "") || "model";
  const out = (bytes: BlobPart, missing: string[]): PackedModel => ({
    file: new File([bytes], `${base}.glb`, { type: "model/gltf-binary" }),
    missing,
  });
  if (ext === "glb") {
    const bytes = new Uint8Array(await main.data.arrayBuffer());
    if (readU32(bytes, 0) !== GLB_MAGIC) throw new ModelPackageError(`${main.path}: not a GLB file`);
    return out(bytes, []);
  }
  if (ext === "gltf") {
    const { glb, missing } = await gltfToGlb(await main.data.text(), main.path, set);
    return out(glb, missing);
  }
  const { glb, missing } = ext === "fbx" ? await fbxToGlb(main, set) : await objToGlb(main, set);
  return out(glb, missing);
}

// ------------------------------------------------------------------ glTF → GLB

const GLB_MAGIC = 0x46546c67; // "glTF"
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

const readU32 = (b: Uint8Array, at: number): number =>
  b.length >= at + 4 ? new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(at, true) : 0;

const align4 = (n: number): number => (n + 3) & ~3;

function decodeDataUri(uri: string): { bytes: Uint8Array; mime: string } | null {
  const m = /^data:([^;,]*)((?:;[^;,]*)*?)(;base64)?,(.*)$/s.exec(uri);
  if (!m) return null;
  const payload = m[4] ?? "";
  const bytes = m[3]
    ? Uint8Array.from(atob(payload), (c) => c.charCodeAt(0))
    : new TextEncoder().encode(decodeURIComponent(payload));
  return { bytes, mime: m[1] || "application/octet-stream" };
}

interface GltfJson {
  buffers?: Array<{ uri?: string; byteLength: number; extensions?: Record<string, unknown> }>;
  bufferViews?: Array<{
    buffer: number;
    byteOffset?: number;
    byteLength: number;
    extensions?: Record<string, { buffer?: number; byteOffset?: number } | undefined>;
  }>;
  images?: Array<{ uri?: string; mimeType?: string; bufferView?: number; name?: string }>;
  [key: string]: unknown;
}

/**
 * Moves every external or data-URI buffer and image of a .gltf into a single BIN chunk. Buffers without
 * a uri (EXT_meshopt_compression fallback buffers) are kept as they are.
 */
export async function gltfToGlb(
  jsonText: string,
  gltfPath: string,
  set: FileSet,
): Promise<{ glb: Uint8Array<ArrayBuffer>; missing: string[] }> {
  let json: GltfJson;
  try {
    json = JSON.parse(jsonText) as GltfJson;
  } catch {
    throw new ModelPackageError(`${gltfPath}: invalid JSON`);
  }
  const missing: string[] = [];
  const parts: Uint8Array[] = [];
  let length = 0;
  const append = (bytes: Uint8Array): number => {
    const at = length;
    parts.push(bytes);
    length = align4(at + bytes.length);
    return at;
  };
  const read = async (uri: string): Promise<{ bytes: Uint8Array; mime: string } | null> => {
    if (uri.startsWith("data:")) return decodeDataUri(uri);
    // absolute references (some exporters / CDNs write them) are fetched from their server
    if (/^https?:\/\//i.test(uri)) {
      try {
        const res = await fetch(uri);
        if (!res.ok) return null;
        const type = res.headers.get("content-type") ?? "";
        return {
          bytes: new Uint8Array(await res.arrayBuffer()),
          mime: type.startsWith("image/") ? type : "",
        };
      } catch {
        return null;
      }
    }
    const hit = set.find(uri, gltfPath);
    if (!hit) return null;
    return { bytes: new Uint8Array(await hit.data.arrayBuffer()), mime: MIME_BY_EXT[extOf(hit.path)] ?? "" };
  };

  // buffers: the ones with data go into the BIN chunk (index 0), the rest keep their own index
  const oldBuffers = json.buffers ?? [];
  const offsets: Array<number | null> = [];
  const keptBuffers: GltfJson["buffers"] & object = [];
  const remap: number[] = [];
  const bin = { index: 0 };
  keptBuffers.push({ byteLength: 0 }); // placeholder for the BIN buffer
  for (const [i, b] of oldBuffers.entries()) {
    if (!b.uri) {
      offsets[i] = null;
      remap[i] = keptBuffers.length;
      keptBuffers.push(b);
      continue;
    }
    const got = await read(b.uri);
    if (!got) {
      missing.push(b.uri);
      offsets[i] = null;
      remap[i] = bin.index;
      continue;
    }
    offsets[i] = append(got.bytes.subarray(0, b.byteLength || got.bytes.length));
    remap[i] = bin.index;
  }
  const missingBuffers = [...missing];
  if (missingBuffers.length) {
    // list the textures too, so the user is asked for everything at once
    const missingImages: string[] = [];
    for (const img of json.images ?? [])
      if (img.uri && !img.uri.startsWith("data:") && !(await read(img.uri))) missingImages.push(img.uri);
    throw new ModelPackageError(
      `missing geometry file(s): ${missingBuffers.join(", ")}. Select the .gltf together with its files (or the whole folder / a .zip).`,
      [...missingBuffers, ...missingImages],
      true,
    );
  }

  for (const bv of json.bufferViews ?? []) {
    const old = bv.buffer;
    bv.buffer = remap[old] ?? old;
    const off = offsets[old];
    if (off) bv.byteOffset = (bv.byteOffset ?? 0) + off;
    // EXT_meshopt_compression keeps the compressed data in its own buffer reference
    for (const ext of Object.values(bv.extensions ?? {})) {
      if (ext && typeof ext.buffer === "number") {
        const o = ext.buffer;
        ext.buffer = remap[o] ?? o;
        const eo = offsets[o];
        if (eo) ext.byteOffset = (ext.byteOffset ?? 0) + eo;
      }
    }
  }

  json.bufferViews ??= [];
  for (const img of json.images ?? []) {
    if (!img.uri) continue;
    let got = await read(img.uri);
    if (!got) {
      missing.push(img.uri);
      got = { bytes: PLACEHOLDER_PNG, mime: "image/png" };
    }
    const mime = img.mimeType || got.mime || MIME_BY_EXT[extOf(img.uri)] || "image/png";
    const at = append(got.bytes);
    img.bufferView =
      json.bufferViews.push({ buffer: bin.index, byteOffset: at, byteLength: got.bytes.length }) - 1;
    img.mimeType = got.bytes === PLACEHOLDER_PNG ? "image/png" : mime;
    delete img.uri;
  }

  const binary = new Uint8Array(align4(length));
  let at = 0;
  for (const p of parts) {
    binary.set(p, at);
    at = align4(at + p.length);
  }
  if (binary.length > 0) {
    keptBuffers[0] = { byteLength: binary.length };
    json.buffers = keptBuffers;
  } else if (keptBuffers.length > 1) {
    // only uri-less buffers: keep an empty BIN buffer so indices stay valid
    keptBuffers[0] = { byteLength: 0 };
    json.buffers = keptBuffers;
  } else {
    delete json.buffers;
  }
  return { glb: encodeGlb(json, binary), missing };
}

export function encodeGlb(json: unknown, binary: Uint8Array): Uint8Array<ArrayBuffer> {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jsonLen = align4(jsonBytes.length);
  const binLen = align4(binary.length);
  const total = 12 + 8 + jsonLen + (binLen > 0 ? 8 + binLen : 0);
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, GLB_MAGIC, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonLen, true);
  dv.setUint32(16, CHUNK_JSON, true);
  out.set(jsonBytes, 20);
  out.fill(0x20, 20 + jsonBytes.length, 20 + jsonLen); // JSON padding: spaces
  if (binLen > 0) {
    const b = 20 + jsonLen;
    dv.setUint32(b, binLen, true);
    dv.setUint32(b + 4, CHUNK_BIN, true);
    out.set(binary, b + 8);
  }
  return out;
}

/** Reads the JSON chunk of a GLB (tests, diagnostics). */
export function decodeGlbJson(glb: Uint8Array): unknown {
  if (readU32(glb, 0) !== GLB_MAGIC) throw new Error("not a GLB");
  const len = readU32(glb, 12);
  return JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + len)));
}

// ------------------------------------------------------------------ OBJ → GLB

async function objToGlb(main: PackageEntry, set: FileSet): Promise<{ glb: ArrayBuffer; missing: string[] }> {
  const { buildObj } = await import("../runtime/loaders");
  const text = await main.data.text();
  const missing: string[] = [];
  const blobUrls: string[] = [];
  const urlFor = (entry: PackageEntry): string => {
    const u = URL.createObjectURL(entry.data);
    blobUrls.push(u);
    return u;
  };
  // material library: `mtllib` first, then an .mtl with the same name, then the only .mtl present
  const lib = /^mtllib\s+(.+?)\s*$/m.exec(text)?.[1];
  const mtlEntry =
    (lib ? set.find(lib, main.path) : null) ??
    set.find(main.path.replace(/\.obj$/i, ".mtl"), "") ??
    (set.entries.filter((e) => extOf(e.path) === "mtl").length === 1
      ? (set.entries.find((e) => extOf(e.path) === "mtl") ?? null)
      : null);
  if (lib && !mtlEntry) missing.push(lib);
  try {
    const root: Object3D = await buildObj(text, {
      mtlText: mtlEntry ? await mtlEntry.data.text() : null,
      texture: (file) => {
        const hit = set.find(file, mtlEntry?.path ?? main.path);
        if (!hit) {
          missing.push(file);
          return null;
        }
        return urlFor(hit);
      },
    });
    // OBJ geometry is unindexed (3 vertices per triangle): sharing vertices is lossless and makes the file
    // ~2.5× smaller and cheaper to draw
    await optimizeScene(root, {});
    return { glb: await exportGlb(root, []), missing };
  } finally {
    for (const u of blobUrls) URL.revokeObjectURL(u);
  }
}

// ------------------------------------------------------------------ FBX → GLB

async function fbxToGlb(main: PackageEntry, set: FileSet): Promise<{ glb: ArrayBuffer; missing: string[] }> {
  const { parseFbx, toStandardMaterials } = await import("./fbx");
  const blobUrls: string[] = [];
  try {
    let fbx;
    try {
      fbx = await parseFbx(
        await main.data.arrayBuffer(),
        (name) => {
          const hit = set.find(name, main.path);
          if (!hit) return null;
          const u = URL.createObjectURL(hit.data);
          blobUrls.push(u);
          return u;
        },
        { wait: true },
      );
    } catch (e) {
      throw new ModelPackageError(`${main.path}: ${e instanceof Error ? e.message : String(e)}`);
    }
    toStandardMaterials(fbx.root);
    await optimizeScene(fbx.root, {});
    return { glb: await exportGlb(fbx.root, fbx.clips), missing: fbx.missing };
  } finally {
    for (const u of blobUrls) URL.revokeObjectURL(u);
  }
}

// ------------------------------------------------------------------ heavy models

/** Above this many triangles the editor offers to simplify the model (scrolling stays smooth). */
export const HEAVY_TRIANGLES = 150_000;
/** Triangle budget used when simplifying. */
export const TARGET_TRIANGLES = 80_000;

/** Triangle count of a GLB, from its accessors (no geometry is decoded). */
export function glbTriangles(glb: Uint8Array): number {
  const j = decodeGlbJson(glb) as {
    meshes?: Array<{
      primitives: Array<{ mode?: number; indices?: number; attributes: { POSITION?: number } }>;
    }>;
    accessors?: Array<{ count: number }>;
  };
  let n = 0;
  for (const m of j.meshes ?? [])
    for (const p of m.primitives) {
      if (p.mode !== undefined && p.mode !== 4) continue; // triangles only
      const acc = p.indices ?? p.attributes.POSITION;
      n += acc === undefined ? 0 : Math.floor((j.accessors?.[acc]?.count ?? 0) / 3);
    }
  return n;
}

async function exportGlb(root: Object3D, clips: import("three").AnimationClip[]): Promise<ArrayBuffer> {
  const { GLTFExporter } = await import("three/addons/exporters/GLTFExporter.js");
  const result = await new GLTFExporter().parseAsync(root, {
    binary: true,
    onlyVisible: false,
    animations: clips,
  });
  if (!(result instanceof ArrayBuffer)) throw new ModelPackageError("GLB export failed");
  return result;
}

/**
 * Shares identical vertices (lossless) and, with `maxTriangles`, simplifies meshes towards that budget
 * (meshoptimizer; UV seams and open borders are kept so textures stay in place). Returns the triangle
 * count after the change.
 */
async function optimizeScene(root: Object3D, opts: { maxTriangles?: number }): Promise<number> {
  const { Mesh } = await import("three");
  const { mergeVertices } = await import("three/addons/utils/BufferGeometryUtils.js");
  const meshes: import("three").Mesh[] = [];
  root.traverse((o) => {
    if (o instanceof Mesh) meshes.push(o as import("three").Mesh);
  });
  const triCount = (g: import("three").BufferGeometry) =>
    Math.floor((g.index ? g.index.count : (g.attributes.position?.count ?? 0)) / 3);
  for (const m of meshes) if (!m.geometry.index) m.geometry = mergeVertices(m.geometry);
  const total = meshes.reduce((n, m) => n + triCount(m.geometry), 0);
  if (!opts.maxTriangles || total <= opts.maxTriangles) return total;

  const { MeshoptSimplifier } = await import("three/addons/libs/meshopt_simplifier.module.js");
  await MeshoptSimplifier.ready;
  const ratio = Math.max(0.05, opts.maxTriangles / total);
  let after = 0;
  for (const m of meshes) {
    const g = m.geometry;
    const index = g.index;
    const pos = g.attributes.position;
    if (!index || !pos || triCount(g) < 2000) {
      after += triCount(g);
      continue;
    }
    // positions may be interleaved or quantized: read them through the attribute
    const positions = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      positions[i * 3] = pos.getX(i);
      positions[i * 3 + 1] = pos.getY(i);
      positions[i * 3 + 2] = pos.getZ(i);
    }
    const target = Math.max(3, Math.floor((index.count / 3) * ratio) * 3);
    const [out] = MeshoptSimplifier.simplify(Uint32Array.from(index.array), positions, 3, target, 0.02, [
      "LockBorder",
    ]);
    const simplified = g.clone();
    simplified.setIndex(Array.from(out));
    m.geometry = simplified;
    g.dispose();
    after += out.length / 3;
  }
  return after;
}

/**
 * Makes a heavy GLB lighter: shares vertices and simplifies towards `maxTriangles`. Materials, textures,
 * animations and skins are kept (the model is re-exported through three.js).
 */
export async function optimizeModel(
  file: File,
  maxTriangles = TARGET_TRIANGLES,
): Promise<{ file: File; before: number; after: number }> {
  const before = glbTriangles(new Uint8Array(await file.arrayBuffer()));
  const { loadModel } = await import("../runtime/loaders");
  const url = URL.createObjectURL(file);
  try {
    const { root, clips } = await loadModel(url, () => undefined);
    const after = await optimizeScene(root, { maxTriangles });
    const glb = await exportGlb(root, clips);
    return { file: new File([glb], file.name, { type: "model/gltf-binary" }), before, after };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** True when re-exporting would lose data three.js cannot write back (GPU-compressed KTX2 textures). */
export function canOptimize(glb: Uint8Array): boolean {
  const j = decodeGlbJson(glb) as { extensionsUsed?: string[] };
  return !(j.extensionsUsed ?? []).includes("KHR_texture_basisu");
}
