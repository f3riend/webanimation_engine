/**
 * `KHR_materials_pbrSpecularGlossiness` was removed from three.js in r147, but many downloadable models
 * (older Sketchfab exports among them) still require it. Without this plugin GLTFLoader only warns and the
 * model renders white, ignoring its textures. The conversion is approximate: the diffuse colour and texture
 * become the base colour, the material is treated as non-metal and the glossiness factor becomes roughness.
 * A specular-glossiness texture cannot be mapped without pixel work (glossiness lives in its alpha), so a
 * middle roughness is assumed when one is present.
 */
import { LinearSRGBColorSpace, SRGBColorSpace, type Color } from "three";
import type { GLTFLoaderPlugin, GLTFParser } from "three/addons/loaders/GLTFLoader.js";

const NAME = "KHR_materials_pbrSpecularGlossiness";

interface TextureRef {
  index: number;
}
interface SpecGlossDef {
  diffuseFactor?: [number, number, number, number];
  diffuseTexture?: TextureRef;
  glossinessFactor?: number;
  specularGlossinessTexture?: TextureRef;
}
interface MaterialDef {
  extensions?: Record<string, unknown>;
}

export class SpecGlossPlugin implements GLTFLoaderPlugin {
  readonly name = NAME;

  constructor(private readonly parser: GLTFParser) {}

  extendMaterialParams(index: number, params: Record<string, unknown>): Promise<unknown> {
    const materials = (this.parser.json as { materials?: MaterialDef[] }).materials;
    const ext = materials?.[index]?.extensions?.[NAME] as SpecGlossDef | undefined;
    if (!ext) return Promise.resolve();
    const gloss = ext.glossinessFactor ?? 1;
    params.metalness = 0;
    params.roughness = ext.specularGlossinessTexture ? 1 - 0.5 * gloss : 1 - gloss;
    if (ext.diffuseFactor) {
      const [r, g, b, a] = ext.diffuseFactor;
      (params.color as Color).setRGB(r, g, b, LinearSRGBColorSpace);
      params.opacity = a;
    }
    if (!ext.diffuseTexture) return Promise.resolve();
    return this.parser.assignTexture(params, "map", ext.diffuseTexture, SRGBColorSpace);
  }
}
