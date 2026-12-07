import type { Page } from "@playwright/test";

export const RECORDS = ["box", "fox", "obj"] as const;
export type RecordName = (typeof RECORDS)[number];

/** Opens the legacy harness and waits until the model is loaded and all loading overlays are gone. */
export async function openLegacy(page: Page, record: RecordName, empty = false): Promise<void> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`/legacy/harness/index.html?record=${record}${empty ? "&empty=1" : ""}`);
  await page.waitForFunction(
    () => {
      const s = (window as unknown as { __s3d?: { instances: Array<Record<string, unknown>> } }).__s3d;
      const i = s?.instances[0] as
        | { model?: unknown; element?: HTMLElement; hasAnimations?: boolean; mixer?: unknown }
        | undefined;
      return !!i?.model && !!i.element && i.element.querySelectorAll(".loading-container").length === 0;
    },
    undefined,
    { timeout: 60_000, polling: 250 },
  );
  // let the post-load scrollTo(+8/-8) hack, ScrollSmoother and scrub settle
  await page.waitForTimeout(2500);
  if (errors.length) throw new Error(`legacy page errors:\n${errors.join("\n")}`);
}
