import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { scanEntries } from "../../src/editor/folderScan";
import { decodeGlbJson, encodeGlb, type PackageEntry } from "../../src/editor/modelPackage";
import { splitGlb } from "../shared/splitGlb";
import { toSpecGlossGlb } from "../shared/specGlossGlb";

const fox = new Uint8Array(readFileSync("test-assets/models/fox/Fox.glb"));
const FOX_CLIPS = ["Survey", "Walk", "Run"];
const entry = (path: string, data: BlobPart = "x"): PackageEntry => ({ path, data: new Blob([data]) });

describe("scanEntries", () => {
  it("finds a GLB in a sub folder, its animations and embedded textures; flags unused images", async () => {
    const r = await scanEntries([entry("source/Flying bee.glb", fox), entry("textures/a.png", "png")], "bee");
    expect(r.root).toBe("bee");
    expect(r.models).toEqual([
      {
        path: "source/Flying bee.glb",
        format: "glb",
        animations: FOX_CLIPS,
        embeddedTextures: 1,
        externalTextures: [],
        missing: [],
        specGloss: false,
      },
    ]);
    expect(r.unusedImages).toEqual(["textures/a.png"]);
    expect(r.unsupported).toEqual([]);
    expect(r.skippedDeep).toBe(0);
    // tree: bee/ → source/ → Flying bee.glb, textures/ → a.png
    expect(r.tree.children.map((c) => [c.name, c.kind])).toEqual([
      ["source", "dir"],
      ["textures", "dir"],
    ]);
    expect(r.tree.children[0]!.children[0]).toMatchObject({ name: "Flying bee.glb", kind: "model" });
    expect(r.tree.children[1]!.children[0]).toMatchObject({ name: "a.png", kind: "image" });
  });

  it("resolves a .gltf's textures in a sibling folder", async () => {
    const { gltf, files } = splitGlb(fox);
    for (const img of gltf.images ?? []) img.uri = `../${img.uri}`;
    const r = await scanEntries(
      [
        entry("source/scene.gltf", JSON.stringify(gltf)),
        entry("source/scene.bin", files["scene.bin"] as Uint8Array<ArrayBuffer>),
        entry("textures/tex_0.png", files["textures/tex_0.png"] as Uint8Array<ArrayBuffer>),
      ],
      "bee",
    );
    expect(r.models[0]).toMatchObject({
      path: "source/scene.gltf",
      format: "gltf",
      animations: FOX_CLIPS,
      embeddedTextures: 0,
      externalTextures: ["textures/tex_0.png"],
      missing: [],
    });
    expect(r.unusedImages).toEqual([]);
  });

  it("reports a .gltf's missing geometry and textures", async () => {
    const { gltf } = splitGlb(fox);
    const r = await scanEntries([entry("scene.gltf", JSON.stringify(gltf))], "m");
    expect(r.models[0]!.missing).toEqual(["scene.bin", "textures/tex_0.png"]);
  });

  it("lists several models by path and unsupported 3D files", async () => {
    const r = await scanEntries(
      [entry("a/model.glb", fox), entry("b/model.glb", fox), entry("c/model.blend"), entry("readme.txt")],
      "m",
    );
    expect(r.models.map((m) => m.path)).toEqual(["a/model.glb", "b/model.glb"]);
    expect(r.unsupported).toEqual(["c/model.blend"]);
    expect(r.tree.children.find((c) => c.name === "readme.txt")?.kind).toBe("other");
  });

  it("skips files deeper than 4 levels", async () => {
    const r = await scanEntries([entry("1/2/3/4/deep.glb", fox), entry("1/2/3/ok.png")], "m");
    expect(r.models).toEqual([]);
    expect(r.skippedDeep).toBe(1);
    expect(r.unusedImages).toEqual(["1/2/3/ok.png"]);
  });

  it("reads only the JSON chunk of a GLB", async () => {
    const json = decodeGlbJson(fox);
    const garbage = new Uint8Array(64).fill(0xff);
    const r = await scanEntries([entry("x.glb", encodeGlb(json, garbage))], "m");
    expect(r.models[0]!.animations).toEqual(FOX_CLIPS);
  });

  it("resolves OBJ material textures", async () => {
    const r = await scanEntries(
      [
        entry("shoe.obj", "mtllib shoe.mtl\nv 0 0 0\n"),
        entry("shoe.mtl", "newmtl a\nmap_Kd tex.png\nmap_Bump missing.png\n"),
        entry("tex.png", "png"),
      ],
      "m",
    );
    expect(r.models[0]).toMatchObject({
      path: "shoe.obj",
      format: "obj",
      animations: [],
      externalTextures: ["tex.png"],
      missing: ["missing.png"],
    });
  });

  it("flags legacy SpecularGlossiness materials", async () => {
    const r = await scanEntries([entry("bee.glb", toSpecGlossGlb(fox))], "m");
    expect(r.models[0]!.specGloss).toBe(true);
  });

  it("names unnamed animations", async () => {
    const json = decodeGlbJson(fox) as { animations: Array<{ name?: string }> };
    delete json.animations[1]!.name;
    const jsonLen = new DataView(fox.buffer, fox.byteOffset).getUint32(12, true);
    const r = await scanEntries([entry("x.glb", encodeGlb(json, fox.subarray(20 + jsonLen + 8)))], "m");
    expect(r.models[0]!.animations).toEqual(["Survey", "Animation 2", "Run"]);
  });

  it("reads an .fbx: animations and textures next to it", async () => {
    const fbx = readFileSync("test-assets/models/quad-fbx/quad.fbx");
    const png = readFileSync("test-assets/models/quad-fbx/textures/checker.png");
    const r = await scanEntries([entry("quad.fbx", fbx), entry("textures/checker.png", png)], "q");
    expect(r.models).toEqual([
      {
        path: "quad.fbx",
        format: "fbx",
        animations: ["bounce"],
        embeddedTextures: 0,
        externalTextures: ["textures/checker.png"],
        missing: [],
        specGloss: false,
      },
    ]);
    expect(r.unsupported).toEqual([]);
    const alone = await scanEntries([entry("quad.fbx", fbx)], "q");
    expect(alone.models[0]!.missing).toEqual(["checker.png"]);
  });
});
