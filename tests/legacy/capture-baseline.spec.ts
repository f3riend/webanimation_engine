/**
 * Records the legacy behaviour into baseline/legacy.baseline.json (+ screenshots).
 *
 * For every fixture record and scroll position (0, 10, 25, 50, 75, 100 % of the
 * max scroll) it waits until ScrollSmoother, the scrub tweens and scrollPertence
 * have settled, then reads the box, camera, orbit target, every mesh, the active
 * light preset and the animation state straight from the legacy instance.
 *
 * It also records three known defects as evidence:
 *   - camera moves when the box is dragged in layout mode
 *   - renderer collapses to 100x100 on window resize
 *   - points[].target is captured as a live reference
 */
import { test, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { RECORDS, openLegacy, type RecordName } from "./helpers";

const STOPS = [0, 0.1, 0.25, 0.5, 0.75, 1] as const;

async function settleAt(page: Page, y: number): Promise<void> {
  await page.evaluate((target) => {
    // reset the settle tracker so a stale value from the previous stop cannot pass the check
    delete (window as unknown as { __settle?: unknown }).__settle;
    window.scrollTo(0, target);
  }, y);
  await page.waitForTimeout(400);
  // ScrollSmoother (0.8 s) + scrub:1 on scrollPertence: wait for both to stop moving.
  // Note: the smoother clamps at content height - viewport (4280), which is less than the
  // native max scroll (4296, body margins included), so do not require reaching `target`.
  await page.waitForFunction(
    () => {
      const w = window as unknown as {
        __s3d: { smoother: { scrollTop(): number }; getScrollPertence(): number | string };
        __settle?: { v: string; since: number };
      };
      const smooth = w.__s3d.smoother.scrollTop();
      const key = `${smooth.toFixed(1)}|${Number(w.__s3d.getScrollPertence()).toFixed(1)}`;
      const now = performance.now();
      if (!w.__settle || w.__settle.v !== key) {
        w.__settle = { v: key, since: now };
        return false;
      }
      return now - w.__settle.since > 600;
    },
    undefined,
    { timeout: 15_000, polling: 100 },
  );
  await page.waitForTimeout(300);
}

function snapshot(page: Page) {
  return page.evaluate(() => {
    /* eslint-disable @typescript-eslint/no-explicit-any */
    const s3d = (window as any).__s3d;
    const inst = s3d.instances[0];
    const THREE = s3d.THREE;
    const el: HTMLElement = inst.element;
    const rect = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const gp = (p: string) => Number(s3d.gsap.getProperty(el, p));
    const v = (o: { x: number; y: number; z: number }) => ({ x: o.x, y: o.y, z: o.z });

    const animatedTargets = new Set<string>();
    for (const clip of inst.animations ?? []) for (const t of clip.tracks) animatedTargets.add(t.name);

    const meshes: any[] = [];
    inst.model.traverse((c: any) => {
      if (!c.isMesh) return;
      const m = Array.isArray(c.material) ? c.material[0] : c.material;
      meshes.push({
        name: c.name,
        id: c.id,
        position: v(c.position),
        positionAnimatedByClip:
          animatedTargets.has(`${c.name}.position`) || animatedTargets.has(`${c.uuid}.position`),
        metalness: m?.metalness ?? null,
        roughness: m?.roughness ?? null,
        color: m?.color ? m.color.getHexString() : null,
        link: c.userData.link ?? "",
        newTab: c.userData.newTab === true,
      });
    });

    const actions = (inst.animationActions ?? []).map((a: any, i: number) => ({
      index: i,
      clip: inst.animationNames[i],
      running: a.isRunning(),
      enabled: a.enabled,
      paused: a.paused,
      timeScale: a.getEffectiveTimeScale(),
      weight: a.getEffectiveWeight(),
      loop: a.loop === THREE.LoopRepeat ? "repeat" : a.loop === THREE.LoopOnce ? "once" : String(a.loop),
    }));

    return {
      scrollY: window.scrollY,
      smootherScrollTop: s3d.smoother.scrollTop(),
      scrollPertence: Number(s3d.getScrollPertence()),
      box: {
        pageRect: {
          left: rect.left + window.scrollX,
          top: rect.top + s3d.smoother.scrollTop(),
          width: rect.width,
          height: rect.height,
        },
        viewportRect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
        gsap: { x: gp("x"), y: gp("y"), width: gp("width"), height: gp("height"), rotation: gp("rotation"), opacity: gp("opacity") },
        computed: { opacity: cs.opacity, transform: cs.transform, width: cs.width, height: cs.height },
        canvas: canvas && {
          width: canvas.width,
          height: canvas.height,
          cssWidth: canvas.style.width,
          cssHeight: canvas.style.height,
        },
      },
      camera: {
        position: v(inst.camera.position),
        target: v(inst.orbit.target),
        quaternion: { x: inst.camera.quaternion.x, y: inst.camera.quaternion.y, z: inst.camera.quaternion.z, w: inst.camera.quaternion.w },
        aspect: inst.camera.aspect,
        // how far the actual view direction is from lookAt(target), in radians
        lookAtError: (() => {
          const dir = new THREE.Vector3();
          inst.camera.getWorldDirection(dir);
          const want = inst.orbit.target.clone().sub(inst.camera.position).normalize();
          return dir.angleTo(want);
        })(),
      },
      meshes,
      lighting: {
        preset: inst.currentLightingPreset,
        main: inst.lights.main && { color: inst.lights.main.color.getHexString(), intensity: inst.lights.main.intensity },
      },
      animation: {
        hasAnimations: inst.hasAnimations === true,
        currentIndex: inst.currentAnimationIndex,
        mixerTime: inst.mixer ? inst.mixer.time : null,
        actions,
      },
      orbit: { enabled: inst.orbit.enabled, enablePan: inst.orbit.enablePan, enableDamping: inst.orbit.enableDamping },
    };
    /* eslint-enable @typescript-eslint/no-explicit-any */
  });
}

function triggers(page: Page) {
  return page.evaluate(() => {
    const s3d = (window as unknown as { __s3d: { ScrollTrigger: { getAll(): Array<{ start: number; end: number; trigger?: Element; vars: { scrub?: unknown } }> } } }).__s3d;
    return s3d.ScrollTrigger.getAll().map((st) => ({
      start: st.start,
      end: st.end,
      trigger: st.trigger ? `${st.trigger.tagName.toLowerCase()}${st.trigger.id ? "#" + st.trigger.id : ""}.${(st.trigger as HTMLElement).className}` : null,
      scrub: st.vars.scrub ?? null,
    }));
  });
}

test("capture legacy baseline", async ({ page }) => {
  test.setTimeout(600_000);
  mkdirSync("baseline/screens", { recursive: true });
  const out: Record<string, unknown> = {};

  for (const name of RECORDS as readonly RecordName[]) {
    await openLegacy(page, name);
    const env = await page.evaluate(() => {
      const s3d = (window as unknown as { __s3d: { getPageHeight(): number } }).__s3d;
      const el = (window as unknown as { __s3d: { instances: Array<{ element: HTMLElement }> } }).__s3d.instances[0]!.element;
      const cs = getComputedStyle(el);
      const canvas = el.querySelector("canvas") as HTMLCanvasElement;
      const ccs = getComputedStyle(canvas);
      return {
        pageHeight: s3d.getPageHeight(),
        scrollHeight: document.documentElement.scrollHeight,
        maxScroll: document.documentElement.scrollHeight - window.innerHeight,
        layout: {
          box: {
            position: cs.position,
            left: cs.left,
            top: cs.top,
            display: cs.display,
            zIndex: cs.zIndex,
            pointerEvents: cs.pointerEvents,
            overflow: cs.overflow,
            boxSizing: cs.boxSizing,
            transformOrigin: cs.transformOrigin,
            parent: el.parentElement?.id,
            inlineStyle: el.getAttribute("style"),
            className: el.className,
          },
          canvas: { display: ccs.display, position: ccs.position, width: ccs.width, height: ccs.height, inlineStyle: canvas.getAttribute("style") },
        },
      };
    });
    const trig = await triggers(page);

    const stops: unknown[] = [];
    for (const f of STOPS) {
      const y = Math.round(f * env.maxScroll);
      await settleAt(page, y);
      const snap = await snapshot(page);
      // the 2 s ensureAnimationIsPlaying interval may change the animation afterwards
      await page.waitForTimeout(2200);
      const later = await snapshot(page);
      const r = snap.box.viewportRect;
      const clip = {
        x: Math.max(0, r.left),
        y: Math.max(0, r.top),
        width: Math.max(1, Math.min(1280, r.left + r.width) - Math.max(0, r.left)),
        height: Math.max(1, Math.min(720, r.top + r.height) - Math.max(0, r.top)),
      };
      const shot = `baseline/screens/${name}-${String(Math.round(f * 100)).padStart(3, "0")}.png`;
      const visible = r.top < 720 && r.top + r.height > 0;
      if (visible) await page.screenshot({ path: shot, clip });
      stops.push({
        fraction: f,
        scrollTo: y,
        ...snap,
        animationAfter2200ms: later.animation,
        screenshot: visible ? shot : null,
      });
    }
    out[name] = { ...env, triggers: trig, stops };
  }

  // ---- defect evidence (box record) ----
  const defects: Record<string, unknown> = {};

  // 1) camera moves while dragging the box in layout mode
  // At scroll 0 the legacy box is off screen (see stop 0), so test where it is visible.
  await openLegacy(page, "box");
  await settleAt(page, 1074);
  const camState = () =>
    page.evaluate(() => {
      const i = (window as unknown as { __s3d: { instances: Array<{ camera: { position: { toArray(): number[] } }; orbit: { target: { toArray(): number[] }; enabled: boolean }; lock: boolean }> } }).__s3d.instances[0]!;
      return { position: i.camera.position.toArray(), target: i.orbit.target.toArray(), orbitEnabled: i.orbit.enabled, lock: i.lock };
    });
  const before = await camState();
  const box = await page.evaluate(() => {
    const el = (window as unknown as { __s3d: { instances: Array<{ element: HTMLElement }> } }).__s3d.instances[0]!.element;
    // press on the canvas: that is what a user grabs, and where OrbitControls listens
    const r = (el.querySelector("canvas") as HTMLCanvasElement).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.move(box.x, box.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + i * 15, box.y + i * 5);
  await page.mouse.up();
  await page.waitForTimeout(1500);
  const after = await camState();
  defects.cameraMovesWhileDraggingBox = { before, after };

  // 2) renderer size after a window resize
  const canvasSize = () =>
    page.evaluate(() => {
      const el = (window as unknown as { __s3d: { instances: Array<{ element: HTMLElement }> } }).__s3d.instances[0]!.element;
      const c = el.querySelector("canvas") as HTMLCanvasElement;
      return { canvas: [c.width, c.height], box: [el.clientWidth, el.clientHeight] };
    });
  const sizeBefore = await canvasSize();
  await page.setViewportSize({ width: 1100, height: 700 });
  // onWindowResize runs synchronously; ScrollTrigger's debounced refresh (~200 ms) may
  // later restore the size through onUpdate when the box sits inside a segment
  await page.waitForTimeout(50);
  const afterResizeEvent = await canvasSize();
  await page.waitForTimeout(800);
  defects.rendererSizeAfterResize = {
    before: sizeBefore,
    after50ms: afterResizeEvent,
    after850ms: await canvasSize(),
  };
  await page.setViewportSize({ width: 1280, height: 720 });

  // 3) target stored as a live reference
  defects.targetIsLiveReference = await page.evaluate(() => {
    const i = (window as unknown as { __s3d: { instances: Array<{ getSelectedInformation(get: boolean): { target: unknown }; orbit: { target: unknown } }> } }).__s3d.instances[0]!;
    return i.getSelectedInformation(true).target === i.orbit.target;
  });

  writeFileSync(
    "baseline/legacy.baseline.json",
    `${JSON.stringify(
      {
        $comment:
          "Generated by tests/legacy/capture-baseline.spec.ts (npm run legacy:baseline) from legacy/main3.js via the harness. Viewport 1280x720, DPR 1, SwiftShader WebGL.",
        stops: STOPS,
        records: out,
        defects,
      },
      null,
      2,
    )}\n`,
  );
});
