import type { Page } from "@playwright/test";
import type { InspectSnapshot } from "../../src/index";

export async function openViewer(page: Page, query: string): Promise<void> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`/tests/e2e/pages/viewer.html?${query}`);
  await page.waitForFunction(() => window.__s3dNew?.handles.length, undefined, { timeout: 60_000 });
  await page.evaluate(() => window.__s3dNew!.ready);
  if (errors.length) throw new Error(errors.join("\n"));
}

export function inspect(page: Page, i = 0): Promise<InspectSnapshot> {
  return page.evaluate((n) => window.__s3dNew!.handles[n]!.inspect(), i);
}

/** Scrolls and waits until the smoothed progress has converged on the scroll position and stopped. */
export async function scrollAndSettle(page: Page, y: number, i = 0): Promise<void> {
  await page.evaluate((v) => window.scrollTo(0, v), y);
  await page.waitForFunction(
    (n) => {
      const max = document.documentElement.scrollHeight - innerHeight;
      const want = max > 0 ? Math.min(1, scrollY / max) : 0;
      return Math.abs(window.__s3dNew!.handles[n]!.inspect().progress - want) < 1e-5;
    },
    i,
    { timeout: 10_000, polling: 50 },
  );
  // then until the smoothing tail has stopped completely
  let last = NaN;
  for (let stable = 0; stable < 4;) {
    await page.waitForTimeout(80);
    const p = await page.evaluate((n) => window.__s3dNew!.handles[n]!.inspect().progress, i);
    stable = p === last ? stable + 1 : 0;
    last = p;
  }
}
