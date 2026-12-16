/** Test helper: rewrites a GLB's materials to the legacy KHR_materials_pbrSpecularGlossiness form. */
import { decodeGlbJson, encodeGlb } from "../../src/editor/modelPackage";

const EXT = "KHR_materials_pbrSpecularGlossiness";

interface Material {
  pbrMetallicRoughness?: { baseColorTexture?: { index: number } };
  extensions?: Record<string, unknown>;
}

export function toSpecGlossGlb(glb: Uint8Array): Uint8Array<ArrayBuffer> {
  const json = decodeGlbJson(glb) as {
    materials?: Material[];
    extensionsUsed?: string[];
    extensionsRequired?: string[];
  };
  for (const m of json.materials ?? []) {
    const tex = m.pbrMetallicRoughness?.baseColorTexture;
    m.pbrMetallicRoughness = {}; // GLTFLoader's defaults: metalness 1, roughness 1
    m.extensions = { ...m.extensions, [EXT]: tex ? { diffuseTexture: tex } : {} };
  }
  json.extensionsUsed = [...(json.extensionsUsed ?? []), EXT];
  json.extensionsRequired = [...(json.extensionsRequired ?? []), EXT];
  const jsonLen = new DataView(glb.buffer, glb.byteOffset).getUint32(12, true);
  return encodeGlb(json, glb.subarray(20 + jsonLen + 8));
}
