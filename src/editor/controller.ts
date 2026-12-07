/**
 * Per-element editor logic: modes, box drag/resize, keyframe capture and every inspector action.
 * UI components only call methods on this class.
 */
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import type { Instance } from "../instance";
import type { MeshEntry } from "../runtime/meshRegistry";
import { indexAtOrBefore } from "../timeline/normalize";
import { moveKeyframe, patchAt, removeKeyframe } from "../timeline/keyframes";
import type { AnimationSetting, BoxState, Keyframe, LightingPresetName } from "../types";
import { BoxChrome } from "./boxChrome";
import { attachDragResize } from "./dragResize";
import { transition, type EditorMode, type ModeEvent } from "./modes";
import type { EditorStore } from "./store";

const DEFAULT_ANIMATION: AnimationSetting = { enabled: true, index: 0, speed: 1, loop: true, time: 0 };

export class EditorController {
  mode: EditorMode = "layout";
  selectedMesh: MeshEntry | null = null;
  private transform: TransformControls | null = null;
  private readonly chrome: BoxChrome;
  private readonly abort = new AbortController();
  private readonly off: Array<() => void> = [];
  private savedOverflow: string | null = null;

  constructor(
    readonly instance: Instance,
    readonly store: EditorStore,
  ) {
    const signal = this.abort.signal;
    if (!instance.scene3d.orbit)
      instance.useOrbit(new OrbitControls(instance.scene3d.camera, instance.scene3d.canvas));
    instance.setControlMode("layout");
    this.chrome = new BoxChrome(instance.box.root, instance.t);
    const host = instance.box.host;

    attachDragResize(
      host,
      {
        enabled: () => this.mode === "layout",
        getBox: () => instance.box.state,
        onStart: () => {
          this.store.select(this.id);
          instance.boxLocked = true;
        },
        onMove: (b) => this.previewBox(b),
        onEnd: (b, changed) => {
          if (changed) this.commitBox(b);
          else instance.boxLocked = false;
        },
      },
      signal,
    );
    host.addEventListener("pointerdown", () => this.store.select(this.id), { signal });
    host.addEventListener(
      "dblclick",
      (e) => {
        e.preventDefault();
        this.setMode("toggle");
      },
      { signal },
    );
    instance.onMeshPick = (entry) => {
      if (entry) this.selectMesh(entry);
    };
    for (const ev of ["state", "record", "mode", "loaded"] as const)
      this.off.push(instance.on(ev, () => store.notify()));
    this.off.push(instance.on("loaded", () => this.onModelLoaded()));
    this.off.push(instance.on("saved", () => store.toast(instance.t("toast.saved"))));
    this.off.push(
      instance.on("saveError", () =>
        store.toast(instance.t("toast.saveError", { msg: instance.lastSaveError }), "error"),
      ),
    );
    this.refreshChrome();
  }

  get id(): string {
    return this.instance.id;
  }

  get isSelected(): boolean {
    return this.store.selectedId === this.id;
  }

  refreshChrome(): void {
    this.chrome.update(this.isSelected, this.mode);
  }

  dispose(): void {
    if (this.mode === "scene") this.exitScene();
    this.abort.abort();
    for (const f of this.off) f();
    this.chrome.destroy();
    this.instance.onMeshPick = undefined;
  }

  // ---------------------------------------------------------------- modes

  setMode(event: ModeEvent): void {
    const { to, effects } = transition(this.mode, event);
    for (const fx of effects) {
      if (fx === "enterScene") this.enterScene();
      if (fx === "exitScene") this.exitScene();
    }
    this.mode = to;
    if (effects.includes("savePoint")) this.savePoint();
    this.store.select(this.id);
    this.refreshChrome();
    this.store.notify();
  }

  private enterScene(): void {
    const inst = this.instance;
    inst.boxLocked = true;
    inst.sceneLocked = true;
    inst.setControlMode("scene");
    const root = document.documentElement;
    this.savedOverflow = root.style.overflow;
    root.style.overflow = "hidden";
    const s3 = inst.scene3d;
    const tc = new TransformControls(s3.camera, s3.canvas);
    tc.addEventListener("dragging-changed", (e) => {
      if (s3.orbit) s3.orbit.enabled = !(e as unknown as { value: boolean }).value;
    });
    tc.addEventListener("change", () => inst.requestRender());
    tc.addEventListener("objectChange", () => this.store.notify());
    s3.scene.add(tc.getHelper());
    this.transform = tc;
    const first = this.selectedMesh ?? inst.registry?.entries[0] ?? null;
    if (first) this.selectMesh(first);
  }

  private exitScene(): void {
    const inst = this.instance;
    const tc = this.transform;
    if (tc) {
      tc.detach();
      inst.scene3d.scene.remove(tc.getHelper());
      tc.dispose();
      this.transform = null;
    }
    document.documentElement.style.overflow = this.savedOverflow ?? "";
    this.savedOverflow = null;
    inst.setControlMode("layout");
    inst.sceneLocked = false;
    inst.boxLocked = false;
  }

  selectMesh(entry: MeshEntry): void {
    this.selectedMesh = entry;
    if (this.transform && this.mode === "scene") this.transform.attach(entry.mesh);
    this.instance.requestRender();
    this.store.notify();
  }

  private onModelLoaded(): void {
    this.selectedMesh = null;
    if (this.mode === "scene" && this.transform) {
      const first = this.instance.registry?.entries[0];
      if (first) this.selectMesh(first);
    }
  }

  // ---------------------------------------------------------------- keyframes

  /** Saves the live state at the current scroll position (update within ±10 px, else sorted insert). */
  savePoint(patch?: (k: Keyframe) => Keyframe): void {
    const inst = this.instance;
    const scene = inst.record.scene;
    const r = patchAt(scene.keyframes, inst.capture(), inst.maxScroll, patch ?? ((k) => k));
    inst.setScene({ ...scene, keyframes: r.keyframes });
  }

  addPoint(): void {
    this.savePoint();
  }

  removePoint(): void {
    const inst = this.instance;
    const scene = inst.record.scene;
    const i = indexAtOrBefore(
      scene.keyframes.map((k) => k.progress),
      inst.scrollProgress + 1e-9,
    );
    if (i < 0) return;
    inst.setScene({ ...scene, keyframes: removeKeyframe(scene.keyframes, i) });
  }

  async clear(): Promise<void> {
    const t = this.instance.t;
    const ok = await this.store.ask({
      title: t("confirm.title"),
      message: t("confirm.clear"),
      confirmLabel: t("toolbar.clear"),
      cancelLabel: t("confirm.cancel"),
      destructive: true,
    });
    if (!ok) return;
    this.instance.stopAnimation();
    this.instance.setScene({ ...this.instance.record.scene, keyframes: [] });
  }

  moveMarker(index: number, progress: number): void {
    const inst = this.instance;
    const scene = inst.record.scene;
    inst.setScene({ ...scene, keyframes: moveKeyframe(scene.keyframes, index, progress, inst.maxScroll) });
  }

  // ---------------------------------------------------------------- inspector actions

  previewBox(b: BoxState): void {
    const inst = this.instance;
    inst.boxLocked = true;
    if (inst.box.applyState(b)) inst.scene3d.setSize(b.width, b.height);
    inst.requestRender();
    this.store.notify();
  }

  commitBox(b: BoxState): void {
    this.previewBox(b);
    this.savePoint();
    this.instance.boxLocked = this.mode === "scene";
  }

  setBoxField(key: keyof BoxState, value: number, commit: boolean): void {
    const b = { ...this.instance.box.state, [key]: value };
    if (key === "width" || key === "height") b[key] = Math.max(1, value);
    if (key === "opacity") b.opacity = Math.min(1, Math.max(0, value));
    if (commit) this.commitBox(b);
    else this.previewBox(b);
  }

  setMaterial(prop: "metalness" | "roughness" | "color", value: number | string, commit: boolean): void {
    const m = this.selectedMesh?.material;
    if (!m) return;
    if (prop === "color" && typeof value === "string") m.color?.set(value);
    else if (prop !== "color" && typeof value === "number") m[prop] = value;
    this.instance.requestRender();
    if (commit) this.savePoint();
    else this.store.notify();
  }

  setLink(link: string, newTab: boolean): void {
    const e = this.selectedMesh;
    if (!e) return;
    const ud = e.mesh.userData as { link?: string; newTab?: boolean };
    ud.link = link;
    ud.newTab = newTab;
    this.savePoint();
  }

  setPreset(name: LightingPresetName): void {
    this.instance.lighting.apply(name);
    this.instance.requestRender();
    this.savePoint();
  }

  setHelpers(visible: boolean): void {
    this.instance.lighting.setHelpersVisible(visible);
    this.instance.requestRender();
    this.store.notify();
  }

  async setHdri(path: string): Promise<void> {
    await this.instance.changeHdri(path);
    this.store.notify();
  }

  async setModel(path: string): Promise<void> {
    const t = this.instance.t;
    if (path === this.instance.record.model) return;
    const ok =
      this.instance.record.scene.keyframes.length === 0 ||
      (await this.store.ask({
        title: t("confirm.title"),
        message: t("confirm.modelChange"),
        confirmLabel: t("confirm.ok"),
        cancelLabel: t("confirm.cancel"),
        destructive: true,
      }));
    if (!ok) {
      this.store.notify();
      return;
    }
    if (this.mode === "scene") this.setMode("exit");
    await this.instance.changeModel(path);
    this.store.notify();
  }

  setRotateEnabled(v: boolean): void {
    const scene = this.instance.record.scene;
    this.instance.setScene({ ...scene, options: { ...scene.options, rotateEnabled: v } });
  }

  setAnimation(patch: Partial<AnimationSetting>): void {
    this.savePoint((k) => ({ ...k, animation: { ...(k.animation ?? DEFAULT_ANIMATION), ...patch } }));
  }
}
