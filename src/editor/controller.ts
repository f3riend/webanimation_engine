/**
 * Per-element editor logic: modes, box drag/resize, keyframe capture and every inspector action.
 * UI components only call methods on this class.
 */
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import type { Instance } from "../instance";
import { isLocalFilePath, modelDisplayName, normalizeModelUrl } from "../runtime/loaders";
import { safeLink } from "../runtime/safeLink";
import { deleteLocalModel, isLocalModel, putLocalModel } from "../runtime/modelStore";
import { LocalStorageAdapter } from "../storage/localStorageAdapter";
import {
  MODEL_PACKAGE_ACCEPT,
  HEAVY_TRIANGLES,
  ModelPackageError,
  TARGET_TRIANGLES,
  canOptimize,
  collectEntries,
  extOf,
  glbTriangles,
  optimizeModel,
  packModel,
  pickFiles,
  type PackedModel,
} from "./modelPackage";
import type { MeshEntry } from "../runtime/meshRegistry";
import { indexAtOrBefore } from "../timeline/normalize";
import { moveKeyframe, patchAt, removeKeyframe } from "../timeline/keyframes";
import type { AnimationSetting, BoxState, Keyframe, LightingPresetName } from "../types";
import { BoxChrome } from "./boxChrome";
import { isUnsupported3d, scanEntries } from "./folderScan";
import { SHRINK_MAX_SIDE, shouldShrink, shrinkTextures, textureStats } from "./textureShrink";
import { attachDragResize } from "./dragResize";
import { transition, type EditorMode, type ModeEvent } from "./modes";
import type { EditorStore } from "./store";

const DEFAULT_ANIMATION: AnimationSetting = { enabled: true, index: 0, speed: 1, loop: true, time: 0 };

/** File types the "Upload model" button accepts (a model plus its companion files, or a .zip). */
export const MODEL_FILE_ACCEPT = MODEL_PACKAGE_ACCEPT;

/** Extension of a file that can be the main model file (or a zip holding one), else null. */
export function modelFileExtension(name: string): string | null {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";
  return ["glb", "gltf", "obj", "fbx", "zip"].includes(ext) ? ext : null;
}

/** Name shown at the top of the folder summary: the picked folder, else the .zip, else the first file. */
function folderName(files: File[]): string {
  const rel = files[0]?.webkitRelativePath ?? "";
  if (rel.includes("/")) return rel.split("/")[0] ?? rel;
  const zip = files.find((f) => extOf(f.name) === "zip");
  return (zip ?? files[0])?.name.replace(/\.zip$/i, "") ?? "";
}

export { fileToModelDataUrl } from "../modelDataUrl";

/** The "stored only in this browser" warning is shown once per page. */
let warnedLocalModel = false;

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
    private readonly removeElement: () => Promise<void> = () => Promise.resolve(),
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

  /** Sets the selected mesh's link. Returns false (and tells the user) when the link is not safe to open. */
  setLink(link: string, newTab: boolean): boolean {
    const e = this.selectedMesh;
    if (!e) return false;
    const clean = link.trim() ? safeLink(link) : "";
    if (clean === null) {
      this.store.toast(this.instance.t("toast.unsafeLink"), "error");
      return false;
    }
    const ud = e.mesh.userData as { link?: string; newTab?: boolean };
    ud.link = clean;
    ud.newTab = newTab;
    this.savePoint();
    return true;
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
    const previous = this.instance.record.model;
    await this.instance.changeModel(path);
    // an uploaded model kept in this browser is no longer referenced
    if (previous !== path && isLocalModel(previous)) void deleteLocalModel(previous).catch(() => undefined);
    if (this.instance.lastModelError)
      this.store.toast(this.instance.t("toast.uploadError", { msg: this.instance.lastModelError }), "error");
    this.store.notify();
  }

  /**
   * Loads a model the user picked from disk: one or more files, a folder, or a .zip. They are packed into
   * one self-contained .glb (see modelPackage.ts), stored through `options.uploadModel`, else as a data URL.
   */
  /**
   * Whether this page can take model uploads. An upload must end up somewhere visitors can load it: the
   * site's `uploadModel`, or (for trying things out) this browser's IndexedDB when the records are kept in
   * this browser too. Anything else would put a browser-local reference or megabytes of data URL into the
   * JSON the site stores.
   */
  get canUploadModels(): boolean {
    const o = this.instance.options;
    if (o.allowModelUpload === false) return false;
    return !!o.uploadModel || this.instance.storage instanceof LocalStorageAdapter;
  }

  async uploadModel(files: File | Iterable<File>, opts: { folder?: boolean } = {}): Promise<void> {
    const inst = this.instance;
    const t = inst.t;
    if (!this.canUploadModels) {
      this.store.toast(t("toast.uploadDisabled"), "error");
      return;
    }
    const list = files instanceof File ? [files] : [...files];
    const zip = list.some((f) => extOf(f.name) === "zip");
    const models = list.filter((f) => modelFileExtension(f.name) && extOf(f.name) !== "zip").length;
    const unsupported = list.some((f) => isUnsupported3d(f.name));
    // a folder or .zip always gets its summary; single files only when it is unclear what to load
    const summary = opts.folder || zip || models > 1 || (models === 0 && unsupported);
    if (!summary && models === 0) {
      this.store.toast(t("toast.badModelFile"), "error");
      return;
    }
    let main: string | undefined;
    let url: string;
    try {
      if (summary) {
        const report = await scanEntries(await collectEntries(list), folderName(list));
        if (!report.models.length && !report.unsupported.length) {
          this.store.toast(t("toast.badModelFile"), "error");
          return;
        }
        const chosen = await this.store.askScan(report);
        if (!chosen || inst.isDestroyed) return;
        main = chosen;
      }
      const packed = await this.packWithCompanions(list, main);
      if (!packed) return; // the user cancelled
      if (packed.missing.length)
        this.store.toast(
          t("toast.missingTextures", { files: packed.missing.slice(0, 4).join(", ") }),
          "error",
        );
      packed.file = await this.offerOptimize(packed.file);
      // after the simplification: that step exports the GLB again, which would undo smaller textures
      packed.file = await this.offerShrink(packed.file);
      url = await (inst.options.uploadModel ?? this.defaultModelStore())(packed.file);
    } catch (e) {
      inst.log.error("model upload failed", e);
      const msg =
        e instanceof ModelPackageError && e.missing.length
          ? t("toast.missingFiles", { files: e.missing.slice(0, 4).join(", ") })
          : e instanceof Error
            ? e.message
            : String(e);
      this.store.toast(t("toast.uploadError", { msg }), "error");
      return;
    }
    if (inst.isDestroyed) return;
    await this.setModel(url);
  }

  /**
   * Packs the picked files. A web page cannot read files next to the one the user picked, so when the
   * model references files that were not picked (scene.bin, textures/…), the user is asked to pick the
   * model's folder (or the missing files) and the packing is retried with everything together.
   */
  private async packWithCompanions(first: File[], main?: string): Promise<PackedModel | null> {
    const t = this.instance.t;
    let files = first;
    for (;;) {
      let missing: string[];
      let fatal: boolean;
      let packed: PackedModel | null = null;
      try {
        packed = await packModel(files, { main });
        missing = packed.missing;
        fatal = false;
      } catch (e) {
        if (!(e instanceof ModelPackageError) || !e.missing.length || !e.fatal) throw e;
        missing = e.missing;
        fatal = true;
      }
      if (!missing.length && packed) return packed;
      if (this.instance.isDestroyed) return null;
      const list = missing.slice(0, 6).join(", ") + (missing.length > 6 ? ` (+${missing.length - 6})` : "");
      const ok = await this.store.ask({
        title: t("upload.needFilesTitle"),
        message: t(fatal ? "upload.needFiles" : "upload.needTextures", { files: list }),
        confirmLabel: t("upload.pickFolder"),
        cancelLabel: fatal ? t("confirm.cancel") : t("upload.withoutTextures"),
      });
      if (!ok) return fatal ? null : packed;
      // still inside the click's user activation, so the picker may open
      const more = await pickFiles(this.instance.box.host.ownerDocument);
      if (!more.length) return fatal ? null : packed;
      files = [...files, ...more];
    }
  }

  /**
   * Where an upload goes without `options.uploadModel` (only reachable with LocalStorageAdapter, see
   * `canUploadModels`): this browser's IndexedDB. The record then references `local-model:…`, which no
   * other browser can load, so the page is told once.
   */
  private defaultModelStore(): (file: File) => Promise<string> {
    return async (file) => {
      if (!warnedLocalModel) {
        warnedLocalModel = true;
        this.instance.log.warn(
          "the uploaded model is stored only in this browser (IndexedDB); visitors cannot load it. Pass `uploadModel` to store models on your server, or `uploadModel: fileToModelDataUrl` to embed them in the JSON.",
        );
      }
      return putLocalModel(file);
    };
  }

  /** Heavy models make scrolling stutter: offers to simplify them before they are stored. */
  private async offerOptimize(file: File): Promise<File> {
    const t = this.instance.t;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const tris = glbTriangles(bytes);
    if (tris <= HEAVY_TRIANGLES || !canOptimize(bytes)) return file;
    const fmt = (n: number) => Math.round(n / 1000).toLocaleString(this.instance.options.locale ?? "tr");
    const ok = await this.store.ask({
      title: t("optimize.title"),
      message: t("optimize.message", { n: fmt(tris), target: fmt(TARGET_TRIANGLES) }),
      confirmLabel: t("optimize.yes"),
      cancelLabel: t("optimize.no"),
    });
    if (!ok) return file;
    this.store.toast(t("optimize.working"));
    try {
      const out = await optimizeModel(file);
      this.store.toast(t("optimize.done", { before: fmt(out.before), after: fmt(out.after) }));
      return out.file;
    } catch (e) {
      this.instance.log.error("optimize failed", e);
      this.store.toast(t("optimize.failed"), "error");
      return file;
    }
  }

  /** Big textures make the page slow to open: offers to scale them down and store them as WebP. */
  private async offerShrink(file: File): Promise<File> {
    const t = this.instance.t;
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!shouldShrink(bytes)) return file;
    const s = textureStats(bytes);
    const mb = (n: number) =>
      (n / (1024 * 1024)).toLocaleString(this.instance.options.locale ?? "tr", { maximumFractionDigits: 1 });
    const ok = await this.store.ask({
      title: t("shrink.title"),
      message: t("shrink.message", { n: s.count, mb: mb(s.bytes), px: s.maxSide, max: SHRINK_MAX_SIDE }),
      confirmLabel: t("shrink.yes"),
      cancelLabel: t("shrink.no"),
    });
    if (!ok) return file;
    this.store.toast(t("shrink.working"));
    try {
      const out = await shrinkTextures(bytes);
      this.store.toast(t("shrink.done", { before: mb(out.before), after: mb(out.after) }));
      return new File([out.glb], file.name, { type: "model/gltf-binary" });
    } catch (e) {
      this.instance.log.error("texture shrink failed", e);
      this.store.toast(t("shrink.failed"), "error");
      return file;
    }
  }

  /** Model from a URL typed, pasted or dropped by the user. */
  async setModelUrl(url: string): Promise<void> {
    const v = url.trim();
    if (!v) return;
    if (isLocalFilePath(v)) {
      this.store.toast(this.instance.t("toast.localPath"), "error");
      return;
    }
    await this.setModel(normalizeModelUrl(v));
  }

  get modelLabel(): string {
    const m = this.instance.record.model;
    return m ? modelDisplayName(m) : "";
  }

  /** Layers panel: asks, then deletes the element from storage and the page. */
  async remove(): Promise<void> {
    const t = this.instance.t;
    const ok = await this.store.ask({
      title: t("confirm.title"),
      message: t("confirm.removeElement", { id: this.id }),
      confirmLabel: t("layers.remove"),
      cancelLabel: t("confirm.cancel"),
      destructive: true,
    });
    if (!ok || this.instance.isDestroyed) return;
    const store = this.store;
    try {
      const model = this.instance.record.model;
      await this.removeElement();
      if (isLocalModel(model)) void deleteLocalModel(model).catch(() => undefined);
      store.toast(t("toast.removed"));
    } catch (e) {
      this.instance.log.error("remove failed", e);
      store.toast(t("toast.removeError", { msg: e instanceof Error ? e.message : String(e) }), "error");
    }
  }

  setRotateEnabled(v: boolean): void {
    const scene = this.instance.record.scene;
    this.instance.setScene({ ...scene, options: { ...scene.options, rotateEnabled: v } });
  }

  setAnimation(patch: Partial<AnimationSetting>): void {
    this.savePoint((k) => ({ ...k, animation: { ...(k.animation ?? DEFAULT_ANIMATION), ...patch } }));
  }
}
