import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { DATA_VERSION, parseSceneData, toSceneData } from "../../src/sceneData";
import { CallbackAdapter } from "../../src/storage/callbackAdapter";
import { toWire } from "../../src/storage/wire";
import { emptyScene, type ElementRecord } from "../../src/types";
import { kf } from "./factories";

const record = (over: Partial<ElementRecord> = {}): ElementRecord => ({
  id: "hero",
  siteNo: "7",
  title: "Hero",
  selected: true,
  model: "https://example.com/bee.glb",
  hdri: "https://example.com/studio.hdr",
  scene: { ...emptyScene(), keyframes: [kf(0), kf(0.5)] },
  ...over,
});

describe("toSceneData", () => {
  it("is the clean public format, without the legacy backend fields", () => {
    const d = toSceneData(record());
    expect(Object.keys(d)).toEqual(["version", "id", "model", "hdri", "options", "keyframes"]);
    expect(d.version).toBe(DATA_VERSION);
    expect(d.version).toBe(2);
    expect(d.id).toBe("hero");
    expect(d.model).toBe("https://example.com/bee.glb");
    expect(d.options).toEqual({ rotateEnabled: true });
    expect(d.keyframes.map((k) => k.progress)).toEqual([0, 0.5]);
  });

  it("is a copy: changing it does not touch the record", () => {
    const r = record();
    const d = toSceneData(r);
    d.keyframes.pop();
    d.options.rotateEnabled = false;
    expect(r.scene.keyframes).toHaveLength(2);
    expect(r.scene.options.rotateEnabled).toBe(true);
  });

  it("survives JSON.stringify / JSON.parse", () => {
    const d = toSceneData(record());
    expect(JSON.parse(JSON.stringify(d))).toEqual(d);
  });
});

describe("parseSceneData", () => {
  it("reads the format back (object or JSON string)", () => {
    const d = toSceneData(record());
    for (const input of [d, JSON.stringify(d)]) {
      const r = parseSceneData(input, "hero")!;
      expect(r.id).toBe("hero");
      expect(r.model).toBe(d.model);
      expect(r.hdri).toBe(d.hdri);
      expect(r.scene.keyframes.map((k) => k.progress)).toEqual([0, 0.5]);
      expect(toSceneData(r)).toEqual(d);
    }
  });

  it("uses the element id of the page, not the one inside the data", () => {
    expect(parseSceneData({ ...toSceneData(record()), id: "other" }, "hero")?.id).toBe("hero");
  });

  it("migrates the legacy backend row (bls_id, points, path, …)", () => {
    const old = record();
    const r = parseSceneData(toWire(old), "hero")!;
    expect(toSceneData(r)).toEqual(toSceneData(old));
  });

  it("migrates a version 1 scene document (keyframes without model)", () => {
    const r = parseSceneData(
      { version: 1, options: { rotateEnabled: false }, keyframes: [kf(0.2)] },
      "hero",
    )!;
    expect(r.id).toBe("hero");
    expect(r.model).toBe("");
    expect(r.scene.options.rotateEnabled).toBe(false);
    expect(r.scene.keyframes.map((k) => k.progress)).toEqual([0.2]);
  });

  it("validates like the rest of the stored data: bad keyframes and unsafe links are dropped", () => {
    const k = kf(0.1);
    const mesh = Object.values(k.meshes)[0]!;
    const r = parseSceneData(
      {
        ...toSceneData(record()),
        keyframes: [{ ...k, meshes: { m: { ...mesh, link: "javascript:alert(1)" } } }, { progress: 9 }],
      },
      "hero",
    )!;
    expect(r.scene.keyframes).toHaveLength(1);
    expect(r.scene.keyframes[0]!.meshes.m?.link).toBe("");
  });

  it("returns null for anything that is not scene data", () => {
    for (const bad of [
      null,
      undefined,
      "",
      "not json",
      42,
      [],
      { version: 99 },
      { version: 2, keyframes: "x" },
    ])
      expect(parseSceneData(bad, "hero"), JSON.stringify(bad)).toBeNull();
  });
});

describe("CallbackAdapter", () => {
  it("loads the data it was given, under the requested id", async () => {
    const a = new CallbackAdapter(toSceneData(record()), undefined);
    expect((await a.load("hero"))?.model).toBe("https://example.com/bee.glb");
    expect(await new CallbackAdapter(null, undefined).load("hero")).toBeNull();
  });

  it("saving means calling onSave with the public format, and waits for it", async () => {
    let done = false;
    const onSave = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 10));
      done = true;
    });
    const a = new CallbackAdapter(null, onSave);
    await a.save(record());
    expect(done).toBe(true);
    expect(onSave).toHaveBeenCalledWith(toSceneData(record()));
  });

  it("a failing onSave is a failed save", async () => {
    const a = new CallbackAdapter(null, () => Promise.reject(new Error("server down")));
    await expect(a.save(record())).rejects.toThrow("server down");
    const b = new CallbackAdapter(null, () => {
      throw new Error("sync failure");
    });
    await expect(b.save(record())).rejects.toThrow("sync failure");
  });
});

describe("schema/scene-data.v2.json", () => {
  const schema = JSON.parse(readFileSync("schema/scene-data.v2.json", "utf8")) as {
    required: string[];
    properties: Record<string, { const?: number }>;
  };

  it("describes exactly the fields toSceneData writes", () => {
    const keys = Object.keys(toSceneData(record()));
    expect([...schema.required].sort()).toEqual([...keys].sort());
    expect(Object.keys(schema.properties).sort()).toEqual([...keys].sort());
    expect(schema.properties.version?.const).toBe(DATA_VERSION);
  });
});
