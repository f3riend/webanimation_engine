/** Viewer behaviour that the baseline does not cover. */
import { expect, test, type Page } from "@playwright/test";
import { inspect, openViewer, scrollAndSettle } from "./helpers";

/** Client coordinates of a box-local point, honouring the box transform (rotation). */
function boxLocalToClient(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  return page.evaluate(
    ([lx, ly]) => {
      const host = document.querySelector<HTMLElement>("[data-s3d-box]")!;
      const m = new DOMMatrix(getComputedStyle(host).transform);
      const w = host.offsetWidth;
      const h = host.offsetHeight;
      const p = m.transformPoint(new DOMPoint(lx! - w / 2, ly! - h / 2));
      return { x: p.x + w / 2 - scrollX, y: p.y + h / 2 - scrollY };
    },
    [x, y],
  );
}

test("renderer keeps its size on window resize", async ({ page }) => {
  await openViewer(page, "record=box");
  await scrollAndSettle(page, 1000);
  const before = await inspect(page);
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.waitForTimeout(50);
  const soon = await inspect(page);
  await page.waitForTimeout(800);
  const later = await inspect(page);
  for (const s of [soon, later]) {
    expect(s.canvas.width).toBeGreaterThanOrEqual(Math.round(s.box.width));
    expect(s.canvas.height).toBeGreaterThanOrEqual(Math.round(s.box.height));
  }
  expect(before.canvas.width).toBeGreaterThan(100);
});

test("rotate-and-release: left drag rotates, release eases back", async ({ page }) => {
  await openViewer(page, "record=obj");
  await scrollAndSettle(page, 1000);
  const s = await inspect(page);
  const start = await boxLocalToClient(page, s.box.width / 2, s.box.height / 2);
  const camBefore = s.camera.position;
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(start.x + i * 20, start.y);
  const during = await inspect(page);
  expect(Math.abs(during.modelRotationY - s.modelRotationY)).toBeGreaterThan(1);
  await page.mouse.up();
  await page.waitForTimeout(250);
  const mid = await inspect(page);
  expect(Math.abs(mid.modelRotationY - s.modelRotationY)).toBeGreaterThan(0.01);
  await page.waitForTimeout(500);
  const after = await inspect(page);
  expect(after.modelRotationY).toBeCloseTo(s.modelRotationY, 6);
  expect(after.camera.position).toEqual(camBefore);
});

test("clicking a linked mesh opens the link (new tab)", async ({ page }) => {
  // fox: a single mesh, so nothing can occlude it
  await openViewer(page, "record=fox");
  // keyframe 1 (progress 0.3) gives the mesh a link that opens in a new tab
  const max = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  await scrollAndSettle(page, Math.round(max * 0.35));
  const s = await inspect(page);
  const mesh = s.meshes.find((m) => m.name === "fox")!;
  expect(mesh.link).toBe("https://example.com/one");
  await page.evaluate(() => {
    (window as unknown as { __opened: unknown[] }).__opened = [];
    window.open = ((...args: unknown[]) => {
      (window as unknown as { __opened: unknown[] }).__opened.push(args);
      return null;
    }) as typeof window.open;
  });
  // the projected centre can fall between the legs: probe around it until the mesh is hit
  const opened = async () => page.evaluate(() => (window as unknown as { __opened: unknown[][] }).__opened);
  outer: for (let dy = -60; dy <= 60; dy += 20) {
    for (let dx = -80; dx <= 80; dx += 20) {
      const p = await boxLocalToClient(page, mesh.screen[0] + dx, mesh.screen[1] + dy);
      await page.mouse.click(p.x, p.y);
      if ((await opened()).length) break outer;
    }
  }
  expect((await opened())[0]?.slice(0, 2)).toEqual(["https://example.com/one", "_blank"]);
});

test("every instance animates and idle pages do not render", async ({ page }) => {
  await openViewer(page, "records=box,obj");
  const max = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  const a0 = await inspect(page, 0);
  const b0 = await inspect(page, 1);
  await scrollAndSettle(page, Math.round(max * 0.5));
  await scrollAndSettle(page, Math.round(max * 0.5), 1);
  const a1 = await inspect(page, 0);
  const b1 = await inspect(page, 1);
  expect(a1.box.x).not.toBe(a0.box.x);
  expect(b1.box.x).not.toBe(b0.box.x);
  expect(b1.camera.position).not.toEqual(b0.camera.position);
  // obj (index 1) has no animation clips: once settled it must not render at all
  await page.waitForTimeout(300);
  const r0 = (await inspect(page, 1)).renders;
  await page.waitForTimeout(1000);
  expect((await inspect(page, 1)).renders).toBe(r0);
});

test("a restored scroll position is applied immediately, without animating from the top", async ({
  page,
}) => {
  await openViewer(page, "record=box");
  await scrollAndSettle(page, 2500);
  const expected = await inspect(page);
  await page.reload();
  await page.waitForFunction(() => window.__s3dNew?.handles.length);
  await page.evaluate(() => window.__s3dNew!.ready);
  // first frames after load: already at the restored position (no sweep from 0)
  const s = await inspect(page);
  expect(await page.evaluate(() => scrollY)).toBe(2500);
  expect(s.progress).toBeCloseTo(expected.progress, 4);
  expect(s.box.y).toBeCloseTo(expected.box.y, 1);
});

test("destroy removes the box and stops reacting to scroll", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openViewer(page, "record=fox");
  await page.evaluate(() => window.__s3dNew!.handles[0]!.destroy());
  expect(await page.locator("[data-s3d-box]").count()).toBe(0);
  await page.evaluate(() => window.scrollTo(0, 2000));
  await page.waitForTimeout(500);
  expect(errors).toEqual([]);
});
