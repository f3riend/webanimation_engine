import {
  AnimationClip,
  Group,
  Mesh,
  MeshStandardMaterial,
  NumberKeyframeTrack,
  Object3D,
  BoxGeometry,
} from "three";
import { describe, expect, it } from "vitest";
import { AnimationDirector } from "../../src/runtime/animationDirector";
import { isObjPath, modelDisplayName, mtlUrlsFor, parseMtl } from "../../src/runtime/loaders";
import { buildMeshRegistry } from "../../src/runtime/meshRegistry";

describe("parseMtl / mtlUrlsFor", () => {
  it("parses colours and maps with options", () => {
    const m = parseMtl(
      "# c\nnewmtl red\nKd 0.8 0.1 0.1\nmap_Kd -bm 1 tex/red.jpg\nmap_Pr rough.png\n\nnewmtl blue\nKd 0.1 0.2 0.8\n",
    );
    expect(m.get("red")).toEqual({
      kd: [0.8, 0.1, 0.1],
      map: "tex/red.jpg",
      metalnessMap: null,
      roughnessMap: "rough.png",
      normalMap: null,
    });
    expect(m.get("blue")?.kd).toEqual([0.1, 0.2, 0.8]);
  });
  it("prefers mtllib and falls back to the same name", () => {
    expect(mtlUrlsFor("http://x/a/m.obj", "mtllib lib.mtl\no a")).toEqual([
      "http://x/a/lib.mtl",
      "http://x/a/m.mtl",
    ]);
    expect(mtlUrlsFor("http://x/a/m.obj", "o a")).toEqual(["http://x/a/m.mtl"]);
  });
  it("has no material library candidates for an embedded (data URL) OBJ", () => {
    expect(mtlUrlsFor("data:model/obj;base64,bw==#name=a.obj", "mtllib lib.mtl")).toEqual([]);
  });
});

describe("uploaded models (data URLs)", () => {
  it("detects OBJ by path or MIME type", () => {
    expect(isObjPath("/m/a.obj")).toBe(true);
    expect(isObjPath("/m/a.OBJ?v=2")).toBe(true);
    expect(isObjPath("/m/a.glb")).toBe(false);
    expect(isObjPath("data:model/obj;base64,bw==#name=a.obj")).toBe(true);
    expect(isObjPath("data:model/gltf-binary;base64,Z2xURg==#name=x.obj")).toBe(false);
  });
  it("labels models by file name", () => {
    expect(modelDisplayName("https://cdn.x/models/Fox.glb?v=1")).toBe("Fox.glb");
    expect(modelDisplayName("data:model/gltf-binary;base64,AAAA#name=My%20Car.glb")).toBe("My Car.glb");
    expect(modelDisplayName("data:model/gltf-binary;base64,AAAA")).toBe("model");
  });
});

describe("buildMeshRegistry", () => {
  it("builds stable keys and clones shared materials", () => {
    const shared = new MeshStandardMaterial({ color: 0xff0000 });
    const root = new Group();
    const a = new Mesh(new BoxGeometry(), shared);
    a.name = "a";
    const g = new Group();
    const b = new Mesh(new BoxGeometry(), shared);
    g.add(b);
    root.add(a, g);
    const reg = buildMeshRegistry(root);
    expect(reg.keys).toEqual(["0:a", "1:~/~"]);
    expect(a.material).not.toBe(b.material);
    expect(reg.base["0:a"]?.color).toBe("#ff0000");
    expect(reg.byMesh.get(b)?.key).toBe("1:~/~");
  });
});

describe("AnimationDirector", () => {
  const make = () => {
    const root = new Object3D();
    root.name = "n";
    const track = new NumberKeyframeTrack("n.position[x]", [0, 1], [0, 10]);
    const clips = [new AnimationClip("a", 1, [track]), new AnimationClip("b", 1, [track])];
    return { root, d: new AnimationDirector(root, clips) };
  };

  it("plays the requested clip at the requested speed", () => {
    const { root, d } = make();
    d.apply({ enabled: true, index: 1, speed: 2, loop: true, time: 0 });
    expect(d.state).toMatchObject({ index: 1, playing: true, timeScale: 2, loop: true });
    d.update(0.25);
    expect(root.position.x).toBeCloseTo(5);
  });

  it("freezes the pose when disabled and resumes", () => {
    const { root, d } = make();
    d.apply({ enabled: true, index: 0, speed: 1, loop: true, time: 0 });
    d.update(0.3);
    d.apply({ enabled: false, index: 0, speed: 1, loop: true, time: 0 });
    expect(d.isActive).toBe(false);
    expect(d.update(0.5)).toBe(false);
    expect(root.position.x).toBeCloseTo(3);
    d.apply({ enabled: true, index: 0, speed: 1, loop: true, time: 0 });
    expect(d.isActive).toBe(true);
  });

  it("starts at the stored time and stops on LoopOnce end", () => {
    const { d } = make();
    d.apply({ enabled: true, index: 0, speed: 1, loop: false, time: 0.5 });
    expect(d.state.time).toBeCloseTo(0.5);
    d.update(1);
    expect(d.isActive).toBe(false);
  });

  it("ignores repeated identical settings and handles null", () => {
    const { d } = make();
    const s = { enabled: true, index: 0, speed: 1, loop: true, time: 0 };
    d.apply(s);
    d.update(0.4);
    d.apply({ ...s });
    expect(d.state.time).toBeCloseTo(0.4);
    d.apply(null);
    expect(d.isActive).toBe(false);
  });
});
