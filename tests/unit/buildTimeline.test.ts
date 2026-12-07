import { describe, expect, it } from "vitest";
import {
  BOX,
  CAMERA_TARGET,
  M_COLOR,
  M_POSITION,
  compileTimeline,
  meshOffset,
  sampleInto,
} from "../../src/timeline/buildTimeline";
import { linearToHex } from "../../src/timeline/interpolate";
import { kf, mesh } from "./factories";

describe("compileTimeline / sampleInto", () => {
  const a = kf(0, {
    box: { x: 0, y: 0, width: 100, height: 200, opacity: 1, rotate: 0 },
    camera: { position: { x: 0, y: 0, z: 5 }, target: { x: 0, y: 0, z: 0 } },
    meshes: { m: mesh({ position: { x: 0, y: 0, z: 0 }, color: "#000000" }) },
  });
  const b = kf(1, {
    box: { x: 100, y: 50, width: 300, height: 200, opacity: 0, rotate: 90 },
    camera: { position: { x: 0, y: 0, z: 5 }, target: { x: 2, y: 4, z: 6 } },
    meshes: { m: mesh({ position: { x: 2, y: 0, z: 0 }, color: "#ffffff" }) },
  });
  const tl = compileTimeline([b, a], ["m", "missing"], { missing: mesh({ metalness: 0.5 }) });
  const out = new Float64Array(tl.stride);
  const seg = { index: 0, t: 0 };

  it("sorts keyframes and samples linearly", () => {
    expect(sampleInto(tl, 0.5, seg, out)).toBe(true);
    // box channels ease with power1.out (legacy GSAP default): t=0.5 → 0.75
    expect([...out.slice(BOX, BOX + 6)]).toEqual([75, 37.5, 250, 200, 0.25, 67.5]);
    expect([...out.slice(CAMERA_TARGET, CAMERA_TARGET + 3)]).toEqual([1, 2, 3]);
    expect(out[meshOffset(0) + M_POSITION]).toBe(1);
  });

  it("interpolates colour in linear space", () => {
    sampleInto(tl, 0.5, seg, out);
    const o = meshOffset(0) + M_COLOR;
    expect(linearToHex(out[o]!, out[o + 1]!, out[o + 2]!)).toBe("#bcbcbc");
  });

  it("falls back to the provided mesh state", () => {
    sampleInto(tl, 0.2, seg, out);
    expect(out[meshOffset(1) + 3]).toBe(0.5);
  });

  it("returns false without keyframes and handles a single keyframe", () => {
    expect(sampleInto(compileTimeline([], [], {}), 0.5, seg, out)).toBe(false);
    const one = compileTimeline([a], ["m"], {});
    sampleInto(one, 0.9, seg, out);
    expect(out[BOX + 3]).toBe(200);
  });
});
