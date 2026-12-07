/** Editor behaviour, including the camera-drag acceptance test. */
import { expect, test, type Page } from "@playwright/test";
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
  await page.waitForTimeout(800);
  const after = await inspect(page);
  expect(after.modelRotationY).toBeCloseTo(before.modelRotationY, 6);
  expect(after.camera.position).toEqual(before.camera.position);
});
