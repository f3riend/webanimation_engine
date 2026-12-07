import { describe, expect, it } from "vitest";
import { normalizeHex, parseScene } from "../../src/schema";
import { kf, scene } from "./factories";

describe("parseScene", () => {
  it("accepts a valid document (object or string) and sorts keyframes", () => {
    const doc = scene([kf(0.5), kf(0)]);
    const parsed = parseScene(JSON.stringify(doc));
    expect(parsed?.keyframes.map((k) => k.progress)).toEqual([0, 0.5]);
    expect(parseScene(doc)?.options.rotateEnabled).toBe(true);
  });

  it("rejects garbage and wrong versions", () => {
    expect(parseScene("not json")).toBeNull();
    expect(parseScene("")).toBeNull();
    expect(parseScene({ version: 99, keyframes: [] })).toBeNull();
    expect(parseScene([])).toBeNull();
  });

  it("drops invalid keyframes and sanitises values", () => {
    const bad = { ...kf(0.2), box: { x: 0, y: 0, width: -1, height: 10 } };
    const k = {
      ...kf(0.3),
      lighting: "neon",
      meshes: { a: { position: { x: 1, y: 2, z: 3 }, color: "ABC", metalness: 7 } },
    };
    const parsed = parseScene({ version: 1, options: {}, keyframes: [bad, k, { progress: 2 }] });
    expect(parsed?.keyframes).toHaveLength(1);
    const only = parsed?.keyframes[0];
    expect(only?.lighting).toBe("studio");
    expect(only?.meshes.a?.color).toBe("#aabbcc");
    expect(only?.meshes.a?.metalness).toBe(1);
  });

  it("normalises hex colours", () => {
    expect(normalizeHex("FF0000")).toBe("#ff0000");
    expect(normalizeHex("#xyz", "#000000")).toBe("#000000");
    expect(normalizeHex(5)).toBe("#ffffff");
  });
});
