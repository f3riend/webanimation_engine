import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodeGlbJson, encodeGlb } from "../../src/editor/modelPackage";
import {
  SHRINK_MAX_SIDE,
  imageSize,
  shouldShrink,
  shrinkTextures,
  textureStats,
  type Encoder,
} from "../../src/editor/textureShrink";

const fox = new Uint8Array(readFileSync("test-assets/models/fox/Fox.glb"));
const png = new Uint8Array(readFileSync("test-assets/models/quad-fbx/textures/checker.png"));

interface Json {
  images: Array<{ bufferView: number; mimeType: string }>;
  textures: Array<{ source?: number; extensions?: Record<string, { source: number }> }>;
  bufferViews: Array<{ buffer: number; byteOffset?: number; byteLength: number }>;
  buffers: Array<{ byteLength: number }>;
  extensionsUsed?: string[];
  extensionsRequired?: string[];
}

function split(glb: Uint8Array): { json: Json; bin: Uint8Array } {
  const jsonLen = new DataView(glb.buffer, glb.byteOffset).getUint32(12, true);
  return { json: decodeGlbJson(glb) as Json, bin: glb.subarray(20 + jsonLen + 8) };
}

/** Bytes of every buffer view that is not an image (geometry, animation). */
function nonImageViews(glb: Uint8Array): Uint8Array[] {
  const { json, bin } = split(glb);
  const imageViews = new Set(json.images.map((i) => i.bufferView));
  return json.bufferViews
    .filter((_, i) => !imageViews.has(i))
    .map((v) => bin.slice(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength));
}

/** A fake PNG: only the signature and IHDR, enough for imageSize. */
function pngHeader(width: number, height: number): Uint8Array {
  const b = new Uint8Array(33);
  b.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  const dv = new DataView(b.buffer);
  dv.setUint32(16, width);
  dv.setUint32(20, height);
  return b;
}

/** Fox with its only image replaced by `bytes` (appended to the BIN chunk). */
function foxWithImage(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const { json, bin } = split(fox);
  const at = (bin.length + 3) & ~3;
  const out = new Uint8Array(at + bytes.length);
  out.set(bin);
  out.set(bytes, at);
  json.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: bytes.length });
  json.images[0]!.bufferView = json.bufferViews.length - 1;
  json.images[0]!.mimeType = "image/png";
  json.buffers[0]!.byteLength = out.length;
  return encodeGlb(json, out);
}

describe("imageSize", () => {
  it("reads PNG, JPEG and WebP headers", () => {
    expect(imageSize(png)).toEqual({ width: 64, height: 64 });
    expect(imageSize(pngHeader(3000, 1500))).toEqual({ width: 3000, height: 1500 });
    // JPEG: SOI, an APP0 segment, then SOF0 with height 300, width 400
    const jpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0x2c, 0x01, 0x90,
    ]);
    expect(imageSize(jpeg)).toEqual({ width: 400, height: 300 });
    // WebP VP8X: canvas 1000×500 stored minus one, 24-bit little endian
    const webp = new Uint8Array(30);
    webp.set([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80, 86, 80, 56, 88]);
    webp.set([0xe7, 0x03, 0x00, 0xf3, 0x01, 0x00], 24);
    expect(imageSize(webp)).toEqual({ width: 1000, height: 500 });
    expect(imageSize(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});

describe("textureStats / shouldShrink", () => {
  it("measures embedded images", () => {
    const s = textureStats(foxWithImage(png));
    expect(s).toEqual({ count: 1, bytes: png.length, maxSide: 64 });
    expect(shouldShrink(foxWithImage(png))).toBe(false);
  });

  it("asks for images wider than the limit", () => {
    expect(shouldShrink(foxWithImage(pngHeader(SHRINK_MAX_SIDE + 1, 16)))).toBe(true);
  });

  it("asks when the images are heavy in total", () => {
    const heavy = new Uint8Array(4 * 1024 * 1024 + 1);
    heavy.set(pngHeader(512, 512));
    expect(shouldShrink(foxWithImage(heavy))).toBe(true);
  });

  it("never touches meshopt-compressed models", () => {
    const glb = foxWithImage(pngHeader(4096, 4096));
    const { json, bin } = split(glb);
    json.extensionsUsed = ["EXT_meshopt_compression"];
    expect(shouldShrink(encodeGlb(json, bin))).toBe(false);
  });
});

describe("shrinkTextures", () => {
  // a 4096 px "PNG" with 64 KB of pixel data: big enough that the savings outweigh the extra JSON
  const big = new Uint8Array(64 * 1024);
  big.set(pngHeader(4096, 4096));
  const webp = new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4, 87, 69, 66, 80]);

  it("re-encodes images as WebP, wires EXT_texture_webp and keeps geometry bytes", async () => {
    const before = foxWithImage(big);
    const calls: Array<[string, number]> = [];
    const encode: Encoder = (_b, mime, max) => {
      calls.push([mime, max]);
      return Promise.resolve({ bytes: webp, mime: "image/webp" });
    };
    const out = await shrinkTextures(before, encode);
    expect(calls).toEqual([["image/png", SHRINK_MAX_SIDE]]);
    const { json, bin } = split(out.glb);
    const img = json.images[0]!;
    expect(img.mimeType).toBe("image/webp");
    const view = json.bufferViews[img.bufferView]!;
    expect(bin.slice(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength)).toEqual(webp);
    expect(json.textures[0]!.source).toBeUndefined();
    expect(json.textures[0]!.extensions?.EXT_texture_webp).toEqual({ source: 0 });
    expect(json.extensionsUsed).toContain("EXT_texture_webp");
    expect(json.extensionsRequired).toContain("EXT_texture_webp");
    expect(json.buffers[0]!.byteLength).toBe(bin.length);
    expect(nonImageViews(out.glb)).toEqual(nonImageViews(before));
    expect(out.before).toBe(before.length);
    expect(out.after).toBe(out.glb.length);
    expect(out.after).toBeLessThan(out.before);
  });

  it("keeps the original when the encoder cannot do better", async () => {
    const before = foxWithImage(png);
    const out = await shrinkTextures(before, () =>
      Promise.resolve({ bytes: new Uint8Array(png.length + 100), mime: "image/webp" }),
    );
    expect(out.glb).toEqual(before);
  });

  it("keeps the format when the browser cannot write WebP", async () => {
    const out = await shrinkTextures(foxWithImage(big), () =>
      Promise.resolve({ bytes: png, mime: "image/png" }),
    );
    const { json } = split(out.glb);
    expect(json.images[0]!.mimeType).toBe("image/png");
    expect(json.textures[0]!.source).toBe(0);
    expect(json.extensionsUsed ?? []).not.toContain("EXT_texture_webp");
  });
});
