/**
 * Behavioural equivalence with the legacy baseline (baseline/legacy.baseline.json).
 *
 * Mapping: each legacy stop is located in its legacy segment (the measured ScrollTrigger start/end),
 * giving (segment, local t). The new page is scrolled to the same (segment, t) in normalised
 * progress. This removes approved change #2 (keyframes no longer land ±8 px off) from the
 * comparison and checks everything else numerically.
 *
 * Stop 0 is compared against keyframe 0 instead of the legacy measurement (approved change #1:
 * the legacy box showed point 2 at load).
 */
import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { ElementRecord } from "../../src/types";
import { inspect, openViewer, scrollAndSettle } from "./helpers";

interface LegacyStop {
  fraction: number;
  smootherScrollTop: number;
  box: { gsap: { x: number; y: number; width: number; height: number; rotation: number; opacity: number } };
  camera: {
    position: { x: number; y: number; z: number };
    target: { x: number; y: number; z: number };
    aspect: number;
  };
  meshes: Array<{
    name: string;
    position: { x: number; y: number; z: number };
    positionAnimatedByClip: boolean;
    metalness: number;
    roughness: number;
    color: string;
    link: string;
    newTab: boolean;
  }>;
  lighting: { preset: string };
  animation: {
    currentIndex: number;
    actions: Array<{ index: number; running: boolean; timeScale: number; loop: string }>;
  };
  screenshot: string | null;
}
interface LegacyRecord {
  triggers: Array<{ start: number; end: number; scrub: unknown }>;
  stops: LegacyStop[];
}

const baseline = JSON.parse(readFileSync("baseline/legacy.baseline.json", "utf8")) as {
  records: Record<string, LegacyRecord>;
};
const converted = JSON.parse(readFileSync("fixtures/points.new.json", "utf8")) as Record<
  string,
  ElementRecord
>;
const fixtureMeta = (
  JSON.parse(readFileSync("fixtures/points.legacy.json", "utf8")) as {
    meta: Record<string, { maxDim: number }>;
  }
).meta;

const report: Record<string, unknown[]> = {};

function locateLegacy(rec: LegacyRecord, s: number): { index: number; t: number } | null {
  const segs = rec.triggers.filter((t) => t.scrub === true);
  for (let i = 0; i < segs.length; i++) {
    const g = segs[i]!;
    if (s >= g.start && s <= g.end) return { index: i, t: (s - g.start) / (g.end - g.start) };
  }
  return null;
}

/** linear 0–1 channel → 0–255, compared with the legacy linear hex. */
const linHex = (c: [number, number, number]) => c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255));
const hexRgb = (h: string) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));

async function boxScreenshotDiff(page: Page, legacyPng: string): Promise<number | null> {
  const r = await page.evaluate(() => {
    const host = document.querySelector("[data-s3d-box]")!;
    const b = host.getBoundingClientRect();
    return { x: b.left, y: b.top, w: b.width, h: b.height };
  });
  const clip = {
    x: Math.max(0, r.x),
    y: Math.max(0, r.y),
    width: Math.max(1, Math.min(1280, r.x + r.w) - Math.max(0, r.x)),
    height: Math.max(1, Math.min(720, r.y + r.h) - Math.max(0, r.y)),
  };
  const shot = await page.screenshot({ clip });
  mkdirSync("test-results/new-screens", { recursive: true });
  writeFileSync(legacyPng.replace("baseline/screens", "test-results/new-screens"), shot);
  const mine = shot.toString("base64");
  const theirs = readFileSync(legacyPng).toString("base64");
  // mean absolute RGB difference over pixels where either image is not background
  return page.evaluate(
    async ([a, b]) => {
      const load = async (src: string) => {
        const img = new Image();
        img.src = `data:image/png;base64,${src}`;
        await img.decode();
        return img;
      };
      const [ia, ib] = await Promise.all([load(a!), load(b!)]);
      const w = Math.min(ia.width, ib.width);
      const h = Math.min(ia.height, ib.height);
      const data = (img: HTMLImageElement) => {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const ctx = c.getContext("2d")!;
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, w, h).data;
      };
      const da = data(ia);
      const db = data(ib);
      let sum = 0;
      let count = 0;
      for (let i = 0; i < da.length; i += 4) {
        const bgA = da[i]! > 225 && da[i + 1]! > 225 && da[i + 2]! > 225;
        const bgB = db[i]! > 225 && db[i + 1]! > 225 && db[i + 2]! > 225;
        if (bgA && bgB) continue;
        sum +=
          (Math.abs(da[i]! - db[i]!) +
            Math.abs(da[i + 1]! - db[i + 1]!) +
            Math.abs(da[i + 2]! - db[i + 2]!)) /
          3;
        count++;
      }
      return count ? sum / count : 0;
    },
    [mine, theirs],
  );
}

for (const name of Object.keys(baseline.records)) {
  test(`baseline equivalence: ${name}`, async ({ page }) => {
    const legacy = baseline.records[name]!;
    const rec = converted[name]!;
    const kfs = rec.scene.keyframes;
    const tolPos = 1e-3 * fixtureMeta[name]!.maxDim;
    await openViewer(page, `record=${name}`);
    const maxScroll = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    const rows: unknown[] = [];
    const problems: string[] = [];
    const check = (ok: boolean, msg: string) => {
      if (!ok) problems.push(msg);
    };

    // stop 0: keyframe 0 applied immediately (change #1)
    {
      const s = await inspect(page);
      const k0 = kfs[0]!;
      check(
        Math.abs(s.box.x - k0.box.x) < 0.5 && Math.abs(s.box.y - k0.box.y) < 0.5,
        `stop 0 box ${JSON.stringify(s.box)}`,
      );
      check(Math.abs(s.box.width - k0.box.width) < 0.5, "stop 0 width");
      check(Math.abs(s.camera.position[0] - k0.camera.position.x) < tolPos, "stop 0 camera");
      check(s.lighting === k0.lighting, "stop 0 lighting");
      if (k0.animation)
        check(
          s.animation?.index === k0.animation.index && s.animation.playing === k0.animation.enabled,
          "stop 0 animation",
        );
    }

    for (const stop of legacy.stops) {
      if (stop.fraction === 0) continue;
      const loc = locateLegacy(legacy, stop.smootherScrollTop);
      if (!loc) throw new Error(`stop ${stop.fraction} outside legacy segments`);
      const a = kfs[loc.index]!.progress;
      const b = kfs[loc.index + 1]!.progress;
      const y = (a + (b - a) * loc.t) * maxScroll;
      await scrollAndSettle(page, y);
      const s = await inspect(page);
      const tag = `${name}@${stop.fraction}`;
      const lb = stop.box.gsap;

      check(Math.abs(s.box.x - lb.x) < 0.5, `${tag} box.x ${s.box.x} vs ${lb.x}`);
      check(Math.abs(s.box.y - lb.y) < 0.5, `${tag} box.y ${s.box.y} vs ${lb.y}`);
      // the legacy readout (computed style) rounds width/height to whole pixels
      check(Math.abs(s.box.width - lb.width) < 1, `${tag} box.width ${s.box.width} vs ${lb.width}`);
      check(Math.abs(s.box.height - lb.height) < 1, `${tag} box.height ${s.box.height} vs ${lb.height}`);
      check(
        Math.abs(s.box.rotate - lb.rotation) < 0.05,
        `${tag} box.rotate ${s.box.rotate} vs ${lb.rotation}`,
      );
      check(
        Math.abs(s.box.opacity - lb.opacity) < 0.005,
        `${tag} box.opacity ${s.box.opacity} vs ${lb.opacity}`,
      );

      const lc = stop.camera;
      ["x", "y", "z"].forEach((ax, i) => {
        check(
          Math.abs(s.camera.position[i]! - lc.position[ax as "x"]) < tolPos,
          `${tag} camera.${ax} ${s.camera.position[i]} vs ${lc.position[ax as "x"]}`,
        );
        check(
          Math.abs(s.camera.target[i]! - lc.target[ax as "x"]) < tolPos,
          `${tag} target.${ax} ${s.camera.target[i]} vs ${lc.target[ax as "x"]}`,
        );
      });

      for (const lm of stop.meshes) {
        const m = s.meshes.find((x) => x.name === lm.name);
        if (!m) {
          problems.push(`${tag} mesh ${lm.name} missing`);
          continue;
        }
        if (!lm.positionAnimatedByClip)
          ["x", "y", "z"].forEach((ax, i) =>
            check(
              Math.abs(m.position[i]! - lm.position[ax as "x"]) < tolPos,
              `${tag} ${lm.name}.position.${ax}`,
            ),
          );
        check(
          Math.abs(m.metalness - lm.metalness) < 0.01,
          `${tag} ${lm.name}.metalness ${m.metalness} vs ${lm.metalness}`,
        );
        check(
          Math.abs(m.roughness - lm.roughness) < 0.01,
          `${tag} ${lm.name}.roughness ${m.roughness} vs ${lm.roughness}`,
        );
        const mine = linHex(m.colorLinear);
        const theirs = hexRgb(lm.color);
        check(
          mine.every((v, i) => Math.abs(v - theirs[i]!) <= 2),
          `${tag} ${lm.name}.color ${mine.join(",")} vs ${theirs.join(",")}`,
        );
        check(
          m.link === lm.link && m.newTab === lm.newTab,
          `${tag} ${lm.name}.link "${m.link}"/${m.newTab} vs "${lm.link}"/${lm.newTab}`,
        );
      }

      check(s.lighting === stop.lighting.preset, `${tag} lighting ${s.lighting} vs ${stop.lighting.preset}`);

      const la = stop.animation;
      if (s.animation) {
        if (la.currentIndex < 0) {
          check(
            !s.animation.enabled && !s.animation.playing,
            `${tag} animation should be frozen (legacy stopped)`,
          );
        } else {
          const act = la.actions.find((x) => x.index === la.currentIndex)!;
          check(
            s.animation.index === la.currentIndex,
            `${tag} clip ${s.animation.index} vs ${la.currentIndex}`,
          );
          check(s.animation.playing, `${tag} clip not playing`);
          check(
            Math.abs(s.animation.timeScale - act.timeScale) < 1e-6,
            `${tag} speed ${s.animation.timeScale} vs ${act.timeScale}`,
          );
          check(s.animation.loop === (act.loop === "repeat"), `${tag} loop`);
        }
      }

      const diff = stop.screenshot ? await boxScreenshotDiff(page, stop.screenshot) : null;
      const dbg = await page.evaluate(() => ({ sy: scrollY, sh: document.documentElement.scrollHeight }));
      rows.push({
        stop: stop.fraction,
        segment: loc,
        scrollY: Math.round(y),
        progress: s.progress,
        ...dbg,
        screenshotMeanDiff: diff,
      });
    }

    report[name] = rows;
    mkdirSync("test-results", { recursive: true });
    writeFileSync(`test-results/baseline-report-${name}.json`, JSON.stringify(report[name], null, 2));
    expect(problems, problems.join("\n")).toEqual([]);
  });
}
