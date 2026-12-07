import { describe, expect, it } from "vitest";
import {
  clamp,
  hexToLinearInto,
  lerp,
  linearToHex,
  linearToSrgb,
  srgbToLinear,
} from "../../src/timeline/interpolate";

describe("interpolate", () => {
  it("lerps and clamps", () => {
    expect(lerp(10, 20, 0.25)).toBe(12.5);
    expect(clamp(5, 0, 1)).toBe(1);
    expect(clamp(-1, 0, 1)).toBe(0);
  });

  it("round-trips sRGB <-> linear", () => {
    for (const c of [0, 0.01, 0.04045, 0.2, 0.5, 1]) expect(linearToSrgb(srgbToLinear(c))).toBeCloseTo(c, 6);
  });

  it("converts hex to linear and back", () => {
    const out = new Float64Array(3);
    hexToLinearInto("#cc6aca", out, 0);
    expect(linearToHex(out[0]!, out[1]!, out[2]!)).toBe("#cc6aca");
    hexToLinearInto("#ffffff", out, 0);
    expect([...out]).toEqual([1, 1, 1]);
  });
});
