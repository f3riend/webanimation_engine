/**
 * Smaller textures for uploaded models. Downloaded models often carry 4K PNG textures (tens of MB) that
 * make the page slow to open. The images inside a GLB are decoded, scaled down to at most
 * SHRINK_MAX_SIDE pixels and re-encoded as WebP (`EXT_texture_webp`, read by three's GLTFLoader); the BIN
 * chunk is rebuilt around them. Geometry and animation bytes are copied unchanged.
 */
import { decodeGlbJson, encodeGlb } from "./modelPackage";

export const SHRINK_MAX_SIDE = 2048;
export const SHRINK_MAX_BYTES = 4 * 1024 * 1024;
const WEBP_QUALITY = 0.85;
const WEBP = "EXT_texture_webp";
/** Models whose bytes cannot simply be moved around, or whose textures are already GPU-compressed. */
const SKIP_EXTENSIONS = ["EXT_meshopt_compression", "KHR_meshopt_compression", "KHR_texture_basisu"];
const RASTER = ["image/png", "image/jpeg", "image/webp"];

export interface TextureStats {
  count: number;
  bytes: number;
  maxSide: number;
}

/** Re-encodes one image: at most `maxSide` pixels on its longest side, WebP when the browser can write it. */
export type Encoder = (
  bytes: Uint8Array,
  mime: string,
  maxSide: number,
) => Promise<{ bytes: Uint8Array; mime: string } | null>;

interface GlbJson {
  images?: Array<{ bufferView?: number; mimeType?: string; uri?: string }>;
  textures?: Array<{ source?: number; extensions?: Record<string, unknown> }>;
  bufferViews?: Array<{ buffer: number; byteOffset?: number; byteLength: number }>;
  buffers?: Array<{ byteLength: number; uri?: string }>;
  extensionsUsed?: string[];
  extensionsRequired?: string[];
}

/** Width and height from a PNG, JPEG or WebP header (no decoding), null for anything else. */
export function imageSize(b: Uint8Array): { width: number; height: number } | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[12] === 0x49 && b[13] === 0x48)
    return { width: dv.getUint32(16), height: dv.getUint32(20) };
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let at = 2;
    while (at + 9 <= b.length) {
      if (b[at] !== 0xff) return null;
      const marker = dv.getUint8(at + 1);
      // SOF0…SOF15 except DHT (C4), JPG (C8) and DAC (CC)
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
        return { width: dv.getUint16(at + 7), height: dv.getUint16(at + 5) };
      at += 2 + dv.getUint16(at + 2);
    }
    return null;
  }
  const riffWebp = b[0] === 0x52 && b[8] === 0x57 && b[12] === 0x56 && b[13] === 0x50 && b[14] === 0x38;
  if (b.length >= 30 && riffWebp) {
    const u24 = (at: number) => dv.getUint16(at, true) | (dv.getUint8(at + 2) << 16);
    const kind = String.fromCharCode(dv.getUint8(15));
    if (kind === "X") return { width: u24(24) + 1, height: u24(27) + 1 };
    if (kind === " ")
      return { width: dv.getUint16(26, true) & 0x3fff, height: dv.getUint16(28, true) & 0x3fff };
    if (kind === "L") {
      const bits = dv.getUint32(21, true);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
  }
  return null;
}

function split(glb: Uint8Array): { json: GlbJson; bin: Uint8Array } {
  const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  const jsonLen = dv.getUint32(12, true);
  const binAt = 20 + jsonLen;
  const binLen = glb.length >= binAt + 8 ? dv.getUint32(binAt, true) : 0;
  return { json: decodeGlbJson(glb) as GlbJson, bin: glb.subarray(binAt + 8, binAt + 8 + binLen) };
}

const viewBytes = (json: GlbJson, bin: Uint8Array, index: number): Uint8Array | null => {
  const v = json.bufferViews?.[index];
  if (!v || v.buffer !== 0) return null;
  const at = v.byteOffset ?? 0;
  return bin.subarray(at, at + v.byteLength);
};

/** Embedded raster images of a GLB: how many, how many bytes, the longest side. */
export function textureStats(glb: Uint8Array): TextureStats {
  const { json, bin } = split(glb);
  const stats: TextureStats = { count: 0, bytes: 0, maxSide: 0 };
  for (const img of json.images ?? []) {
    if (img.bufferView === undefined) continue;
    const bytes = viewBytes(json, bin, img.bufferView);
    if (!bytes) continue;
    stats.count++;
    stats.bytes += bytes.length;
    const size = imageSize(bytes);
    if (size) stats.maxSide = Math.max(stats.maxSide, size.width, size.height);
  }
  return stats;
}

function canRewrite(json: GlbJson): boolean {
  const used = json.extensionsUsed ?? [];
  if (SKIP_EXTENSIONS.some((e) => used.includes(e))) return false;
  // only the GLB's own BIN chunk can be rebuilt
  return (json.buffers ?? []).length <= 1 && !(json.buffers ?? []).some((b) => b.uri);
}

/** True when the model's textures are big enough to be worth shrinking (and the GLB can be rewritten). */
export function shouldShrink(glb: Uint8Array): boolean {
  if (!canRewrite(split(glb).json)) return false;
  const s = textureStats(glb);
  return s.count > 0 && (s.bytes > SHRINK_MAX_BYTES || s.maxSide > SHRINK_MAX_SIDE);
}

/** Decodes with createImageBitmap, scales on the GPU, encodes with a canvas. */
export const browserEncoder: Encoder = async (bytes, mime, maxSide) => {
  const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime });
  const decode = { colorSpaceConversion: "none", premultiplyAlpha: "none" } as const;
  const probe = await createImageBitmap(blob, decode);
  const scale = Math.min(1, maxSide / Math.max(probe.width, probe.height));
  const w = Math.max(1, Math.round(probe.width * scale));
  const h = Math.max(1, Math.round(probe.height * scale));
  let bitmap = probe;
  if (scale < 1) {
    probe.close();
    bitmap = await createImageBitmap(blob, {
      ...decode,
      resizeWidth: w,
      resizeHeight: h,
      resizeQuality: "high",
    });
  }
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  let out = await canvas.convertToBlob({ type: "image/webp", quality: WEBP_QUALITY });
  if (out.type !== "image/webp") {
    // this browser cannot write WebP: only a smaller size helps, in the original format
    if (scale === 1) return null;
    const keep = mime === "image/jpeg" ? "image/jpeg" : "image/png";
    out = await canvas.convertToBlob({ type: keep, quality: WEBP_QUALITY });
  }
  return { bytes: new Uint8Array(await out.arrayBuffer()), mime: out.type };
};

/**
 * Shrinks every embedded raster image of a GLB. An image is replaced only when the new one is smaller in
 * bytes or in pixels. Returns the input unchanged when nothing got better or the GLB cannot be rewritten.
 */
export async function shrinkTextures(
  glb: Uint8Array,
  encode: Encoder = browserEncoder,
): Promise<{ glb: Uint8Array<ArrayBuffer>; before: number; after: number }> {
  const same = { glb: glb as Uint8Array<ArrayBuffer>, before: glb.length, after: glb.length };
  const { json, bin } = split(glb);
  if (!canRewrite(json)) return same;
  const replaced = new Map<number, Uint8Array>(); // bufferView → new bytes
  const webpImages = new Set<number>();
  for (const [i, img] of (json.images ?? []).entries()) {
    if (img.bufferView === undefined) continue;
    const bytes = viewBytes(json, bin, img.bufferView);
    const mime = img.mimeType ?? "";
    if (!bytes || !RASTER.includes(mime)) continue;
    let got: Awaited<ReturnType<Encoder>>;
    try {
      got = await encode(bytes, mime, SHRINK_MAX_SIDE);
    } catch {
      continue; // an image the browser cannot decode stays as it is
    }
    if (!got) continue;
    const was = imageSize(bytes);
    const now = imageSize(got.bytes);
    const resized = !!was && !!now && Math.max(now.width, now.height) < Math.max(was.width, was.height);
    if (got.bytes.length >= bytes.length && !resized) continue;
    replaced.set(img.bufferView, got.bytes);
    img.mimeType = got.mime;
    if (got.mime === "image/webp" && mime !== "image/webp") webpImages.add(i);
  }
  if (!replaced.size) return same;

  // rebuild the BIN chunk view by view, keeping every view 4-byte aligned
  const views = json.bufferViews ?? [];
  const parts: Array<{ at: number; bytes: Uint8Array }> = [];
  let length = 0;
  views.forEach((v, index) => {
    if (v.buffer !== 0) return;
    const bytes = replaced.get(index) ?? viewBytes(json, bin, index) ?? new Uint8Array();
    const at = (length + 3) & ~3;
    parts.push({ at, bytes });
    v.byteOffset = at;
    v.byteLength = bytes.length;
    length = at + bytes.length;
  });
  const out = new Uint8Array((length + 3) & ~3);
  for (const p of parts) out.set(p.bytes, p.at);
  if (json.buffers?.[0]) json.buffers[0].byteLength = out.length;

  if (webpImages.size) {
    for (const tex of json.textures ?? []) {
      if (tex.source === undefined || !webpImages.has(tex.source)) continue;
      tex.extensions = { ...tex.extensions, [WEBP]: { source: tex.source } };
      delete tex.source;
    }
    json.extensionsUsed = [...new Set([...(json.extensionsUsed ?? []), WEBP])];
    json.extensionsRequired = [...new Set([...(json.extensionsRequired ?? []), WEBP])];
  }
  const result = encodeGlb(json, out);
  return { glb: result, before: glb.length, after: result.length };
}
