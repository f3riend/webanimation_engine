/**
 * Light rig: a fixed base rig plus a four-light preset rig whose parameters change per preset.
 * Lights are created once; switching presets only mutates them (no allocation, no shader recompiles,
 * because the light count never changes).
 *
 * Preset values come from the legacy code (main3.js:267). The legacy renderer had no colour
 * management, so hex colours were effectively linear; they are applied as linear here (see
 * docs/decisions.md). `INTENSITY_SCALE` is the calibration hook (docs/CHANGES.md).
 */
import {
  AmbientLight,
  Color,
  DirectionalLight,
  DirectionalLightHelper,
  HemisphereLight,
  LinearSRGBColorSpace,
  PointLight,
  PointLightHelper,
  type Object3D,
  type Scene,
} from "three";
import type { LightingPresetName } from "../types";

interface LightSpec {
  color: number;
  intensity: number;
}
interface PlacedLightSpec extends LightSpec {
  position: readonly [number, number, number];
}
export interface LightingPreset {
  ambient: LightSpec;
  main: PlacedLightSpec;
  fill: PlacedLightSpec;
  rim: PlacedLightSpec;
}

export const LIGHTING_PRESET_DATA: Readonly<Record<LightingPresetName, LightingPreset>> = {
  studio: {
    ambient: { color: 0xffffff, intensity: 0.5 },
    main: { color: 0xffffff, intensity: 1.0, position: [10, 10, 10] },
    fill: { color: 0x9090ff, intensity: 0.6, position: [-10, 5, -10] },
    rim: { color: 0xffffdc, intensity: 0.8, position: [0, 10, -15] },
  },
  outdoor: {
    ambient: { color: 0xb9d5ff, intensity: 0.8 },
    main: { color: 0xffffeb, intensity: 1.5, position: [50, 50, 10] },
    fill: { color: 0xffffdc, intensity: 0.5, position: [-10, 5, -10] },
    rim: { color: 0xffffaa, intensity: 0.3, position: [0, -10, -15] },
  },
  dramatic: {
    ambient: { color: 0x333344, intensity: 0.3 },
    main: { color: 0xffffff, intensity: 1.8, position: [5, 8, 10] },
    fill: { color: 0x4466ff, intensity: 0.6, position: [-10, 3, -8] },
    rim: { color: 0xff5555, intensity: 0.7, position: [0, 5, -15] },
  },
  warm: {
    ambient: { color: 0xffeecc, intensity: 0.7 },
    main: { color: 0xffaa55, intensity: 1.2, position: [10, 10, 10] },
    fill: { color: 0xff9977, intensity: 0.5, position: [-10, 5, -10] },
    rim: { color: 0xffff99, intensity: 0.6, position: [0, 10, -15] },
  },
  cool: {
    ambient: { color: 0xccddff, intensity: 0.7 },
    main: { color: 0x77aaff, intensity: 1.2, position: [10, 10, 10] },
    fill: { color: 0x8899ff, intensity: 0.5, position: [-10, 5, -10] },
    rim: { color: 0xaaccff, intensity: 0.5, position: [0, 10, -15] },
  },
};

/** Global calibration against the legacy screenshots (1 = legacy values unchanged). */
export const INTENSITY_SCALE = 1;

const setLinearHex = (c: Color, hex: number): Color => c.setHex(hex, LinearSRGBColorSpace);

export class Lighting {
  readonly root: Object3D[] = [];
  private readonly ambient = new AmbientLight();
  private readonly main = new DirectionalLight();
  private readonly fill = new PointLight(0xffffff, 1, 50, 2);
  private readonly rim = new DirectionalLight();
  private helpers: Object3D[] = [];
  private current: LightingPresetName | null = null;

  constructor(private readonly scene: Scene) {
    // base rig, always on (legacy main3.js:396 and the hemisphere light of setupLighting)
    const baseAmbient = new AmbientLight(0xffffff, 0.8 * INTENSITY_SCALE);
    setLinearHex(baseAmbient.color, 0xededed);
    const baseDirectional = new DirectionalLight(0xffffff, 1 * INTENSITY_SCALE);
    baseDirectional.position.set(10, 11, 7);
    const hemi = new HemisphereLight(0xffffff, 0xffffff, 0.4 * INTENSITY_SCALE);
    setLinearHex(hemi.color, 0xffffff);
    setLinearHex(hemi.groundColor, 0x444444);

    const m = this.main;
    m.castShadow = true;
    m.shadow.mapSize.set(1024, 1024);
    m.shadow.camera.near = 0.5;
    m.shadow.camera.far = 5000;
    m.shadow.normalBias = 0.02;
    const s = 15;
    Object.assign(m.shadow.camera, { left: -s, right: s, top: s, bottom: -s });

    this.root.push(baseAmbient, baseDirectional, hemi, this.ambient, m, this.fill, this.rim);
    for (const l of this.root) scene.add(l);
  }

  get preset(): LightingPresetName | null {
    return this.current;
  }

  apply(name: LightingPresetName): void {
    if (this.current === name) return;
    this.current = name;
    const p = LIGHTING_PRESET_DATA[name];
    setLinearHex(this.ambient.color, p.ambient.color);
    this.ambient.intensity = p.ambient.intensity * INTENSITY_SCALE;
    for (const [light, spec] of [
      [this.main, p.main],
      [this.fill, p.fill],
      [this.rim, p.rim],
    ] as const) {
      setLinearHex(light.color, spec.color);
      light.intensity = spec.intensity * INTENSITY_SCALE;
      light.position.set(...spec.position);
    }
    for (const h of this.helpers) (h as DirectionalLightHelper | PointLightHelper).update();
  }

  setHelpersVisible(visible: boolean): void {
    if (visible === this.helpers.length > 0) return;
    if (visible) {
      this.helpers = [
        new DirectionalLightHelper(this.main, 5),
        new PointLightHelper(this.fill, 1),
        new DirectionalLightHelper(this.rim, 3),
      ];
      for (const h of this.helpers) this.scene.add(h);
    } else {
      for (const h of this.helpers) {
        this.scene.remove(h);
        (h as DirectionalLightHelper | PointLightHelper).dispose();
      }
      this.helpers = [];
    }
  }

  get helpersVisible(): boolean {
    return this.helpers.length > 0;
  }

  dispose(): void {
    this.setHelpersVisible(false);
    for (const l of this.root) {
      this.scene.remove(l);
      if ("dispose" in l && typeof l.dispose === "function") (l as { dispose(): void }).dispose();
    }
  }
}
