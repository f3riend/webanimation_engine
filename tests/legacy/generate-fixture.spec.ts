/**
 * Generates fixtures/points.legacy.json.
 *
 * Each record is loaded empty into the untouched legacy module. Points are then
 * composed in the page in the exact legacy point shape (see getSelectedInformation,
 * legacy/main3.js:5915) from the live scene: real mesh names/ids/materials, real
 * camera framing, real rotation/quaternion/matrix values for each camera pose.
 * The legacy editor UI is deliberately NOT driven, because its capture path stores
 * `target` as a live reference (every point would share the last target) and uses
 * the lagging scrollPertence, which would make the fixture non-deterministic.
 */
import { test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { RECORDS, openLegacy } from "./helpers";

interface PlanPoint {
  at: number; // fraction of pageHeight
  box: { x: number; y: number; width: number; height: number; opacity: number; rotate: number };
  orbit: { yawDeg: number; pitch: number; distance: number; targetShift: number };
  preset: "studio" | "outdoor" | "dramatic" | "warm" | "cool";
  subs: Array<{
    index: number | "last";
    move?: number;
    color?: string;
    metalness?: number;
    roughness?: number;
    link?: string;
    newTab?: boolean;
  }>;
  animation?: { enabled: boolean; index: number; speed: number; loop: boolean };
}

// y values are page coordinates; "+pageHeight*at" keeps the box on screen at its keyframe.
const PLAN: PlanPoint[] = [
  {
    at: 0,
    box: { x: 80, y: 80, width: 480, height: 360, opacity: 1, rotate: 0 },
    orbit: { yawDeg: 0, pitch: 0, distance: 1, targetShift: 0 },
    preset: "studio",
    subs: [],
    animation: { enabled: true, index: 0, speed: 1, loop: true },
  },
  {
    at: 0.3,
    box: { x: 640, y: 120, width: 560, height: 420, opacity: 0.85, rotate: 10 },
    orbit: { yawDeg: 60, pitch: 0.35, distance: 1.1, targetShift: 0.1 },
    preset: "dramatic",
    subs: [
      { index: 0, move: 0.3, color: "ff3300", metalness: 0.9, roughness: 0.15, link: "https://example.com/one", newTab: true },
    ],
    animation: { enabled: true, index: 1, speed: 1.5, loop: true },
  },
  {
    at: 0.65,
    box: { x: 200, y: 60, width: 400, height: 400, opacity: 0.5, rotate: -12 },
    orbit: { yawDeg: 140, pitch: 0.1, distance: 0.6, targetShift: -0.1 },
    preset: "warm",
    subs: [
      { index: 0, move: -0.2, metalness: 0.2 },
      { index: "last", color: "00aa55", link: "https://example.com/two", newTab: false },
    ],
    animation: { enabled: false, index: 0, speed: 1, loop: true },
  },
  {
    at: 1,
    box: { x: 400, y: 100, width: 640, height: 360, opacity: 1, rotate: 0 },
    orbit: { yawDeg: -90, pitch: -0.2, distance: 1.3, targetShift: 0 },
    preset: "cool",
    subs: [{ index: 0, color: "3366ff", roughness: 0.8 }],
    animation: { enabled: true, index: 2, speed: 0.5, loop: false },
  },
];

test("generate fixtures/points.legacy.json from the legacy module", async ({ page, browserName }) => {
  const records: Record<string, unknown> = {};
  let meta: Record<string, unknown> = {};

  for (const name of RECORDS) {
    await openLegacy(page, name, true);
    const result = await page.evaluate((plan: PlanPoint[]) => {
      type V3 = { x: number; y: number; z: number };
      const s3d = (window as unknown as { __s3d: { instances: any[]; THREE: any; getPageHeight(): number } }).__s3d; // eslint-disable-line @typescript-eslint/no-explicit-any
      const THREE = s3d.THREE;
      const inst = s3d.instances[0];
      const pageHeight = s3d.getPageHeight();
      const r4 = (v: number) => parseFloat(v.toFixed(4));
      const r2 = (v: number) => parseFloat(v.toFixed(2));

      const meshes: any[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
      inst.model.traverse((c: any) => c.isMesh && meshes.push(c)); // eslint-disable-line @typescript-eslint/no-explicit-any
      const baseSubs = inst.getChildPositions().map((sub: any) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
        ...sub,
        position: { x: sub.position.x, y: sub.position.y, z: sub.position.z } as V3,
      }));

      const box = new THREE.Box3().setFromObject(inst.model);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z);
      const basePos = inst.camera.position.clone();
      const baseTarget = inst.orbit.target.clone();
      const baseOffset = basePos.clone().sub(baseTarget);
      const hasAnim = inst.hasAnimations === true;
      const clipCount = hasAnim ? inst.animationNames.length : 0;

      const cam = new THREE.PerspectiveCamera(45, 1, 0.1, 5000);
      const points = plan.map((p, pi) => {
        const target = baseTarget.clone().add(new THREE.Vector3(p.orbit.targetShift * maxDim, 0, 0));
        const offset = baseOffset.clone().multiplyScalar(p.orbit.distance);
        offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), (p.orbit.yawDeg * Math.PI) / 180);
        offset.y += p.orbit.pitch * maxDim;
        const pos = target.clone().add(offset);
        cam.aspect = p.box.width / p.box.height;
        cam.position.copy(pos);
        cam.lookAt(target);
        cam.updateMatrix();
        cam.updateMatrixWorld(true);

        const subs = baseSubs.map((sub: any) => ({ ...sub, position: { ...sub.position } })); // eslint-disable-line @typescript-eslint/no-explicit-any
        for (const change of p.subs) {
          const idx = change.index === "last" ? subs.length - 1 : change.index;
          const sub = subs[idx];
          if (!sub) continue;
          if (change.move !== undefined) sub.position.x = r4(sub.position.x + change.move * maxDim);
          if (change.color !== undefined) sub.color = change.color;
          if (change.metalness !== undefined) sub.metalness = change.metalness;
          if (change.roughness !== undefined) sub.roughness = change.roughness;
          if (change.link !== undefined) sub.link = change.link;
          if (change.newTab !== undefined) sub.newTab = change.newTab;
        }

        const point: Record<string, unknown> = {
          pertence: Math.round(p.at * pageHeight),
          x: p.box.x,
          y: Math.round(p.box.y + p.at * pageHeight),
          cameraX: r2(pos.x),
          cameraY: r2(pos.y),
          cameraZ: r2(pos.z),
          cameraRotation: { x: r4(cam.rotation.x), y: r4(cam.rotation.y), z: r4(cam.rotation.z) },
          cameraQuaternion: {
            x: r4(cam.quaternion.x),
            y: r4(cam.quaternion.y),
            z: r4(cam.quaternion.z),
            w: r4(cam.quaternion.w),
          },
          cameraMatrix: cam.matrix.elements.map(r4),
          orbitMatrix: cam.matrix.elements.map(r4),
          cameraAspectRatio: r4(cam.aspect),
          target: { x: target.x, y: target.y, z: target.z },
          subs,
          width: p.box.width,
          height: p.box.height,
          opacity: p.box.opacity,
          rotate: p.box.rotate,
          lightingPreset: p.preset,
        };
        if (pi === 0) point.rightClickRotationEnabled = true;
        if (hasAnim && p.animation) {
          point.animation = {
            ...p.animation,
            index: Math.min(p.animation.index, clipCount - 1),
            time: 0,
          };
        }
        return point;
      });

      return {
        record: {
          bls_id: inst.id,
          site_no: "1",
          baslik: null,
          selected: true,
          points,
          path: inst.orginalPath,
          hdriPath: inst.orginalHDRI,
        },
        info: {
          pageHeight,
          scrollHeight: document.documentElement.scrollHeight,
          meshCount: meshes.length,
          meshNames: meshes.map((m) => m.name),
          clips: hasAnim ? inst.animationNames : [],
          center: center.toArray(),
          maxDim,
        },
      };
    }, PLAN);

    records[name] = result.record;
    meta = {
      ...meta,
      [name]: result.info,
    };
  }

  const out = {
    $comment:
      "Generated by tests/legacy/generate-fixture.spec.ts (npm run legacy:fixture). Legacy point shape; pertence/x/y are pixels and only valid for the harness page (viewport 1280x720, #smooth-content height 5000px).",
    generator: { browser: browserName, viewport: { width: 1280, height: 720 }, three: "0.135.0", gsap: "3.13.0" },
    meta,
    records,
  };
  mkdirSync("fixtures", { recursive: true });
  writeFileSync("fixtures/points.legacy.json", `${JSON.stringify(out, null, 2)}\n`);
});
