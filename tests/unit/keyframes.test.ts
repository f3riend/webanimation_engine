import { describe, expect, it } from "vitest";
import { moveKeyframe, patchAt, removeKeyframe, upsertKeyframe } from "../../src/timeline/keyframes";
import { kf } from "./factories";

const anim = (index: number) => ({ enabled: true, index, speed: 1, loop: true, time: 0 });

describe("upsertKeyframe", () => {
  const base = [kf(0, { animation: anim(0) }), kf(0.5, { animation: anim(1) })];

  it("updates a keyframe within ±10 px and keeps its animation and progress", () => {
    const r = upsertKeyframe(base, kf(0.505, { animation: anim(7), lighting: "cool" }), 1000);
    expect(r.mode).toBe("update");
    expect(r.index).toBe(1);
    expect(r.keyframes[1]?.progress).toBe(0.5);
    expect(r.keyframes[1]?.lighting).toBe("cool");
    expect(r.keyframes[1]?.animation?.index).toBe(1);
  });

  it("inserts sorted and copies the nearest keyframe's animation", () => {
    const r = upsertKeyframe(base, kf(0.4, { animation: anim(9) }), 1000);
    expect(r.mode).toBe("insert");
    expect(r.index).toBe(1);
    expect(r.keyframes.map((k) => k.progress)).toEqual([0, 0.4, 0.5]);
    expect(r.keyframes[1]?.animation?.index).toBe(1);
  });

  it("keeps the captured animation when there is nothing to copy from", () => {
    const r = upsertKeyframe([], kf(0.2, { animation: anim(3) }), 1000);
    expect(r.keyframes[0]?.animation?.index).toBe(3);
  });

  it("patches the keyframe at the position", () => {
    const r = patchAt(base, kf(0.5), 1000, (k) => ({ ...k, box: { ...k.box, x: 42 } }));
    expect(r.keyframes[1]?.box.x).toBe(42);
  });
});

describe("remove / move", () => {
  const base = [kf(0), kf(0.5), kf(1)];
  it("removes by index", () => {
    expect(removeKeyframe(base, 1).map((k) => k.progress)).toEqual([0, 1]);
    expect(removeKeyframe(base, 9)).toHaveLength(3);
  });
  it("moves with neighbour clamping", () => {
    expect(moveKeyframe(base, 1, 0.999, 1000)[1]?.progress).toBeCloseTo(0.99);
  });
});
