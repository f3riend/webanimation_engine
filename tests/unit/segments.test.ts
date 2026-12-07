import { describe, expect, it } from "vitest";
import {
  linkKeyframe,
  locate,
  resolveAnimation,
  resolveLighting,
  resolveLink,
} from "../../src/timeline/segments";
import { kf, mesh } from "./factories";

const seg = () => ({ index: 0, t: 0 });

describe("locate", () => {
  const p = [0, 0.3, 0.65, 1];
  it.each([
    [0, 0, 0],
    [-1, 0, 0],
    [0.15, 0, 0.5],
    [0.3, 1, 0],
    [0.5, 1, (0.5 - 0.3) / 0.35],
    [1, 2, 1],
    [2, 2, 1],
  ])("p=%s -> segment %s, t=%s", (x, index, t) => {
    const s = locate(p, x, seg());
    expect(s.index).toBe(index);
    expect(s.t).toBeCloseTo(t, 12);
  });

  it("handles empty and single keyframe lists", () => {
    expect(locate([], 0.5, seg()).index).toBe(-1);
    expect(locate([0.4], 0.9, seg())).toEqual({ index: 0, t: 0 });
  });

  it("starts after the first keyframe when it is not at 0", () => {
    expect(locate([0.2, 0.8], 0.1, seg())).toEqual({ index: 0, t: 0 });
  });
});

describe("discrete values", () => {
  const kfs = [
    kf(0, { lighting: "studio", meshes: { m: mesh({ link: "a", newTab: true }) } }),
    kf(0.5, {
      lighting: "warm",
      animation: { enabled: false, index: 1, speed: 2, loop: false, time: 0 },
      meshes: { m: mesh({ link: "b" }) },
    }),
    kf(1, { lighting: "cool", meshes: { m: mesh({ link: "c" }) } }),
  ];
  const ps = kfs.map((k) => k.progress);

  it("lighting and animation come from the segment start", () => {
    expect(resolveLighting(kfs, locate(ps, 0.49, seg()))).toBe("studio");
    expect(resolveLighting(kfs, locate(ps, 0.5, seg()))).toBe("warm");
    // the last keyframe never starts a segment (legacy rule kept)
    expect(resolveLighting(kfs, locate(ps, 1, seg()))).toBe("warm");
    expect(resolveAnimation(kfs, locate(ps, 0.7, seg()))?.enabled).toBe(false);
  });

  it("links switch to the end keyframe at 95 %", () => {
    expect(resolveLink(kfs, locate(ps, 0.47, seg()), "m")).toEqual({ link: "a", newTab: true });
    expect(resolveLink(kfs, locate(ps, 0.476, seg()), "m")).toEqual({ link: "b", newTab: false });
    expect(resolveLink(kfs, locate(ps, 1, seg()), "m")?.link).toBe("c");
    expect(linkKeyframe([], { index: -1, t: 0 })).toBeUndefined();
  });
});
