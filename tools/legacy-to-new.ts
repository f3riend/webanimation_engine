/**
 * Legacy point format → scene document v1. Test tooling only (not part of the build).
 *
 * Mesh keys cannot be derived from legacy data alone (the legacy code identified meshes by runtime id
 * and name), so the caller passes the model's registry keys in traversal order. Legacy `subs` were
 * collected in the same traversal order; the name is checked as a guard.
 *
 * Colours: the legacy renderer had no colour management, so stored hex values are linear. They are
 * converted to sRGB hex, which renders identically in the new runtime.
 *
 * CLI:
 *   node --experimental-strip-types tools/legacy-to-new.ts <legacy-fixture.json> <keys.json> > out.json
 *   keys.json: { "<record>": ["0:inner_box", ...], ... }
 */
import { linearToHex } from "../src/timeline/interpolate.ts";
import type {
  AnimationSetting,
  ElementRecord,
  Keyframe,
  LightingPresetName,
  MeshState,
  SceneDocument,
} from "../src/types.ts";

export interface LegacySub {
  name?: string;
  position?: { x: number; y: number; z: number };
  metalness?: number | null;
  roughness?: number | null;
  color?: string | null;
  link?: string;
  newTab?: boolean;
}

export interface LegacyPoint {
  pertence: number | string;
  x: number | string;
  y: number | string;
  width: number | string;
  height: number | string;
  opacity: number | string;
  rotate: number | string;
  cameraX?: number;
  cameraY?: number;
  cameraZ?: number;
  target?: { x: number; y: number; z: number };
  subs?: LegacySub[];
  lightingPreset?: string;
  animation?: Partial<AnimationSetting>;
  rightClickRotationEnabled?: boolean;
}

export interface LegacyRow {
  bls_id: string;
  site_no?: string;
  baslik?: string | null;
  selected?: boolean | string;
  points: LegacyPoint[] | string;
  path: string;
  hdriPath: string;
}

const PRESETS = ["studio", "outdoor", "dramatic", "warm", "cool"];
const n = (v: unknown, fallback = 0): number => {
  const x = typeof v === "number" ? v : parseFloat(String(v));
  return Number.isFinite(x) ? x : fallback;
};

/** Legacy hex was used as linear RGB. */
export function legacyHexToSrgb(hex: string | null | undefined): string {
  const h = (hex ?? "ffffff").replace("#", "");
  const v = parseInt(h.length === 3 ? h.replace(/./g, "$&$&") : h, 16);
  if (!Number.isFinite(v)) return "#ffffff";
  return linearToHex(((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255);
}

export function matchKey(
  keys: readonly string[],
  index: number,
  name: string | undefined,
): string | undefined {
  const tail = (k: string) => k.slice(k.lastIndexOf("/") + 1).replace(/^\d+:/, "");
  const byIndex = keys[index];
  if (byIndex && (!name || name === "Unnamed" || tail(byIndex) === name)) return byIndex;
  return keys.find((k) => tail(k) === name);
}

export function convertPoints(
  points: LegacyPoint[],
  opts: { pageHeight: number; meshKeys: readonly string[] },
): SceneDocument {
  const keyframes: Keyframe[] = points.map((p) => {
    const meshes: Record<string, MeshState> = {};
    (p.subs ?? []).forEach((s, i) => {
      const key = matchKey(opts.meshKeys, i, s.name);
      if (!key || !s.position) return;
      meshes[key] = {
        position: { ...s.position },
        metalness: n(s.metalness, 0),
        roughness: n(s.roughness, 1),
        color: legacyHexToSrgb(s.color),
        link: s.link ?? "",
        newTab: s.newTab === true,
      };
    });
    const a = p.animation;
    return {
      progress: Math.min(1, Math.max(0, n(p.pertence) / opts.pageHeight)),
      box: {
        x: n(p.x),
        y: n(p.y),
        width: n(p.width, 100),
        height: n(p.height, 100),
        opacity: n(p.opacity, 1),
        rotate: n(p.rotate),
      },
      camera: {
        position: { x: p.cameraX ?? 0, y: p.cameraY ?? 0, z: p.cameraZ ?? 5 },
        target: { ...(p.target ?? { x: 0, y: 0, z: 0 }) },
      },
      meshes,
      lighting: (PRESETS.includes(p.lightingPreset ?? "")
        ? p.lightingPreset
        : "studio") as LightingPresetName,
      animation: a
        ? {
            enabled: a.enabled === true,
            index: n(a.index),
            speed: n(a.speed, 1),
            loop: a.loop !== false,
            time: n(a.time),
          }
        : null,
    };
  });
  keyframes.sort((x, y) => x.progress - y.progress);
  return {
    version: 1,
    options: { rotateEnabled: points[0]?.rightClickRotationEnabled !== false },
    keyframes,
  };
}

export function convertRow(
  row: LegacyRow,
  opts: { pageHeight: number; meshKeys: readonly string[]; rewritePath?: (p: string) => string },
): ElementRecord {
  const points = typeof row.points === "string" ? (JSON.parse(row.points) as LegacyPoint[]) : row.points;
  const scene = convertPoints(points, opts);
  const rewrite = opts.rewritePath ?? ((p: string) => p);
  return {
    id: row.bls_id,
    siteNo: row.site_no ?? "1",
    title: row.baslik ?? null,
    selected: scene.keyframes.length > 0,
    model: rewrite(row.path),
    hdri: rewrite(row.hdriPath),
    scene,
  };
}

// ------------------------------------------------------------------ CLI
const isMain =
  typeof process !== "undefined" && process.argv[1]?.replace(/\\/g, "/").endsWith("tools/legacy-to-new.ts");
if (isMain) {
  const { readFileSync } = await import("node:fs");
  const [fixturePath, keysPath] = process.argv.slice(2);
  if (!fixturePath || !keysPath) {
    console.error("usage: legacy-to-new.ts <legacy-fixture.json> <keys.json>");
    process.exit(1);
  }
  const fixture = JSON.parse(readFileSync(fixturePath, "utf8")) as {
    meta: Record<string, { pageHeight: number }>;
    records: Record<string, LegacyRow>;
  };
  const keys = JSON.parse(readFileSync(keysPath, "utf8")) as Record<string, string[]>;
  const out: Record<string, ElementRecord> = {};
  for (const [name, row] of Object.entries(fixture.records)) {
    out[name] = convertRow(row, {
      pageHeight: fixture.meta[name]?.pageHeight ?? 1,
      meshKeys: keys[name] ?? [],
    });
  }
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
}
