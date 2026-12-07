/** Smoke tests for the built bundles (skipped when dist/ has not been built). */
import { expect, test } from "@playwright/test";
import { existsSync } from "node:fs";

test.skip(!existsSync("dist/allinone3d.iife.js"), "run `npm run build` first");

test("IIFE build: viewer works, editor mode fails with a clear error", async ({ page }) => {
  await page.goto("/tests/e2e/pages/dist-iife.html");
  const r = await page.evaluate(
    () => (window as unknown as { __result: Promise<{ editor: string; meshes: number }> }).__result,
  );
  expect(r.editor).toContain("not available in the classic <script> (IIFE) build");
  expect(r.meshes).toBe(1);
});

test("ESM build: the editor chunk loads on demand", async ({ page }) => {
  const requested: string[] = [];
  page.on("request", (req) => requested.push(req.url()));
  await page.goto("/tests/e2e/pages/dist-esm.html");
  const r = await page.evaluate(
    () => (window as unknown as { __result: Promise<{ mode: string; editor: boolean }> }).__result,
  );
  expect(r).toEqual({ mode: "layout", editor: true });
  expect(requested.some((u) => /\/dist\/chunks\/editor-[\w-]+\.js(\?.*)?$/.test(u))).toBe(true);
});
