/**
 * What is inside a picked model folder (or .zip), like `tree -L 4`: the files as a tree, the models
 * found, each model's animations and textures (embedded / next to it / missing), 3D files in formats that
 * cannot be loaded, and images no model uses. Only headers are read (the JSON chunk of a .glb, the .gltf
 * JSON, the .obj / .mtl references), so even a large model is scanned in milliseconds.
 */
import { parseMtl } from "../runtime/loaders";
import { PLACEHOLDER_IMAGE, parseFbx } from "./fbx";
import { FileSet, MAIN_EXT, MIME_BY_EXT, extOf, type MainExt, type PackageEntry } from "./modelPackage";

/** Files deeper than this many levels below the picked folder are left out of the report. */
export const SCAN_DEPTH = 4;

const UNSUPPORTED_3D = new Set([
  "blend", "3ds", "max", "c4d", "dae", "stl", "ply", "usd", "usdz", "usdc", "abc", "ma", "mb",
  "x3d", "lwo",
]); // prettier-ignore

export const isUnsupported3d = (path: string): boolean => UNSUPPORTED_3D.has(extOf(path));
const isImage = (path: string): boolean => extOf(path) in MIME_BY_EXT;
const isModel = (path: string): boolean => (MAIN_EXT as readonly string[]).includes(extOf(path));

export type TreeKind = "dir" | "model" | "unsupported" | "image" | "other";

export interface TreeNode {
  name: string;
  /** path relative to the picked folder ("" for the root) */
  path: string;
  dir: boolean;
  kind: TreeKind;
  children: TreeNode[];
}

export interface ScanModel {
  path: string;
  format: MainExt;
  animations: string[];
  /** images stored inside the model file */
  embeddedTextures: number;
  /** picked image files the model uses (paths in the folder) */
  externalTextures: string[];
  /** referenced files that were not picked (geometry buffers first, then images), as written in the model */
  missing: string[];
  /** uses the legacy KHR_materials_pbrSpecularGlossiness materials (converted approximately) */
  specGloss: boolean;
}

export interface ScanReport {
  /** name of the picked folder or .zip */
  root: string;
  tree: TreeNode;
  models: ScanModel[];
  unsupported: string[];
  /** images in the folder that no model uses (e.g. copies of textures already inside a .glb) */
  unusedImages: string[];
  /** files left out because they are deeper than SCAN_DEPTH */
  skippedDeep: number;
}

interface GltfJson {
  buffers?: Array<{ uri?: string }>;
  images?: Array<{ uri?: string; bufferView?: number }>;
  animations?: Array<{ name?: string }>;
  extensionsUsed?: string[];
}

const SPEC_GLOSS = "KHR_materials_pbrSpecularGlossiness";

/** The JSON chunk of a .glb, read without touching the BIN chunk. */
async function glbJson(data: Blob): Promise<GltfJson | null> {
  const head = new DataView(await data.slice(0, 20).arrayBuffer());
  if (head.byteLength < 20 || head.getUint32(0, true) !== 0x46546c67) return null;
  const len = head.getUint32(12, true);
  try {
    return JSON.parse(await data.slice(20, 20 + len).text()) as GltfJson;
  } catch {
    return null;
  }
}

async function scanGltf(e: PackageEntry, format: "glb" | "gltf", set: FileSet): Promise<ScanModel> {
  let json: GltfJson | null;
  if (format === "glb") json = await glbJson(e.data);
  else {
    try {
      json = JSON.parse(await e.data.text()) as GltfJson;
    } catch {
      json = null;
    }
  }
  const model: ScanModel = {
    path: e.path,
    format,
    animations: [],
    embeddedTextures: 0,
    externalTextures: [],
    missing: [],
    specGloss: false,
  };
  if (!json) return model;
  model.animations = (json.animations ?? []).map((a, i) => a.name || `Animation ${i + 1}`);
  model.specGloss = (json.extensionsUsed ?? []).includes(SPEC_GLOSS);
  const external = (uri: string | undefined): uri is string =>
    !!uri && !uri.startsWith("data:") && !/^https?:\/\//i.test(uri);
  for (const b of json.buffers ?? [])
    if (external(b.uri) && !set.find(b.uri, e.path)) model.missing.push(b.uri);
  for (const img of json.images ?? []) {
    if (!external(img.uri)) {
      model.embeddedTextures++;
      continue;
    }
    const hit = set.find(img.uri, e.path);
    if (hit) model.externalTextures.push(hit.path);
    else model.missing.push(img.uri);
  }
  return model;
}

async function scanObj(e: PackageEntry, set: FileSet): Promise<ScanModel> {
  const model: ScanModel = {
    path: e.path,
    format: "obj",
    animations: [],
    embeddedTextures: 0,
    externalTextures: [],
    missing: [],
    specGloss: false,
  };
  const text = await e.data.text();
  const lib = /^mtllib\s+(.+?)\s*$/m.exec(text)?.[1];
  const mtl = (lib ? set.find(lib, e.path) : null) ?? set.find(e.path.replace(/\.obj$/i, ".mtl"), "");
  if (lib && !mtl) model.missing.push(lib);
  if (!mtl) return model;
  for (const m of parseMtl(await mtl.data.text()).values())
    for (const file of [m.map, m.metalnessMap, m.roughnessMap, m.normalMap]) {
      if (!file) continue;
      const hit = set.find(file, mtl.path);
      if (hit) {
        if (!model.externalTextures.includes(hit.path)) model.externalTextures.push(hit.path);
      } else if (!model.missing.includes(file)) model.missing.push(file);
    }
  return model;
}

async function scanFbx(e: PackageEntry, set: FileSet): Promise<ScanModel> {
  const model: ScanModel = {
    path: e.path,
    format: "fbx",
    animations: [],
    embeddedTextures: 0,
    externalTextures: [],
    missing: [],
    specGloss: false,
  };
  try {
    // textures are only looked up, never decoded: the placeholder stands in for every found file
    const fbx = await parseFbx(await e.data.arrayBuffer(), (name) => {
      const hit = set.find(name, e.path);
      if (hit && !model.externalTextures.includes(hit.path)) model.externalTextures.push(hit.path);
      return hit ? PLACEHOLDER_IMAGE : null;
    });
    model.animations = fbx.clips.map((c, i) => c.name || `Animation ${i + 1}`);
    model.embeddedTextures = fbx.embedded;
    model.missing = fbx.missing;
  } catch {
    // not a readable FBX: still listed, loading it will report the error
  }
  return model;
}

function kindOf(path: string): TreeKind {
  if (isModel(path)) return "model";
  if (isUnsupported3d(path)) return "unsupported";
  if (isImage(path)) return "image";
  return "other";
}

function buildTree(root: string, paths: string[]): TreeNode {
  const top: TreeNode = { name: root, path: "", dir: true, kind: "dir", children: [] };
  for (const p of paths) {
    const parts = p.split("/");
    let node = top;
    parts.forEach((name, i) => {
      const path = parts.slice(0, i + 1).join("/");
      const dir = i < parts.length - 1;
      let child = node.children.find((c) => c.name === name && c.dir === dir);
      if (!child) {
        child = { name, path, dir, kind: dir ? "dir" : kindOf(p), children: [] };
        node.children.push(child);
      }
      node = child;
    });
  }
  const sort = (n: TreeNode): void => {
    // folders first, then by name (like `tree --dirsfirst`)
    n.children.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
    n.children.forEach(sort);
  };
  sort(top);
  return top;
}

/**
 * Scans the picked entries (paths relative to the picked folder, see `collectEntries`). `root` is the
 * folder's or .zip's name, shown at the top of the tree.
 */
export async function scanEntries(entries: PackageEntry[], root: string): Promise<ScanReport> {
  const inRange = entries.filter((e) => e.path.split("/").length <= SCAN_DEPTH);
  // references resolve against everything picked, also files deeper than the report shows
  const set = new FileSet(entries);
  const models: ScanModel[] = [];
  for (const e of inRange) {
    const ext = extOf(e.path);
    if (ext === "glb" || ext === "gltf") models.push(await scanGltf(e, ext, set));
    else if (ext === "obj") models.push(await scanObj(e, set));
    else if (ext === "fbx") models.push(await scanFbx(e, set));
  }
  const used = new Set(models.flatMap((m) => m.externalTextures));
  return {
    root,
    tree: buildTree(
      root,
      inRange.map((e) => e.path),
    ),
    models,
    unsupported: inRange.map((e) => e.path).filter(isUnsupported3d),
    unusedImages: inRange.map((e) => e.path).filter((p) => isImage(p) && !used.has(p)),
    skippedDeep: entries.length - inRange.length,
  };
}
