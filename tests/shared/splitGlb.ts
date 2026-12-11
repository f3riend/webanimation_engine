/** Test helper: turns a GLB into a "glTF Separate" model (scene.gltf + scene.bin + textures/*.png). */
import { decodeGlbJson } from "../../src/editor/modelPackage";

export interface Json {
  buffers?: Array<{ uri?: string; byteLength: number }>;
  bufferViews?: Array<{ buffer: number; byteOffset?: number; byteLength: number }>;
  images?: Array<{ uri?: string; bufferView?: number; mimeType?: string }>;
  accessors?: unknown[];
}

/** Splits a GLB the way exporters write a "glTF Separate" model: scene.gltf + scene.bin + textures/*.png. */
export function splitGlb(glb: Uint8Array): { gltf: Json; files: Record<string, Uint8Array> } {
  const json = decodeGlbJson(glb) as Json;
  const jsonLen = new DataView(glb.buffer, glb.byteOffset).getUint32(12, true);
  const bin = glb.subarray(20 + jsonLen + 8);
  const files: Record<string, Uint8Array> = {};
  const imageViews = new Set<number>();
  (json.images ?? []).forEach((img, i) => {
    const bv = json.bufferViews![img.bufferView!]!;
    files[`textures/tex_${i}.png`] = bin.slice(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength);
    imageViews.add(img.bufferView!);
    img.uri = `textures/tex_${i}.png`;
    delete img.bufferView;
    delete img.mimeType;
  });
  json.buffers = [{ uri: "scene.bin", byteLength: json.buffers![0]!.byteLength }];
  files["scene.bin"] = bin.slice(0, json.buffers[0]!.byteLength);
  return { gltf: json, files };
}
