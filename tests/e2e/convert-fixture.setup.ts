/**
 * Converts fixtures/points.legacy.json → fixtures/points.new.json with tools/legacy-to-new.ts.
 * Mesh keys come from the real mesh registry (the model is loaded once without keyframes).
 */
import { test } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { convertRow, type LegacyRow } from "../../tools/legacy-to-new";
import { inspect, openViewer } from "./helpers";

test("convert legacy fixture", async ({ page }) => {
  const legacy = JSON.parse(readFileSync("fixtures/points.legacy.json", "utf8")) as {
    meta: Record<string, { pageHeight: number }>;
    records: Record<string, LegacyRow>;
  };
  const out: Record<string, unknown> = {};
  for (const [name, row] of Object.entries(legacy.records)) {
    await openViewer(page, `record=${name}&convert=1`);
    const keys = (await inspect(page)).meshes.map((m) => m.key);
    out[name] = convertRow(row, {
      pageHeight: legacy.meta[name]!.pageHeight,
      meshKeys: keys,
      rewritePath: (p) => p.replace(/^(\.\.\/)+/, "/"),
    });
  }
  writeFileSync("fixtures/points.new.json", `${JSON.stringify(out, null, 2)}\n`);
});
