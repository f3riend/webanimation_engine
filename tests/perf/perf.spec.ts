/**
 * Script time per frame while scrolling, and idle CPU, legacy vs new (production build).
 * Both pages: 1280×720, 5000 px of content, the same model and HDRI, three keyframes that change the
 * camera, the box and every mesh (position, colour, metalness). Metrics: CDP Performance.getMetrics
 * (ScriptDuration / TaskDuration of the renderer process), frames counted with requestAnimationFrame.
 */
import { test, type CDPSession, type Page } from "@playwright/test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const models: Array<{ name: string; url: string }> = [
  { name: "Fox (1 mesh, skinned, 3 clips)", url: "/test-assets/models/fox/Fox.glb" },
  // no clips: once scrolling stops nothing changes, so the new runtime must not render at all
  { name: "two-boxes OBJ (2 meshes, no clips)", url: "/test-assets/models/two-boxes-obj/two-boxes.obj" },
];
const local = process.env.LEGACY_ASSETS_DIR;
if (local && existsSync(join(local, "ultimate_monsters_pack.glb")))
  models.push({
    name: "ultimate_monsters_pack (266 meshes, skinned)",
    url: "/local-assets/ultimate_monsters_pack.glb",
  });

interface Sample {
  frames: number;
  scriptMsPerFrame: number;
  taskMsPerFrame: number;
  idleScriptMsPerSecond: number;
  idleTaskMsPerSecond: number;
  heapMB: number;
}

async function metrics(cdp: CDPSession): Promise<Record<string, number>> {
  const { metrics: list } = await cdp.send("Performance.getMetrics");
  return Object.fromEntries(list.map((m) => [m.name, m.value]));
}

async function measure(page: Page): Promise<Sample> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  await page.waitForTimeout(2000);
  // frame counter for the whole scroll window
  await page.evaluate(() => {
    const w = window as unknown as { __frames: number; __count: boolean };
    w.__frames = 0;
    w.__count = true;
    const tick = () => {
      if (!w.__count) return;
      w.__frames++;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const m0 = await metrics(cdp);
  // scroll top → bottom in 240 animation frames, then 1.5 s for the smoothing tail
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const max = document.documentElement.scrollHeight - innerHeight;
        let i = 0;
        const step = () => {
          i++;
          window.scrollTo(0, (max * i) / 240);
          if (i < 240) requestAnimationFrame(step);
          else resolve();
        };
        requestAnimationFrame(step);
      }),
  );
  await page.waitForTimeout(1500);
  const m1 = await metrics(cdp);
  const frames = await page.evaluate(() => {
    const w = window as unknown as { __frames: number; __count: boolean };
    w.__count = false;
    return w.__frames;
  });
  // idle: nothing changes for 3 s
  await page.waitForTimeout(1000);
  const i0 = await metrics(cdp);
  await page.waitForTimeout(3000);
  const i1 = await metrics(cdp);
  return {
    frames,
    scriptMsPerFrame: ((m1.ScriptDuration! - m0.ScriptDuration!) * 1000) / frames,
    taskMsPerFrame: ((m1.TaskDuration! - m0.TaskDuration!) * 1000) / frames,
    idleScriptMsPerSecond: ((i1.ScriptDuration! - i0.ScriptDuration!) * 1000) / 3,
    idleTaskMsPerSecond: ((i1.TaskDuration! - i0.TaskDuration!) * 1000) / 3,
    heapMB: i1.JSHeapUsedSize! / 1e6,
  };
}

async function legacy(page: Page, url: string): Promise<Sample> {
  const ready = () =>
    page.waitForFunction(
      () => {
        const i = (window as any).__s3d?.instances[0];
        return !!i?.model && i.element.querySelectorAll(".loading-container").length === 0;
      },
      undefined,
      { timeout: 300_000, polling: 500 },
    );
  await page.goto(`/legacy/harness/index.html?model=${encodeURIComponent(url)}`);
  await page.evaluate(() => sessionStorage.removeItem("s3d-perf-points"));
  await page.reload();
  await ready();
  await page.waitForTimeout(2500);
  // three legacy points over the whole page, every sub changes
  await page.evaluate(() => {
    const s3d = (window as any).__s3d;
    const inst = s3d.instances[0];
    const THREE = s3d.THREE;
    const H = s3d.getPageHeight();
    const subs = inst
      .getChildPositions()
      .map((s: any) => ({ ...s, position: { x: s.position.x, y: s.position.y, z: s.position.z } }));
    const cam = inst.camera.position.clone();
    const tgt = inst.orbit.target.clone();
    const c = new THREE.PerspectiveCamera(45, 1, 0.1, 5000);
    const pt = (k: number) => {
      const p = cam
        .clone()
        .sub(tgt)
        .applyAxisAngle(new THREE.Vector3(0, 1, 0), k * 1.2)
        .add(tgt);
      c.position.copy(p);
      c.lookAt(tgt);
      c.updateMatrix();
      return {
        pertence: Math.round((k / 2) * H),
        x: 100 + k * 200,
        y: 100 + (k / 2) * H,
        width: 480 + k * 40,
        height: 360,
        opacity: 1,
        rotate: k * 5,
        cameraX: p.x,
        cameraY: p.y,
        cameraZ: p.z,
        cameraRotation: { x: c.rotation.x, y: c.rotation.y, z: c.rotation.z },
        cameraQuaternion: { x: c.quaternion.x, y: c.quaternion.y, z: c.quaternion.z, w: c.quaternion.w },
        cameraMatrix: c.matrix.elements.slice(),
        orbitMatrix: c.matrix.elements.slice(),
        cameraAspectRatio: 1.33,
        target: { x: tgt.x, y: tgt.y, z: tgt.z },
        subs: subs.map((s: any) => ({
          ...s,
          position: { x: s.position.x + k * 0.1, y: s.position.y, z: s.position.z },
          color: k === 1 ? "ff3300" : s.color,
          metalness: k / 2,
        })),
        lightingPreset: ["studio", "dramatic", "warm"][k],
        rightClickRotationEnabled: true,
        animation: { enabled: true, index: 0, speed: 1, loop: true, time: 0 },
      };
    };
    sessionStorage.setItem("s3d-perf-points", JSON.stringify([pt(0), pt(1), pt(2)]));
  });
  await page.reload();
  await ready();
  return measure(page);
}

async function rewrite(page: Page, url: string): Promise<Sample> {
  const ready = () =>
    page
      .waitForFunction(() => (window as any).__perf, undefined, { timeout: 300_000 })
      .then(() => page.evaluate(() => (window as any).__perf));
  await page.goto(`/tests/perf/new.html?model=${encodeURIComponent(url)}`);
  await page.evaluate(() => sessionStorage.removeItem("s3d-new-perf-scene"));
  await page.reload();
  await ready();
  await page.evaluate(() => {
    const s = (window as any).__handle.inspect();
    const max = 5000 - 720;
    const kf = (k: number) => {
      const [px, py, pz] = s.camera.position;
      const [tx, ty, tz] = s.camera.target;
      const a = k * 1.2;
      const dx = px - tx;
      const dz = pz - tz;
      const pos = {
        x: tx + dx * Math.cos(a) + dz * Math.sin(a),
        y: py,
        z: tz - dx * Math.sin(a) + dz * Math.cos(a),
      };
      return {
        progress: k / 2,
        box: {
          x: 100 + k * 200,
          y: 100 + (k / 2) * max,
          width: 480 + k * 40,
          height: 360,
          opacity: 1,
          rotate: k * 5,
        },
        camera: { position: pos, target: { x: tx, y: ty, z: tz } },
        meshes: Object.fromEntries(
          s.meshes.map((m: any) => [
            m.key,
            {
              position: { x: m.position[0] + k * 0.1, y: m.position[1], z: m.position[2] },
              metalness: k / 2,
              roughness: m.roughness,
              color: k === 1 ? "#ff3300" : m.color,
              link: "",
              newTab: false,
            },
          ]),
        ),
        lighting: ["studio", "dramatic", "warm"][k],
        animation: { enabled: true, index: 0, speed: 1, loop: true, time: 0 },
      };
    };
    sessionStorage.setItem(
      "s3d-new-perf-scene",
      JSON.stringify({ version: 1, options: { rotateEnabled: true }, keyframes: [kf(0), kf(1), kf(2)] }),
    );
  });
  await page.reload();
  await ready();
  return measure(page);
}

test("scroll performance: legacy vs new", async ({ browser }) => {
  const results: Array<{ model: string; legacy: Sample; rewrite: Sample }> = [];
  for (const m of models) {
    const p1 = await browser.newPage();
    const l = await legacy(p1, m.url);
    await p1.close();
    const p2 = await browser.newPage();
    const n = await rewrite(p2, m.url);
    await p2.close();
    results.push({ model: m.name, legacy: l, rewrite: n });
  }
  mkdirSync("perf", { recursive: true });
  writeFileSync(
    "perf/results.json",
    `${JSON.stringify({ date: new Date().toISOString(), results }, null, 2)}\n`,
  );
});
