import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "three/addons/libs/fflate.module.js";
import {
  FileSet,
  ModelPackageError,
  decodeGlbJson,
  encodeGlb,
  glbTriangles,
  packModel,
} from "../../src/editor/modelPackage";
import { modelLinkFrom } from "../../src/editor/dropPaste";
import {
  externalReferences,
  isLocalFilePath,
  normalizeModelUrl,
  readGltfHead,
} from "../../src/runtime/loaders";
import { splitGlb, type Json } from "../shared/splitGlb";

const fox = new Uint8Array(readFileSync("test-assets/models/fox/Fox.glb"));
const file = (name: string, data: BlobPart, rel?: string): File => {
  const f = new File([data], name);
  if (rel) Object.defineProperty(f, "webkitRelativePath", { value: rel });
  return f;
};

describe("packModel", () => {
  it("packs a .gltf with external scene.bin and textures/ into one self-contained GLB", async () => {
    const { gltf, files } = splitGlb(fox);
    expect(gltf.images?.length).toBeGreaterThan(0);
    const picked = [
      file("scene.gltf", JSON.stringify(gltf)),
      file("scene.bin", files["scene.bin"]! as BlobPart),
      ...Object.entries(files)
        .filter(([p]) => p.startsWith("textures/"))
        .map(([p, d]) => file(p.split("/").pop()!, d as BlobPart, `Fox/${p}`)),
    ];
    const out = await packModel(picked);
    expect(out.file.name).toBe("scene.glb");
    expect(out.missing).toEqual([]);
    const bytes = new Uint8Array(await out.file.arrayBuffer());
    const json = decodeGlbJson(bytes) as Json;
    // nothing left to resolve relative to a location
    expect(externalReferences(json)).toEqual([]);
    expect(json.buffers).toHaveLength(1);
    expect(json.buffers![0]!.uri).toBeUndefined();
    // geometry bytes unchanged, textures moved into the BIN chunk byte-for-byte
    const jsonLen = new DataView(bytes.buffer).getUint32(12, true);
    const bin = bytes.subarray(20 + jsonLen + 8);
    const view = (i: number) => {
      const bv = json.bufferViews![i]!;
      return bin.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength);
    };
    expect(view(0)).toEqual(new Uint8Array(decodeGlbJsonView(fox, 0)));
    const img = json.images![0]!;
    expect(img.mimeType).toBe("image/png");
    expect(view(img.bufferView!)).toEqual(files["textures/tex_0.png"]);
  });

  it("finds files by name when the model uses paths of another machine", async () => {
    const { gltf, files } = splitGlb(fox);
    gltf.images![0]!.uri = "C:%5CUsers%5Cartist%5CFox%5Ctex_0.png";
    const out = await packModel([
      file("fox.gltf", JSON.stringify(gltf)),
      file("scene.bin", files["scene.bin"]! as BlobPart),
      file("TEX_0.png", files["textures/tex_0.png"]! as BlobPart),
    ]);
    expect(out.missing).toEqual([]);
  });

  it("reports missing textures but still builds a model", async () => {
    const { gltf, files } = splitGlb(fox);
    const out = await packModel([
      file("scene.gltf", JSON.stringify(gltf)),
      file("scene.bin", files["scene.bin"]! as BlobPart),
    ]);
    expect(out.missing).toEqual(["textures/tex_0.png"]);
    const json = decodeGlbJson(new Uint8Array(await out.file.arrayBuffer())) as Json;
    expect(externalReferences(json)).toEqual([]);
  });

  it("rejects a .gltf without its geometry buffer with the missing file names", async () => {
    const { gltf } = splitGlb(fox);
    const err = await packModel([file("scene.gltf", JSON.stringify(gltf))]).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ModelPackageError);
    expect((err as ModelPackageError).missing).toEqual(["scene.bin", "textures/tex_0.png"]);
    expect((err as ModelPackageError).fatal).toBe(true);
  });

  it("unpacks a .zip", async () => {
    const { gltf, files } = splitGlb(fox);
    const zip = zipSync({
      "fox/scene.gltf": strToU8(JSON.stringify(gltf)),
      "fox/scene.bin": files["scene.bin"]!,
      "fox/textures/tex_0.png": files["textures/tex_0.png"]!,
    });
    const out = await packModel([file("fox.zip", zip)]);
    expect(out.file.name).toBe("scene.glb");
    expect(out.missing).toEqual([]);
  });

  it("passes a .glb through and rejects files without a model", async () => {
    const out = await packModel([file("Fox.glb", fox)]);
    expect(new Uint8Array(await out.file.arrayBuffer())).toEqual(fox);
    await expect(packModel([file("a.png", "x")])).rejects.toThrow(/no \.glb/);
  });

  it("packs the model chosen by path when the folder holds several", async () => {
    const other = encodeGlb({ asset: { version: "2.0", generator: "other" } }, new Uint8Array());
    const files = [file("model.glb", fox, "m/a/model.glb"), file("model.glb", other, "m/b/model.glb")];
    const pick = async (main?: string) =>
      (
        decodeGlbJson(new Uint8Array(await (await packModel(files, { main })).file.arrayBuffer())) as {
          asset: { generator?: string };
        }
      ).asset.generator;
    expect(await pick("b/model.glb")).toBe("other");
    expect(await pick()).not.toBe("other");
    await expect(packModel(files, { main: "c/x.glb" })).rejects.toThrow(/c\/x\.glb/);
  });

  it("keeps embedded data URI buffers", async () => {
    const bin = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const uri = `data:application/octet-stream;base64,${btoa(String.fromCharCode(...bin))}`;
    const gltf = {
      asset: { version: "2.0" },
      buffers: [{ uri, byteLength: 8 }],
      bufferViews: [{ buffer: 0, byteOffset: 4, byteLength: 4 }],
    };
    const out = await packModel([file("a.gltf", JSON.stringify(gltf))]);
    const bytes = new Uint8Array(await out.file.arrayBuffer());
    const json = decodeGlbJson(bytes) as Json;
    expect(json.bufferViews![0]).toEqual({ buffer: 0, byteOffset: 4, byteLength: 4 });
  });
});

describe("FileSet", () => {
  it("resolves relative to the referencing file, then by name", () => {
    const e = (path: string) => ({ path, data: new Blob([]) });
    const set = new FileSet([e("model/scene.gltf"), e("model/textures/a.png"), e("other/b.png")]);
    expect(set.find("textures/a.png", "model/scene.gltf")?.path).toBe("model/textures/a.png");
    expect(set.find("../other/b.png", "model/scene.gltf")?.path).toBe("other/b.png");
    expect(set.find("textures%2Fa.png", "model/scene.gltf")?.path).toBe("model/textures/a.png");
    expect(set.find("D:\\x\\B.PNG", "model/scene.gltf")?.path).toBe("other/b.png");
    expect(set.find("nope.png", "model/scene.gltf")).toBeNull();
  });
});

describe("readGltfHead / externalReferences", () => {
  it("reads GLB and glTF JSON", () => {
    expect(readGltfHead(fox.slice().buffer)?.extensionsUsed ?? []).toEqual([]);
    const json = { buffers: [{ uri: "scene.bin" }], images: [{ uri: "data:image/png;base64,AA" }] };
    const head = readGltfHead(new TextEncoder().encode(JSON.stringify(json)).buffer);
    expect(externalReferences(head!)).toEqual(["scene.bin"]);
    expect(readGltfHead(new Uint8Array([1, 2, 3]).buffer)).toBeNull();
    expect(decodeGlbJson(encodeGlb({ a: 1 }, new Uint8Array()))).toEqual({ a: 1 });
  });
});

/** Bytes of bufferView `i` of a GLB. */
function decodeGlbJsonView(glb: Uint8Array, i: number): Uint8Array {
  const json = decodeGlbJson(glb) as Json;
  const jsonLen = new DataView(glb.buffer, glb.byteOffset).getUint32(12, true);
  const bin = glb.subarray(20 + jsonLen + 8);
  const bv = json.bufferViews![i]!;
  return bin.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength);
}

describe("model links", () => {
  it("normalises pasted links", () => {
    expect(normalizeModelUrl('  "https://x.test/a.glb"  ')).toBe("https://x.test/a.glb");
    expect(normalizeModelUrl("https://github.com/u/r/blob/main/m/scene.gltf")).toBe(
      "https://raw.githubusercontent.com/u/r/main/m/scene.gltf",
    );
    expect(normalizeModelUrl("https://www.dropbox.com/s/abc/a.glb?dl=0")).toBe(
      "https://www.dropbox.com/s/abc/a.glb?raw=1",
    );
    expect(normalizeModelUrl("models/a.gltf")).toBe("models/a.gltf");
  });
  it("recognises paths on the user's computer", () => {
    expect(isLocalFilePath("C:\\Users\\me\\scene.gltf")).toBe(true);
    expect(isLocalFilePath('"D:/m/a.glb"')).toBe(true);
    expect(isLocalFilePath("file:///home/me/a.glb")).toBe(true);
    expect(isLocalFilePath("\\\\server\\share\\a.glb")).toBe(true);
    expect(isLocalFilePath("https://x.test/a.glb")).toBe(false);
    expect(isLocalFilePath("/models/a.glb")).toBe(false);
  });
  it("finds a model link in pasted or dropped text", () => {
    expect(modelLinkFrom("https://x.test/api/model/42")).toBe("https://x.test/api/model/42");
    expect(modelLinkFrom("# comment\nhttps://x.test/a.glb\n")).toBe("https://x.test/a.glb");
    expect(modelLinkFrom("/models/a.gltf")).toBe("/models/a.gltf");
    expect(modelLinkFrom("C:\\m\\a.glb")).toBe("C:\\m\\a.glb");
    expect(modelLinkFrom("hello world")).toBeNull();
    expect(modelLinkFrom("/about")).toBeNull();
  });
});

describe("glbTriangles", () => {
  it("counts triangles from the accessors", () => {
    expect(glbTriangles(fox)).toBe(576);
    const tri = encodeGlb(
      {
        asset: { version: "2.0" },
        accessors: [{ count: 9 }, { count: 30 }],
        meshes: [
          { primitives: [{ attributes: { POSITION: 0 } }, { attributes: { POSITION: 0 }, indices: 1 }] },
        ],
      },
      new Uint8Array(),
    );
    expect(glbTriangles(tri)).toBe(13);
  });
});
