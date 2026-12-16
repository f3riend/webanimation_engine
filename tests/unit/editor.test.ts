import { describe, expect, it } from "vitest";
import { modelFileExtension } from "../../src/editor/controller";
import { fileToModelDataUrl } from "../../src/modelDataUrl";
import { dragBox, MIN_BOX_SIZE } from "../../src/editor/dragResize";
import { transition } from "../../src/editor/modes";
import { splitPropertyRules } from "../../src/ui/styles";

const box = { x: 100, y: 100, width: 200, height: 100, opacity: 1, rotate: 0 };

describe("mode state machine", () => {
  it("toggles between layout and scene and saves when leaving scene", () => {
    expect(transition("layout", "toggle")).toEqual({ to: "scene", effects: ["enterScene"] });
    expect(transition("scene", "toggle")).toEqual({ to: "layout", effects: ["exitScene", "savePoint"] });
    expect(transition("scene", "exit").to).toBe("layout");
    expect(transition("layout", "exit")).toEqual({ to: "layout", effects: [] });
  });
});

describe("dragBox", () => {
  it("moves", () => {
    expect(dragBox(box, "move", 10, -5)).toMatchObject({ x: 110, y: 95, width: 200, height: 100 });
  });
  it("resizes from each side keeping the opposite edge (no rotation)", () => {
    expect(dragBox(box, "se", 20, 10)).toMatchObject({ x: 100, y: 100, width: 220, height: 110 });
    expect(dragBox(box, "nw", -20, -10)).toMatchObject({ x: 80, y: 90, width: 220, height: 110 });
    expect(dragBox(box, "e", 5, 99)).toMatchObject({ width: 205, height: 100, y: 100 });
  });
  it("enforces the minimum size", () => {
    expect(dragBox(box, "w", 500, 0).width).toBe(MIN_BOX_SIZE);
  });
  it("keeps the anchor fixed on the page when rotated", () => {
    const r = { ...box, rotate: 90 };
    // rotated 90°: the local +x axis points down the page, so dragging the east handle down grows the width
    const out = dragBox(r, "e", 0, 30);
    expect(out.width).toBeCloseTo(230);
    // west edge midpoint (anchor) stays where it was
    const anchor = (b: typeof r) => {
      const a = (b.rotate * Math.PI) / 180;
      const lx = -b.width / 2;
      return [b.x + b.width / 2 + lx * Math.cos(a), b.y + b.height / 2 + lx * Math.sin(a)];
    };
    const [ax, ay] = anchor(r);
    const [bx, by] = anchor(out);
    expect(bx).toBeCloseTo(ax!);
    expect(by).toBeCloseTo(ay!);
  });
});

describe("splitPropertyRules", () => {
  it("moves @property blocks out of the shadow stylesheet", () => {
    const css = `@layer x{.a{color:red}}@property --tw-a{syntax:"*";inherits:false}.b{--tw-a:1}@property --tw-b{syntax:"<length>";inherits:false;initial-value:0px}`;
    const { properties, rest } = splitPropertyRules(css);
    expect(properties).toContain("@property --tw-a");
    expect(properties).toContain("@property --tw-b");
    expect(rest).not.toContain("@property");
    expect(rest).toContain(".b{--tw-a:1}");
  });
});

describe("model upload", () => {
  it("accepts single-file model formats only", () => {
    expect(modelFileExtension("Fox.GLB")).toBe("glb");
    expect(modelFileExtension("scene.gltf")).toBe("gltf");
    expect(modelFileExtension("two-boxes.obj")).toBe("obj");
    expect(modelFileExtension("scene.bin")).toBeNull();
    expect(modelFileExtension("noext")).toBeNull();
  });
  it("embeds the file as a data URL with a model MIME type and the file name", async () => {
    const url = await fileToModelDataUrl(new File(["o a v 0 0 0"], "My Box.obj"));
    expect(url.startsWith("data:model/obj;base64,")).toBe(true);
    expect(url.endsWith("#name=My%20Box.obj")).toBe(true);
    const payload = url.slice(url.indexOf(",") + 1, url.indexOf("#"));
    expect(atob(payload)).toBe("o a v 0 0 0");
    await expect(fileToModelDataUrl(new File(["x"], "a.fbx"))).rejects.toThrow(/unsupported/);
  });
});
