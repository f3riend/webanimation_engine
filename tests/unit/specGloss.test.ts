import { describe, expect, it, vi } from "vitest";
import { Color, SRGBColorSpace } from "three";
import type { GLTFParser } from "three/addons/loaders/GLTFLoader.js";
import { SpecGlossPlugin } from "../../src/runtime/specGloss";

const EXT = "KHR_materials_pbrSpecularGlossiness";

function setup(materials: unknown[]) {
  const assignTexture = vi.fn(() => Promise.resolve(null));
  const parser = { json: { materials }, assignTexture } as unknown as GLTFParser;
  return { plugin: new SpecGlossPlugin(parser), assignTexture };
}

// what GLTFLoader has already filled in from the (empty) pbrMetallicRoughness block
const base = () => ({ color: new Color(1, 1, 1), opacity: 1, metalness: 1, roughness: 1 });

describe("SpecGlossPlugin", () => {
  it("is registered under the extension name", () => {
    expect(setup([]).plugin.name).toBe(EXT);
  });

  it("maps diffuseFactor and glossinessFactor", async () => {
    const { plugin, assignTexture } = setup([
      { extensions: { [EXT]: { diffuseFactor: [0.5, 0.25, 1, 0.8], glossinessFactor: 0.3 } } },
    ]);
    const p = base();
    await plugin.extendMaterialParams(0, p);
    expect([p.color.r, p.color.g, p.color.b]).toEqual([0.5, 0.25, 1]);
    expect(p.opacity).toBe(0.8);
    expect(p.metalness).toBe(0);
    expect(p.roughness).toBeCloseTo(0.7);
    expect(assignTexture).not.toHaveBeenCalled();
  });

  it("uses diffuseTexture as the colour map", async () => {
    const { plugin, assignTexture } = setup([
      { extensions: { [EXT]: { diffuseTexture: { index: 0 }, specularGlossinessTexture: { index: 1 } } } },
    ]);
    const p = base();
    await plugin.extendMaterialParams(0, p);
    expect(assignTexture).toHaveBeenCalledWith(p, "map", { index: 0 }, SRGBColorSpace);
    expect(p.metalness).toBe(0);
    expect(p.roughness).toBeCloseTo(0.5);
  });

  it("leaves other materials alone", async () => {
    const { plugin, assignTexture } = setup([{ pbrMetallicRoughness: {} }]);
    const p = base();
    await plugin.extendMaterialParams(0, p);
    expect(p).toEqual(base());
    expect(assignTexture).not.toHaveBeenCalled();
  });
});
