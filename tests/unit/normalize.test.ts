import { describe, expect, it } from "vitest";
import {
  clampMarker,
  findNearIndex,
  findNearestIndex,
  indexAtOrBefore,
  insertionIndex,
  progressFromScroll,
  scrollFromProgress,
} from "../../src/timeline/normalize";

describe("normalize", () => {
  it("maps scroll to progress and back", () => {
    expect(progressFromScroll(500, 1000)).toBe(0.5);
    expect(progressFromScroll(2000, 1000)).toBe(1);
    expect(progressFromScroll(10, 0)).toBe(0);
    expect(scrollFromProgress(0.25, 4000)).toBe(1000);
  });

  it("finds a keyframe within ±10 px", () => {
    const ps = [0, 0.5, 1];
    expect(findNearIndex(ps, 0.5 + 10 / 1000, 1000)).toBe(1);
    expect(findNearIndex(ps, 0.5 + 11 / 1000, 1000)).toBe(-1);
    expect(findNearestIndex(ps, 0.7)).toBe(1);
    expect(findNearestIndex([], 0.7)).toBe(-1);
  });

  it("computes sorted insertion and removal indices", () => {
    const ps = [0, 0.5, 1];
    expect(insertionIndex(ps, 0.2)).toBe(1);
    expect(insertionIndex(ps, 1.5)).toBe(3);
    expect(indexAtOrBefore(ps, 0.6)).toBe(1);
    expect(indexAtOrBefore([0.3], 0.1)).toBe(-1);
  });

  it("clamps markers between neighbours with a 10 px gap", () => {
    const ps = [0, 0.5, 1];
    expect(clampMarker(ps, 1, 0.001, 1000)).toBeCloseTo(0.01);
    expect(clampMarker(ps, 1, 0.999, 1000)).toBeCloseTo(0.99);
    expect(clampMarker(ps, 0, -1, 1000)).toBe(0);
    expect(clampMarker(ps, 2, 2, 1000)).toBe(1);
  });
});
