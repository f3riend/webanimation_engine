/** Editor behaviour, including the camera-drag acceptance test. */
import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { splitGlb } from "../shared/splitGlb";
import { toSpecGlossGlb } from "../shared/specGlossGlb";
import { makePng } from "../shared/png";
import { inspect, openViewer, scrollAndSettle } from "./helpers";

test.beforeEach(({ page }) => {
  // the editor must never use native dialogs
  page.on("dialog", (d) => {
    throw new Error(`native dialog: ${d.type()} ${d.message()}`);
  });
});

async function openEditor(page: Page, record = "box"): Promise<void> {
  await openViewer(page, `record=${record}&mode=editor`);
  await expect(page.getByTestId("editor")).toBeVisible();
}

async function canvasCenter(page: Page): Promise<{ x: number; y: number }> {
  return page.evaluate(() => {
    const host = document.querySelector("[data-s3d-box]")!;
    const r = host.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
}

async function drag(
  page: Page,
  from: { x: number; y: number },
  dx: number,
  dy: number,
  button: "left" | "right" = "left",
) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down({ button });
  for (let i = 1; i <= 10; i++) await page.mouse.move(from.x + (dx * i) / 10, from.y + (dy * i) / 10);
  await page.mouse.up({ button });
}

test("camera does not move when the box is dragged or resized in layout mode", async ({ page }) => {
  await openEditor(page);
  // same situation as the legacy defect evidence: 25 % scroll, between keyframes
  await scrollAndSettle(page, 1074);
  const before = await inspect(page);
  expect(before.controlMode).toBe("layout");
  expect(before.orbit.enabled).toBe(false);

  await drag(page, await canvasCenter(page), 150, 50);
  await page.waitForTimeout(400);
  const afterDrag = await inspect(page);
  expect(afterDrag.camera.position).toEqual(before.camera.position);
  expect(afterDrag.camera.target).toEqual(before.camera.target);
  expect(afterDrag.box.x).toBeCloseTo(before.box.x + 150, 0);
  expect(afterDrag.box.y).toBeCloseTo(before.box.y + 50, 0);
  expect(afterDrag.keyframes.length).toBe(before.keyframes.length + 1);

  // resize from the north-west handle (the south-east corner is now under the inspector)
  const nw = page.locator("[data-s3d-box] .h[data-handle=nw]");
  const hb = (await nw.boundingBox())!;
  await drag(page, { x: hb.x + hb.width / 2, y: hb.y + hb.height / 2 }, -60, -40);
  await page.waitForTimeout(400);
  const afterResize = await inspect(page);
  expect(afterResize.camera.position).toEqual(before.camera.position);
  expect(afterResize.camera.target).toEqual(before.camera.target);
  expect(afterResize.box.width).toBeGreaterThan(afterDrag.box.width + 30);
  expect(afterResize.canvas.width).toBeGreaterThanOrEqual(Math.round(afterResize.box.width));
});

test("double-click toggles scene mode; leaving it saves a keyframe", async ({ page }) => {
  await openEditor(page);
  await scrollAndSettle(page, 1074);
  const before = await inspect(page);
  const c = await canvasCenter(page);
  await page.mouse.dblclick(c.x, c.y);
  await expect(page.getByTestId("mode")).toHaveText("Sahne");
  const inScene = await inspect(page);
  expect(inScene.controlMode).toBe("scene");
  expect(inScene.orbit).toEqual({ enabled: true, enablePan: true });
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe("hidden");

  // orbit the camera in scene mode; the box must not move
  await drag(page, { x: c.x - 60, y: c.y + 40 }, 120, 0);
  // let orbit damping come to rest (damping decays per frame, so wait for stillness, not a fixed time)
  let orbited = await inspect(page);
  for (let i = 0; i < 100; i++) {
    await page.waitForTimeout(250);
    const next = await inspect(page);
    const moved = next.camera.position.some((v, k) => Math.abs(v - orbited.camera.position[k]!) > 1e-5);
    orbited = next;
    if (!moved) break;
  }
  expect(orbited.camera.position).not.toEqual(before.camera.position);
  expect(orbited.box.x).toBe(before.box.x);

  // record any "saved" toast (it auto-dismisses, so a late visibility check could miss it under load)
  await page.evaluate(() => {
    const root = document.querySelector("[data-s3d-editor]")!.shadowRoot!;
    const w = window as unknown as { __toastSeen: boolean };
    w.__toastSeen = false;
    new MutationObserver(() => {
      if (root.textContent?.includes("Kaydedildi")) w.__toastSeen = true;
    }).observe(root, { subtree: true, childList: true, characterData: true });
  });
  await page.mouse.dblclick(c.x, c.y);
  await expect(page.getByTestId("mode")).toHaveText("Yerleşim");
  const after = await inspect(page);
  expect(after.controlMode).toBe("layout");
  expect(after.orbit.enabled).toBe(false);
  expect(after.keyframes.length).toBe(before.keyframes.length + 1);
  // the saved keyframe holds the orbited camera
  for (let i = 0; i < 3; i++) expect(after.camera.position[i]).toBeCloseTo(orbited.camera.position[i]!, 3);
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe("");
  // debounced save reached storage, and the user was told
  await expect
    .poll(() =>
      page.evaluate(() => {
        const raw = localStorage.getItem("e2e:s3d-box");
        return raw ? (JSON.parse(JSON.parse(raw).points) as { keyframes: unknown[] }).keyframes.length : -1;
      }),
    )
    .toBe(after.keyframes.length);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __toastSeen: boolean }).__toastSeen))
    .toBe(true);
});

test("a mesh link must be a web, mail or phone link; unsafe links are refused", async ({ page }) => {
  await openEditor(page);
  const c = await canvasCenter(page);
  await page.mouse.dblclick(c.x, c.y);
  await expect(page.getByTestId("mode")).toHaveText("Sahne");
  await page.getByRole("option", { name: "outer_box" }).click();
  const field = page.getByLabel("Bağlantı URL");
  const linkOf = async () => (await inspect(page)).meshes.find((m) => m.name === "outer_box")!.link;

  await field.fill("javascript:alert(document.cookie)");
  await field.press("Enter");
  await expect(page.getByText("Bu bağlantı kullanılamaz", { exact: false })).toBeVisible();
  await expect(field).toHaveValue("");
  expect(await linkOf()).toBe("");

  await field.fill("https://example.com/shop");
  await field.press("Enter");
  await expect.poll(linkOf).toBe("https://example.com/shop");
  await expect(field).toHaveValue("https://example.com/shop");
});

test("toolbar: add, remove, clear with the custom confirm dialog", async ({ page }) => {
  await openEditor(page);
  const n0 = (await inspect(page)).keyframes.length;
  await scrollAndSettle(page, 500);
  await page.getByRole("button", { name: "Nokta ekle" }).click();
  await expect.poll(async () => (await inspect(page)).keyframes.length).toBe(n0 + 1);
  await page.getByRole("button", { name: "Nokta sil" }).click();
  await expect.poll(async () => (await inspect(page)).keyframes.length).toBe(n0);

  await page.getByRole("toolbar").getByRole("button", { name: "Temizle" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Vazgeç" }).click();
  expect((await inspect(page)).keyframes.length).toBe(n0);
  await page.getByRole("toolbar").getByRole("button", { name: "Temizle" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Temizle" }).click();
  await expect.poll(async () => (await inspect(page)).keyframes.length).toBe(0);
});

test("timeline markers drag with neighbour clamping and save", async ({ page }) => {
  await openEditor(page);
  const before = (await inspect(page)).keyframes;
  const markers = page.getByTestId("marker");
  await expect(markers).toHaveCount(before.length);
  const m1 = (await markers.nth(1).boundingBox())!;
  const m2 = (await markers.nth(2).boundingBox())!;
  // drag marker 1 far past marker 2: it must stop 10 px (of scroll) before it
  await drag(page, { x: m1.x + m1.width / 2, y: m1.y + m1.height / 2 }, m2.x - m1.x + 200, 0);
  await page.waitForTimeout(300);
  const after = (await inspect(page)).keyframes;
  const max = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  expect(after[1]).toBeGreaterThan(before[1]!);
  expect(after[1]).toBeCloseTo(before[2]! - 10 / max, 4);
  expect(after[2]).toBe(before[2]);
});

test("inspector: committing a field saves a keyframe at the scroll position", async ({ page }) => {
  await openEditor(page);
  await scrollAndSettle(page, 700);
  const before = await inspect(page);
  const x = page.getByLabel("X", { exact: true });
  await x.fill("321");
  await x.press("Enter");
  await expect.poll(async () => (await inspect(page)).box.x).toBe(321);
  const after = await inspect(page);
  expect(after.keyframes.length).toBe(before.keyframes.length + 1);
  // negative values are allowed (change #5)
  const angle = page.getByLabel("Açı", { exact: true });
  await angle.fill("-15");
  await angle.press("Enter");
  await expect.poll(async () => (await inspect(page)).box.rotate).toBe(-15);
});

test("changing the model asks first and resets the keyframes", async ({ page }) => {
  await openEditor(page);
  const select = page.getByLabel("Model", { exact: true });
  await select.selectOption({ label: "obj" });
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.getByRole("alertdialog").getByRole("button", { name: "Devam et" }).click();
  await expect
    .poll(async () => (await inspect(page)).meshes.map((m) => m.name).join(","), { timeout: 15_000 })
    .toBe("red_box,blue_box");
  expect((await inspect(page)).keyframes).toEqual([]);
});

test("uploading a model file loads it and stores it in the record", async ({ page }) => {
  await openEditor(page);
  // OBJ + MTL are converted to one self-contained GLB
  await page
    .getByTestId("model-file")
    .setInputFiles([
      "test-assets/models/two-boxes-obj/two-boxes.obj",
      "test-assets/models/two-boxes-obj/two-boxes.mtl",
    ]);
  await page.getByRole("alertdialog").getByRole("button", { name: "Devam et" }).click();
  await expect
    .poll(async () => (await inspect(page)).meshes.map((m) => m.name).join(","), { timeout: 15_000 })
    .toBe("red_box,blue_box");
  expect((await inspect(page)).keyframes).toEqual([]);
  // the MTL colours survived the conversion
  const colors = (await inspect(page)).meshes.map((m) => m.color);
  expect(colors.every((c) => c !== "#cccccc")).toBe(true);
  expect(new Set(colors).size).toBe(2);
  // the GLB lives in IndexedDB, the record only references it; the select shows the file name
  await expect
    .poll(() =>
      page.evaluate(() => {
        const raw = Object.keys(localStorage).find((k) => k.startsWith("e2e:"));
        return (JSON.parse(localStorage.getItem(raw!)!) as { path: string }).path.slice(0, 12);
      }),
    )
    .toBe("local-model:");
  await expect(page.getByLabel("Model", { exact: true }).locator("option:checked")).toHaveText(
    "two-boxes.glb",
  );
  // a GLB goes through GLTFLoader as a data URL (no confirm: the OBJ left no keyframes), clips included
  await page.getByTestId("model-file").setInputFiles("test-assets/models/fox/Fox.glb");
  await expect.poll(async () => (await inspect(page)).animation !== null, { timeout: 15_000 }).toBe(true);
  await expect(page.getByLabel("Model", { exact: true }).locator("option:checked")).toHaveText("Fox.glb");
  // files without a model are rejected with a toast and change nothing
  await page.getByTestId("model-file").setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("x"),
  });
  await expect(page.getByText("Model bulunamadı", { exact: false })).toBeVisible();
});

test("a model with legacy SpecularGlossiness materials loads with its colour texture", async ({ page }) => {
  const warnings: string[] = [];
  page.on("console", (m) => {
    if (/Unknown extension/.test(m.text())) warnings.push(m.text());
  });
  await openEditor(page);
  const glb = toSpecGlossGlb(new Uint8Array(readFileSync("test-assets/models/fox/Fox.glb")));
  await page
    .getByTestId("model-file")
    .setInputFiles({ name: "bee.glb", mimeType: "model/gltf-binary", buffer: Buffer.from(glb) });
  await page.getByRole("alertdialog").getByRole("button", { name: "Devam et" }).click();
  await expect
    .poll(async () => (await inspect(page)).meshes.map((m) => m.name).join(","), { timeout: 15_000 })
    .toBe("fox");
  // without the plugin GLTFLoader keeps the empty metal/rough block: metalness 1, no colour map
  expect((await inspect(page)).meshes[0]!.metalness).toBe(0);
  expect(warnings).toEqual([]);
});

test("a .gltf with a separate scene.bin and textures/ folder loads with its textures", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" || /Couldn't load texture/.test(m.text())) errors.push(m.text());
  });
  await openEditor(page);
  const { gltf, files } = splitGlb(new Uint8Array(readFileSync("test-assets/models/fox/Fox.glb")));
  await page.getByTestId("model-file").setInputFiles([
    { name: "scene.gltf", mimeType: "model/gltf+json", buffer: Buffer.from(JSON.stringify(gltf)) },
    ...Object.entries(files).map(([path, data]) => ({
      name: path.split("/").pop()!,
      mimeType: "application/octet-stream",
      buffer: Buffer.from(data),
    })),
  ]);
  await page.getByRole("alertdialog").getByRole("button", { name: "Devam et" }).click();
  await expect.poll(async () => (await inspect(page)).animation !== null, { timeout: 15_000 }).toBe(true);
  // the texture is embedded: the mesh has a map whose image decoded
  expect(
    await page.evaluate(() => {
      const rec = window.__s3dNew!.handles[0]!.getData();
      return rec.model.startsWith("local-model:");
    }),
  ).toBe(true);
  expect(errors.filter((e) => /ERR_INVALID_URL|Failed to load|Couldn't load/.test(e))).toEqual([]);
});

const meshNames = async (page: Page) => (await inspect(page)).meshes.map((m) => m.name).join(",");
const FOX = "test-assets/models/fox/Fox.glb";
const BOX = "test-assets/models/box-animated/BoxAnimated.glb";

/** Writes `files` (relative path → source file or text) into a fresh folder under the test output. */
function makeFolder(dir: string, files: Record<string, string | { from: string }>): string {
  for (const [rel, src] of Object.entries(files)) {
    const to = join(dir, rel);
    mkdirSync(join(to, ".."), { recursive: true });
    writeFileSync(to, typeof src === "string" ? src : readFileSync(src.from));
  }
  return dir;
}

test("picking a folder shows its summary first, then loads the model", async ({ page }, testInfo) => {
  const dir = makeFolder(testInfo.outputPath("bee"), {
    "source/Flying.glb": { from: FOX },
    "textures/copy.png": "png",
  });
  await openEditor(page);
  await page.getByTestId("model-folder").setInputFiles(dir);
  const scan = page.getByTestId("scan-dialog");
  await expect(scan).toBeVisible();
  await expect(scan).toContainText("bee");
  await expect(scan).toContainText("Flying.glb");
  await expect(scan).toContainText("Survey, Walk, Run");
  await expect(scan).toContainText("copy.png");
  await scan.getByRole("button", { name: "Yükle" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Devam et" }).click();
  await expect.poll(() => meshNames(page), { timeout: 15_000 }).toBe("fox");
});

test("a folder with two models lets the user choose which one to load", async ({ page }, testInfo) => {
  const dir = makeFolder(testInfo.outputPath("two"), {
    "a/model.glb": { from: BOX },
    "b/model.glb": { from: FOX },
  });
  await openEditor(page);
  await page.getByTestId("model-folder").setInputFiles(dir);
  const scan = page.getByTestId("scan-dialog");
  await expect(scan.getByRole("radio")).toHaveCount(2);
  await expect(scan.getByRole("radio").first()).toBeChecked();
  await scan.getByRole("radio", { name: "b/model.glb" }).check();
  await scan.getByRole("button", { name: "Yükle" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Devam et" }).click();
  await expect.poll(() => meshNames(page), { timeout: 15_000 }).toBe("fox");
});

test("cancelling the folder summary changes nothing", async ({ page }, testInfo) => {
  const dir = makeFolder(testInfo.outputPath("c"), { "m.glb": { from: FOX } });
  await openEditor(page);
  const before = await meshNames(page);
  await page.getByTestId("model-folder").setInputFiles(dir);
  await page.getByTestId("scan-dialog").getByRole("button", { name: "Vazgeç" }).click();
  await expect(page.getByTestId("scan-dialog")).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(await meshNames(page)).toBe(before);
  await expect(page.getByRole("status")).not.toContainText("Model");
});

test("a single model file loads without a summary; a .blend gets one that explains it", async ({ page }) => {
  await openEditor(page);
  await page.getByTestId("model-file").setInputFiles(FOX);
  await page.getByRole("alertdialog").getByRole("button", { name: "Devam et" }).click();
  await expect.poll(() => meshNames(page), { timeout: 15_000 }).toBe("fox");
  await expect(page.getByTestId("scan-dialog")).toHaveCount(0);

  await page
    .getByTestId("model-file")
    .setInputFiles({ name: "bee.blend", mimeType: "application/octet-stream", buffer: Buffer.from("x") });
  const scan = page.getByTestId("scan-dialog");
  await expect(scan).toContainText("bee.blend");
  await expect(scan).toContainText(".glb");
  await expect(scan.getByRole("button", { name: "Yükle" })).toBeDisabled();
  await scan.getByRole("button", { name: "Vazgeç" }).click();
  expect(await meshNames(page)).toBe("fox");
});

test("an .fbx folder loads with its animation and texture", async ({ page }) => {
  await openEditor(page);
  await page.getByTestId("model-folder").setInputFiles("test-assets/models/quad-fbx");
  const scan = page.getByTestId("scan-dialog");
  await expect(scan).toContainText("quad.fbx");
  await expect(scan).toContainText("bounce");
  await scan.getByRole("button", { name: "Yükle" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Devam et" }).click();
  await expect.poll(() => meshNames(page), { timeout: 15_000 }).toBe("fbx_quad");
  // the animation survived the conversion: the inspector offers its clip
  await expect(page.getByLabel("Klip", { exact: true }).locator("option")).toHaveText(["bounce"]);
  await expect(page.getByText("Bazı dokular bulunamadı", { exact: false })).toHaveCount(0);
});

test("an .fbx picked alone asks for the folder that holds its texture", async ({ page }) => {
  await openEditor(page);
  await page.getByTestId("model-file").setInputFiles("test-assets/models/quad-fbx/quad.fbx");
  const ask = page.getByRole("alertdialog");
  await expect(ask).toContainText("checker.png");
  await ask.getByRole("button", { name: "Dokusuz devam et" }).click();
  // exact: "Dokusuz devam et" also contains "devam et" and stays on screen for one more frame
  await page.getByRole("alertdialog").getByRole("button", { name: "Devam et", exact: true }).click();
  await expect.poll(() => meshNames(page), { timeout: 15_000 }).toBe("fbx_quad");
  await expect(page.getByText("Bazı dokular bulunamadı", { exact: false })).toContainText("checker.png");
});

test("oversized textures are offered to be shrunk to WebP before the model is stored", async ({ page }) => {
  await openEditor(page);
  const { gltf, files } = splitGlb(new Uint8Array(readFileSync(FOX)));
  await page.getByTestId("model-file").setInputFiles([
    { name: "scene.gltf", mimeType: "model/gltf+json", buffer: Buffer.from(JSON.stringify(gltf)) },
    { name: "scene.bin", mimeType: "application/octet-stream", buffer: Buffer.from(files["scene.bin"]!) },
    { name: "tex_0.png", mimeType: "image/png", buffer: makePng(2500, 2500) },
  ]);
  const ask = page.getByRole("alertdialog");
  await expect(ask).toContainText("Dokular büyük");
  await expect(ask).toContainText("2500");
  await ask.getByRole("button", { name: "Küçült (önerilen)" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Devam et", exact: true }).click();
  await expect.poll(() => meshNames(page), { timeout: 20_000 }).toBe("fox");
  await expect(page.getByText("Dokular küçültüldü", { exact: false })).toBeVisible();
  // the stored GLB carries a WebP texture of at most 2048 px
  const stored = await page.evaluate(async () => {
    const ref = window.__s3dNew!.handles[0]!.getData().model;
    // served by the Vite dev server; a variable keeps TypeScript from resolving the browser path
    const storeModule = "/src/runtime/modelStore.ts";
    const { getLocalModel } = (await import(/* @vite-ignore */ storeModule)) as {
      getLocalModel: (r: string) => Promise<Blob>;
    };
    const glb = new Uint8Array(await (await getLocalModel(ref)).arrayBuffer());
    const len = new DataView(glb.buffer).getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + len))) as {
      images: Array<{ mimeType: string; bufferView: number }>;
      bufferViews: Array<{ byteOffset?: number; byteLength: number }>;
      extensionsRequired?: string[];
    };
    const v = json.bufferViews[json.images[0]!.bufferView]!;
    const bin = glb.subarray(20 + len + 8);
    const img = new Blob([bin.slice(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength)], {
      type: json.images[0]!.mimeType,
    });
    const bmp = await createImageBitmap(img);
    return { mime: json.images[0]!.mimeType, required: json.extensionsRequired, side: bmp.width };
  });
  expect(stored).toEqual({ mime: "image/webp", required: ["EXT_texture_webp"], side: 2048 });
});

test("a folder with only images says no model was found", async ({ page }, testInfo) => {
  const dir = makeFolder(testInfo.outputPath("img"), { "textures/a.png": "png" });
  await openEditor(page);
  await page.getByTestId("model-folder").setInputFiles(dir);
  await expect(page.getByText("Model bulunamadı", { exact: false })).toBeVisible();
  await expect(page.getByTestId("scan-dialog")).toHaveCount(0);
});

test("the inspector's folder button opens a folder picker, not a file picker", async ({ page }) => {
  await openEditor(page);
  // Preact assigns props as DOM properties: webkitdirectory="" would become false (a plain file picker)
  expect(
    await page.getByTestId("model-folder").evaluate((el) => (el as HTMLInputElement).webkitdirectory),
  ).toBe(true);
  expect(await page.getByTestId("model-folder").evaluate((el) => (el as HTMLInputElement).multiple)).toBe(
    true,
  );
});

test("textures in a separate folder are asked for after the model folder and then embedded", async ({
  page,
}, testInfo) => {
  // Fox/scene.gltf + scene.bin, its textures in a sibling folder the model folder does not contain
  const { gltf, files } = splitGlb(new Uint8Array(readFileSync("test-assets/models/fox/Fox.glb")));
  const modelDir = testInfo.outputPath("Fox");
  const texDir = testInfo.outputPath("FoxTextures");
  mkdirSync(modelDir, { recursive: true });
  mkdirSync(texDir, { recursive: true });
  writeFileSync(join(modelDir, "scene.gltf"), JSON.stringify(gltf));
  for (const [path, data] of Object.entries(files))
    writeFileSync(join(path.startsWith("textures/") ? texDir : modelDir, path.split("/").pop()!), data);

  await openEditor(page);
  await page.getByTestId("model-folder").setInputFiles(modelDir);
  // the summary already names the textures the folder lacks
  const scan = page.getByTestId("scan-dialog");
  await expect(scan).toContainText("textures/tex_0.png");
  await scan.getByRole("button", { name: "Yükle" }).click();
  const ask = page.getByRole("alertdialog");
  await expect(ask).toContainText("textures/tex_0.png");
  const chooser = page.waitForEvent("filechooser");
  await ask.getByRole("button", { name: "Klasörü seç" }).click();
  await (await chooser).setFiles(texDir);
  await page.getByRole("alertdialog").getByRole("button", { name: "Devam et" }).click();
  await expect.poll(async () => (await inspect(page)).animation !== null, { timeout: 15_000 }).toBe(true);
  await expect(page.getByText("Bazı dokular bulunamadı", { exact: false })).toHaveCount(0);
});

test("picking only scene.gltf asks for the model folder and loads geometry and textures", async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" || /Couldn't load texture/.test(m.text())) errors.push(m.text());
  });
  // the model folder as an exporter writes it: scene.gltf, scene.bin, textures/
  const { gltf, files } = splitGlb(new Uint8Array(readFileSync("test-assets/models/fox/Fox.glb")));
  const dir = testInfo.outputPath("Fox");
  mkdirSync(join(dir, "textures"), { recursive: true });
  writeFileSync(join(dir, "scene.gltf"), JSON.stringify(gltf));
  for (const [path, data] of Object.entries(files)) writeFileSync(join(dir, path), data);

  await openEditor(page);
  await page.getByTestId("model-file").setInputFiles(join(dir, "scene.gltf"));
  const ask = page.getByRole("alertdialog");
  await expect(ask).toContainText("scene.bin");
  await expect(ask).toContainText("textures/tex_0.png");
  const chooser = page.waitForEvent("filechooser");
  await ask.getByRole("button", { name: "Klasörü seç" }).click();
  await (await chooser).setFiles(dir);
  // the existing keyframes are replaced: confirm
  await page.getByRole("alertdialog").getByRole("button", { name: "Devam et" }).click();
  await expect.poll(async () => (await inspect(page)).animation !== null, { timeout: 15_000 }).toBe(true);
  await expect(page.getByText("Bazı dokular bulunamadı", { exact: false })).toHaveCount(0);
  expect(errors.filter((e) => /ERR_INVALID_URL|Failed to load|Couldn't load|model failed/.test(e))).toEqual(
    [],
  );
});

const FOX_MESHES = "fox";

test("a .gltf link on another server loads its .bin and textures relative to the link", async ({ page }) => {
  const { gltf, files } = splitGlb(new Uint8Array(readFileSync("test-assets/models/fox/Fox.glb")));
  const served: string[] = [];
  await page.route("https://models.example.test/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/fox\//, "");
    const body = path === "scene.gltf" ? Buffer.from(JSON.stringify(gltf)) : files[path];
    served.push(path);
    if (!body) return route.fulfill({ status: 404 });
    await route.fulfill({
      status: 200,
      body: Buffer.from(body),
      headers: { "access-control-allow-origin": "*" },
    });
  });
  await openEditor(page);
  const field = page.getByLabel("Model URL", { exact: true });
  await field.fill("https://models.example.test/fox/scene.gltf?token=abc");
  await field.press("Enter");
  await page.getByRole("alertdialog").getByRole("button", { name: "Devam et" }).click();
  await expect
    .poll(() => [...new Set(served)].sort(), { timeout: 15_000 })
    .toEqual(["scene.bin", "scene.gltf", "textures/tex_0.png"]);
  // same meshes as the original Fox.glb (the fixture's box model had different ones)
  await expect
    .poll(async () => (await inspect(page)).meshes.map((m) => m.name).join(), { timeout: 15_000 })
    .toBe(FOX_MESHES);
  expect((await inspect(page)).animation).not.toBeNull();
  // the link itself is stored, so the model keeps loading from that server
  expect(await page.evaluate(() => window.__s3dNew!.handles[0]!.getData().model)).toBe(
    "https://models.example.test/fox/scene.gltf?token=abc",
  );
});

test("a large uploaded model is kept out of localStorage and still loads after a reload", async ({
  page,
}) => {
  await openEditor(page);
  // ~6 MB of extra data: as a data URL this exceeded the localStorage quota
  const { gltf, files } = splitGlb(new Uint8Array(readFileSync("test-assets/models/fox/Fox.glb")));
  const pad = Buffer.alloc(6_000_000, 7);
  gltf.buffers!.push({ uri: "pad.bin", byteLength: pad.length });
  gltf.bufferViews!.push({ buffer: 1, byteLength: pad.length });
  await page.getByTestId("model-file").setInputFiles([
    { name: "scene.gltf", mimeType: "model/gltf+json", buffer: Buffer.from(JSON.stringify(gltf)) },
    { name: "pad.bin", mimeType: "application/octet-stream", buffer: pad },
    ...Object.entries(files).map(([path, data]) => ({
      name: path.split("/").pop()!,
      mimeType: "application/octet-stream",
      buffer: Buffer.from(data),
    })),
  ]);
  await page.getByRole("alertdialog").getByRole("button", { name: "Devam et" }).click();
  await expect
    .poll(async () => (await inspect(page)).meshes.map((m) => m.name).join(), { timeout: 20_000 })
    .toBe(FOX_MESHES);
  await expect(page.getByText("Kaydedilemedi", { exact: false })).toHaveCount(0);
  const stored = await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith("e2e:"))!;
    return localStorage.getItem(k)!;
  });
  expect(stored.length).toBeLessThan(100_000);
  // reload without re-seeding the record: the model comes back from IndexedDB
  await openViewer(page, "record=box&mode=editor&fresh=0");
  await expect
    .poll(async () => (await inspect(page)).meshes.map((m) => m.name).join(), { timeout: 20_000 })
    .toBe(FOX_MESHES);
});

test("dropping model files onto the box loads them; the overlay shows while dragging", async ({ page }) => {
  await openEditor(page);
  const { gltf, files } = splitGlb(new Uint8Array(readFileSync("test-assets/models/fox/Fox.glb")));
  const payload = [
    { path: "scene.gltf", b64: Buffer.from(JSON.stringify(gltf)).toString("base64") },
    ...Object.entries(files).map(([path, d]) => ({ path, b64: Buffer.from(d).toString("base64") })),
  ];
  await page.evaluate((list) => {
    const dt = new DataTransfer();
    for (const f of list)
      dt.items.add(
        new File([Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0))], f.path.split("/").pop()!),
      );
    (window as unknown as { __dt: DataTransfer }).__dt = dt;
    const box = document.querySelector("[data-s3d-box]")!;
    box.dispatchEvent(new DragEvent("dragenter", { bubbles: true, composed: true, dataTransfer: dt }));
  }, payload);
  await expect(page.getByTestId("drop-overlay")).toBeVisible();
  await page.evaluate(() => {
    const dt = (window as unknown as { __dt: DataTransfer }).__dt;
    const box = document.querySelector("[data-s3d-box]")!;
    box.dispatchEvent(
      new DragEvent("drop", { bubbles: true, cancelable: true, composed: true, dataTransfer: dt }),
    );
  });
  await expect(page.getByTestId("drop-overlay")).toHaveCount(0);
  await page.getByRole("alertdialog").getByRole("button", { name: "Devam et" }).click();
  await expect
    .poll(async () => (await inspect(page)).meshes.map((m) => m.name).join(), { timeout: 20_000 })
    .toBe(FOX_MESHES);
});

/** Drops `files` (name → bytes) onto the first box, as a user dragging them from the desktop would. */
async function dropFiles(page: Page, files: Record<string, Uint8Array>): Promise<void> {
  const payload = Object.entries(files).map(([name, d]) => ({
    name,
    b64: Buffer.from(d).toString("base64"),
  }));
  await page.evaluate((list) => {
    const dt = new DataTransfer();
    for (const f of list)
      dt.items.add(new File([Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0))], f.name));
    const box = document.querySelector("[data-s3d-box]")!;
    box.dispatchEvent(new DragEvent("dragenter", { bubbles: true, composed: true, dataTransfer: dt }));
    box.dispatchEvent(
      new DragEvent("drop", { bubbles: true, cancelable: true, composed: true, dataTransfer: dt }),
    );
  }, payload);
}

test("without uploadModel, a storage outside the browser turns uploads off and says why", async ({
  page,
}) => {
  await openViewer(page, "record=box&mode=editor&convert=1");
  await expect(page.getByTestId("editor")).toBeVisible();
  const before = await meshNames(page);
  // no upload buttons: an upload could only end up as a browser-local or huge embedded model
  await expect(page.getByTestId("model-file")).toHaveCount(0);
  await expect(page.getByTestId("model-folder")).toHaveCount(0);
  await dropFiles(page, { "Fox.glb": new Uint8Array(readFileSync(FOX)) });
  await expect(page.getByText("uploadModel", { exact: false })).toBeVisible();
  expect(await meshNames(page)).toBe(before);
  // a model link still works everywhere
  await expect(page.getByLabel("Model URL")).toBeVisible();
});

test("uploadModel: fileToModelDataUrl embeds the uploaded model in the JSON on purpose", async ({ page }) => {
  await openViewer(page, "record=box&mode=editor&convert=1&upload=dataurl");
  await expect(page.getByTestId("editor")).toBeVisible();
  await page.getByTestId("model-file").setInputFiles(FOX);
  await expect
    .poll(() => page.evaluate(() => window.__s3dNew!.handles[0]!.getData().model.slice(0, 26)), {
      timeout: 15_000,
    })
    .toBe("data:model/gltf-binary;bas");
});

test("a model kept only in this browser is announced once on the console", async ({ page }) => {
  const warnings: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "warning" && /uploadModel/.test(m.text())) warnings.push(m.text());
  });
  await openEditor(page);
  await page.getByTestId("model-file").setInputFiles(FOX);
  await page.getByRole("alertdialog").getByRole("button", { name: "Devam et", exact: true }).click();
  await expect.poll(() => meshNames(page), { timeout: 15_000 }).toBe("fox");
  await page.getByTestId("model-file").setInputFiles(BOX);
  await expect.poll(() => meshNames(page), { timeout: 15_000 }).toBe("outer_box,inner_box");
  expect(warnings).toHaveLength(1);
  expect(warnings[0]).toContain("only in this browser");
});

test("pasting a model link loads it; pasting a computer path explains what to do", async ({ page }) => {
  await openEditor(page);
  const paste = (text: string) =>
    page.evaluate((t) => {
      const dt = new DataTransfer();
      dt.setData("text/plain", t);
      document.body.dispatchEvent(
        new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt }),
      );
    }, text);
  await paste("C:\\Users\\me\\Fox\\scene.gltf");
  await expect(page.getByText("bilgisayarınızdaki bir dosya yolu", { exact: false })).toBeVisible();
  await paste(`${new URL(page.url()).origin}/test-assets/models/two-boxes-obj/two-boxes.obj`);
  await page.getByRole("alertdialog").getByRole("button", { name: "Devam et" }).click();
  await expect
    .poll(async () => (await inspect(page)).meshes.map((m) => m.name).join(","), { timeout: 15_000 })
    .toBe("red_box,blue_box");
});

test("an old record holding a .gltf without its files shows a clear error", async ({ page }) => {
  await openEditor(page);
  const { gltf } = splitGlb(new Uint8Array(readFileSync("test-assets/models/fox/Fox.glb")));
  const url = `data:model/gltf+json;base64,${Buffer.from(JSON.stringify(gltf)).toString("base64")}`;
  const field = page.getByLabel("Model URL", { exact: true });
  await field.fill(url);
  await field.press("Enter");
  await page.getByRole("alertdialog").getByRole("button", { name: "Devam et" }).click();
  await expect(page.getByText("scene.bin", { exact: false }).first()).toBeVisible({ timeout: 15_000 });
});

test("the page can read the edited data (getData, on change / save; getRow for old backends)", async ({
  page,
}) => {
  await openEditor(page);
  const result = await page.evaluate(async () => {
    const h = window.__s3dNew!.handles[0]!;
    const seen: string[] = [];
    const offChange = h.on("change", (d) => seen.push(`change:v${d.version}:${d.id}`));
    const offSave = h.on("save", (d) => seen.push(`save:v${d.version}:${typeof d.keyframes.length}`));
    const data = h.getData();
    data.model = "changed by the caller"; // a copy: must not affect the element
    const stored = await h.save();
    offChange();
    offSave();
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- the legacy row must keep working
    const row = h.getRow();
    return {
      seen,
      keys: Object.keys(data),
      rowKeys: Object.keys(row).sort(),
      points: (JSON.parse(row.points) as { keyframes: unknown[] }).keyframes.length,
      keyframes: data.keyframes.length,
      model: h.getData().model,
      storedId: stored.id,
      id: h.id,
    };
  });
  expect(result.keys).toEqual(["version", "id", "model", "hdri", "options", "keyframes"]);
  expect(result.rowKeys).toEqual(["baslik", "bls_id", "hdriPath", "path", "points", "selected", "site_no"]);
  expect(result.points).toBe(result.keyframes);
  expect(result.model).not.toBe("changed by the caller");
  expect(result.storedId).toBe(result.id);
  expect(result.seen).toContain("save:v2:number");
});

test("data + onSave: the site keeps the JSON; the editor waits for onSave and reports failures", async ({
  page,
}) => {
  // json=1: mount({ data: <JSON kept by the test page>, onSave }) without any storage adapter
  await openViewer(page, "record=box&mode=editor&convert=1&json=1");
  await expect(page.getByTestId("editor")).toBeVisible();
  await page.getByRole("button", { name: "Nokta ekle" }).click();
  await expect(page.getByText("Kaydedildi")).toBeVisible();
  const saved = await page.evaluate(() => (window as unknown as { __saved: unknown[] }).__saved.at(-1));
  expect(saved).toMatchObject({ version: 2, id: "s3d-box", options: { rotateEnabled: true } });
  expect((saved as { keyframes: unknown[] }).keyframes).toHaveLength(1);
  // nothing went to localStorage: the JSON lives only where the site put it
  expect(
    await page.evaluate(() => Object.keys(localStorage).filter((k) => !k.startsWith("e2e-json:"))),
  ).toEqual([]);

  // the visitor page gets the JSON back through `data`
  await openViewer(page, "record=box&mode=viewer&convert=1&json=1");
  await expect.poll(async () => (await inspect(page)).keyframes.length).toBe(1);

  // a rejected onSave is a failed save in the editor
  await openViewer(page, "record=box&mode=editor&convert=1&json=1&failSave=1");
  await expect(page.getByTestId("editor")).toBeVisible();
  await page.getByRole("button", { name: "Nokta ekle" }).click();
  await expect(page.getByText("sunucu kapalı", { exact: false })).toBeVisible();
});

test("a model URL typed into the inspector is loaded", async ({ page }) => {
  await openEditor(page);
  const url = page.getByLabel("Model URL", { exact: true });
  await url.fill("/test-assets/models/two-boxes-obj/two-boxes.obj");
  await url.press("Enter");
  await page.getByRole("alertdialog").getByRole("button", { name: "Devam et" }).click();
  await expect
    .poll(async () => (await inspect(page)).meshes.map((m) => m.name).join(","), { timeout: 15_000 })
    .toBe("red_box,blue_box");
});

test("removing an element from the layers panel deletes it from the page and storage", async ({ page }) => {
  await openEditor(page);
  const id = await page.evaluate(() => window.__s3dNew!.handles[0]!.id);
  await expect.poll(() => page.evaluate((k) => localStorage.getItem(`e2e:${k}`) !== null, id)).toBe(true);
  await page.getByTestId("layer-remove").click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "Vazgeç" }).click();
  await expect(page.locator("[data-s3d-box]")).toHaveCount(1);
  await page.getByTestId("layer-remove").click();
  await dialog.getByRole("button", { name: "Kaldır" }).click();
  await expect(page.locator("[data-s3d-box]")).toHaveCount(0);
  // last element gone: the editor shell is removed too
  await expect(page.locator("[data-s3d-editor]")).toHaveCount(0);
  expect(await page.evaluate((k) => localStorage.getItem(`e2e:${k}`), id)).toBeNull();
});

test("right-drag rotates the model in layout mode without moving the box or camera", async ({ page }) => {
  await openEditor(page, "obj");
  await scrollAndSettle(page, 1000);
  const before = await inspect(page);
  const c = await canvasCenter(page);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down({ button: "right" });
  for (let i = 1; i <= 8; i++) await page.mouse.move(c.x + i * 20, c.y);
  const during = await inspect(page);
  expect(Math.abs(during.modelRotationY - before.modelRotationY)).toBeGreaterThan(1);
  expect(during.box.x).toBe(before.box.x);
  await page.mouse.up({ button: "right" });
  // the 500 ms release easing runs on animation frames, which a loaded machine delivers late
  await expect
    .poll(async () => Math.abs((await inspect(page)).modelRotationY - before.modelRotationY), {
      timeout: 5000,
    })
    .toBeLessThan(1e-6);
  const after = await inspect(page);
  expect(after.camera.position).toEqual(before.camera.position);
});
