/**
 * One mounted element: box + 3D scene + scroll timeline. Owns every resource it creates and releases
 * all of them in destroy(). The editor drives it through the methods marked "editor API".
 */
import { Box3, Vector3, type DataTexture, type Object3D } from "three";
import type { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Box } from "./box/box";
import { createTranslator, type Locale, type Translate } from "./i18n";
import { createLogger, type Logger } from "./log";
import { AnimationDirector } from "./runtime/animationDirector";
import { Interaction, type ControlMode, type InteractionHost } from "./runtime/interaction";
import { Lighting } from "./runtime/lighting";
import { loadHdri, loadModel, type DecoderPaths } from "./runtime/loaders";
import { LoadingOverlay } from "./runtime/loadingOverlay";
import { buildMeshRegistry, type MeshEntry, type MeshRegistry } from "./runtime/meshRegistry";
import { Scene3D } from "./runtime/scene3d";
import type { StorageAdapter } from "./storage/types";
import { CallbackAdapter } from "./storage/callbackAdapter";
import { toSceneData, type SceneData } from "./sceneData";
import {
  BOX,
  CAMERA_POSITION,
  CAMERA_TARGET,
  M_COLOR,
  M_METALNESS,
  M_POSITION,
  M_ROUGHNESS,
  compileTimeline,
  meshOffset,
  sampleInto,
  type CompiledTimeline,
} from "./timeline/buildTimeline";
import { progressFromScroll } from "./timeline/normalize";
import { createScrollBinding, type ScrollBinding } from "./timeline/scrollBinding";
import { linkKeyframe, resolveAnimation, resolveLighting, type SegmentPosition } from "./timeline/segments";
import {
  emptyScene,
  type AnimationSetting,
  type BoxState,
  type ElementRecord,
  type Keyframe,
  type LightingPresetName,
  type MeshState,
  type SceneDocument,
} from "./types";

export interface AssetOption {
  name: string;
  path: string;
}

export interface MountOptions {
  /** element the box is positioned in (page coordinates when it is `document.body`, the default) */
  container?: HTMLElement;
  /** element id (`bls_id`) */
  id: string;
  /** model used when the record does not exist yet */
  model?: string;
  /** HDRI used when the record does not exist yet */
  hdri?: string;
  storage?: StorageAdapter;
  mode?: "viewer" | "editor";
  /** scroll smoothing: seconds to catch up (default 0.8) or `true` for none */
  scrub?: number | boolean;
  debug?: boolean;
  locale?: Locale;
  siteNo?: string;
  zIndex?: number;
  /** editor: choices for the model / HDRI selects */
  models?: AssetOption[];
  hdris?: AssetOption[];
  /** editor: enables the "Add element" button */
  onAddElement?: () => void;
  /**
   * editor: called after the element was removed from the layers panel (record deleted from storage,
   * element destroyed). Use it to drop the id from your own element list.
   */
  onRemoveElement?: (id: string) => void;
  /**
   * editor: set false to hide model uploads. Users may pick a .glb, a .gltf together with its .bin and
   * textures (several files or a whole folder), an .obj with its .mtl and textures, an .fbx with its
   * textures, or a .zip of any of these. Uploads are only offered where they can be stored (see uploadModel).
   */
  allowModelUpload?: boolean;
  /**
   * editor: stores an uploaded model and resolves with the URL to put into the record (your server, S3, …).
   * The file is always ONE self-contained `.glb`, so a single file has to be saved.
   * Without it, uploads are kept in this browser's IndexedDB when the records are too (LocalStorageAdapter,
   * for trying things out) and are turned off for every other storage, so the JSON never holds a
   * browser-local reference. `fileToModelDataUrl` embeds the model in the JSON instead, on purpose.
   */
  uploadModel?: (file: File) => Promise<string>;
  /** glTF decoder locations (Draco, KTX2/Basis). Fetched only for models that use that compression. */
  decoderPaths?: DecoderPaths;
  /**
   * The element's saved data (`SceneData` JSON, as `onSave` handed it out, or a JSON string), read from the
   * site's own database. Older formats are accepted and converted. Omit / null for a new, empty scene.
   * Without `storage`, `data` + `onSave` are the whole persistence: nothing is stored by this library.
   */
  data?: SceneData | string | null;
  /**
   * Called on every change of the element's data (editor edits, model / HDRI change). Not debounced:
   * use it to keep a variable or form field in sync; `onSave` is the moment to store.
   */
  onChange?: (data: SceneData) => void;
  /**
   * editor: the data to store, after edits settle (debounced) or `el.save()`.
   * Without `storage` this callback IS the saving: return a promise and the editor waits for it, shows
   * "saved" when it resolves and "could not save" when it rejects or throws.
   * With a `storage` adapter it is only told after the adapter saved.
   */
  onSave?: (data: SceneData) => unknown;
  /** Called when saving failed (onSave rejected, or the storage adapter failed). */
  onSaveError?: (error: Error, data: SceneData) => void;
}

export const DEFAULT_SCRUB = 0.8;
export const DEFAULT_BOX: BoxState = { x: 80, y: 80, width: 480, height: 360, opacity: 1, rotate: 0 };

export type InstanceEvent = "state" | "loaded" | "record" | "saved" | "saveError" | "mode";

export interface InspectSnapshot {
  progress: number;
  box: BoxState;
  camera: { position: [number, number, number]; target: [number, number, number]; aspect: number };
  meshes: Array<{
    key: string;
    name: string;
    position: [number, number, number];
    metalness: number;
    roughness: number;
    color: string;
    colorLinear: [number, number, number];
    link: string;
    newTab: boolean;
    /** projected centre in box-local CSS px */
    screen: [number, number];
  }>;
  modelRotationY: number;
  lighting: LightingPresetName | null;
  animation: { index: number; playing: boolean; timeScale: number; loop: boolean; enabled: boolean } | null;
  orbit: { enabled: boolean; enablePan: boolean };
  canvas: { width: number; height: number };
  controlMode: ControlMode;
  renders: number;
  keyframes: number[];
  rotateEnabled: boolean;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const maxScroll = (): number => Math.max(0, document.documentElement.scrollHeight - window.innerHeight);

export class Instance implements InteractionHost {
  readonly id: string;
  readonly t: Translate;
  readonly log: Logger;
  readonly box: Box;
  readonly scene3d: Scene3D;
  readonly lighting: Lighting;
  record: ElementRecord;
  registry: MeshRegistry | null = null;
  director: AnimationDirector | null = null;
  model: Object3D | null = null;
  controlMode: ControlMode;
  /** editor API: while true, the timeline does not drive the box (drag/resize in progress) */
  boxLocked = false;
  /** editor API: while true, the timeline does not drive camera / meshes / lighting (scene mode) */
  sceneLocked = false;
  readonly ready: Promise<void>;
  onMeshPick?: (entry: MeshEntry | null) => void;

  private readonly abort = new AbortController();
  private readonly listeners = new Map<InstanceEvent, Set<() => void>>();
  private readonly interaction: Interaction;
  private readonly overlay: LoadingOverlay;
  private timeline: CompiledTimeline | null = null;
  private binding: ScrollBinding | null = null;
  private sample = new Float64Array(0);
  private readonly seg: SegmentPosition = { index: -1, t: 0 };
  private progress = 0;
  private dirty = true;
  private raf = 0;
  private lastTime = 0;
  private visible = true;
  private destroyed = false;
  private renders = 0;
  private saveTimer = 0;
  private envTexture: DataTexture | null = null;
  private readonly observer: IntersectionObserver | null;
  private readonly tmpBox = new Box3();
  private readonly tmpV = new Vector3();

  constructor(
    readonly options: MountOptions,
    readonly storage: StorageAdapter,
  ) {
    this.id = options.id;
    this.t = createTranslator(options.locale);
    this.log = createLogger(options.id, options.debug ?? false);
    this.controlMode = options.mode === "editor" ? "layout" : "viewer";
    this.record = {
      id: options.id,
      siteNo: options.siteNo ?? "1",
      title: null,
      selected: false,
      model: options.model ?? "",
      hdri: options.hdri ?? "",
      scene: emptyScene(),
    };
    this.box = new Box(options.container ?? document.body, options.id, options.zIndex ?? null);
    this.box.applyState({ ...DEFAULT_BOX, y: DEFAULT_BOX.y + window.scrollY });
    this.scene3d = new Scene3D(this.box.viewport);
    this.scene3d.setSize(this.box.state.width, this.box.state.height);
    this.lighting = new Lighting(this.scene3d.scene);
    this.lighting.apply("studio");
    this.overlay = new LoadingOverlay(this.box.overlay, this.t);
    this.interaction = new Interaction(this, this.abort.signal);
    this.applyControlRules();

    const signal = this.abort.signal;
    window.addEventListener(
      "resize",
      () => {
        this.scene3d.updatePixelRatio();
        this.requestRender();
      },
      { signal },
    );
    this.observer =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver((entries) => {
            const e = entries[entries.length - 1];
            this.visible = e ? e.isIntersecting : true;
            if (this.visible) this.requestRender();
          });
    this.observer?.observe(this.box.host);

    this.ready = this.init();
  }

  // ------------------------------------------------------------------ lifecycle

  private async init(): Promise<void> {
    try {
      const stored = await this.storage.load(this.id);
      if (stored)
        this.record = {
          ...stored,
          model: stored.model || this.record.model,
          hdri: stored.hdri || this.record.hdri,
        };
    } catch (e) {
      this.log.warn("could not load record, using defaults", e);
    }
    if (this.destroyed) return;
    this.applyInitialBox();
    await this.loadAssets(this.record.model, this.record.hdri);
  }

  private applyInitialBox(): void {
    const kfs = this.record.scene.keyframes;
    if (kfs.length === 0) return;
    // no 3D yet: compile the box channels only so the box sits at the right place while loading
    const tl = compileTimeline(kfs, [], {});
    const out = new Float64Array(tl.stride);
    sampleInto(tl, progressFromScroll(window.scrollY, maxScroll()), this.seg, out);
    this.applyBox(out);
  }

  private async loadAssets(modelUrl: string, hdriUrl: string): Promise<void> {
    const overlay = this.overlay;
    const tasks: Array<Promise<void>> = [];
    const st: { failed: string | null; loaded: Awaited<ReturnType<typeof loadModel>> | null } = {
      failed: null,
      loaded: null,
    };
    if (hdriUrl) {
      overlay.progress("hdri", 0);
      tasks.push(
        loadHdri(hdriUrl, (f) => overlay.progress("hdri", f))
          .then((tex) => {
            if (this.destroyed) {
              tex.dispose();
              return;
            }
            this.envTexture?.dispose();
            this.envTexture = tex;
            this.scene3d.setEnvironment(tex);
            overlay.progress("hdri", 1);
          })
          .catch((e: unknown) => {
            this.log.error("HDRI failed", e);
            st.failed ??= this.t("loading.errorHdri");
          }),
      );
    }
    overlay.progress("model", 0);
    tasks.push(
      (modelUrl
        ? loadModel(modelUrl, (f) => overlay.progress("model", f), {
            renderer: this.scene3d.renderer,
            decoders: this.options.decoderPaths,
          })
        : Promise.reject(new Error("no model"))
      )
        .then((m) => {
          st.loaded = m;
          this.lastModelError = "";
          overlay.progress("model", 1);
        })
        .catch((e: unknown) => {
          this.log.error("model failed", e);
          this.lastModelError = e instanceof Error ? e.message : String(e);
          st.failed = this.t("loading.errorModel");
        }),
    );
    await Promise.all(tasks);
    if (this.destroyed) return;
    if (st.loaded) this.setModel(st.loaded);
    if (st.failed) overlay.error(st.failed);
    else overlay.hide();
    this.emit("loaded");
  }

  private setModel(m: { root: Object3D; clips: import("three").AnimationClip[] }): void {
    this.disposeModel();
    this.model = m.root;
    this.scene3d.scene.add(m.root);
    this.registry = buildMeshRegistry(m.root);
    this.director = new AnimationDirector(m.root, m.clips);
    if (this.record.scene.keyframes.length === 0) this.frameModel();
    this.rebuild();
  }

  /** Legacy framing (main3.js:2927): camera at center + (0.5, 0.4, 1.5)·maxDim looking at the center. */
  frameModel(): void {
    if (!this.model) return;
    const b = this.tmpBox.setFromObject(this.model);
    const center = b.getCenter(this.tmpV);
    const size = b.getSize(new Vector3());
    const m = Math.max(size.x, size.y, size.z) || 1;
    const cam = this.scene3d.camera;
    cam.position.set(center.x + m * 0.5, center.y + m * 0.4, center.z + m * 1.5);
    this.scene3d.target.copy(center);
    cam.lookAt(center);
    this.requestRender();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    clearTimeout(this.saveTimer);
    cancelAnimationFrame(this.raf);
    this.abort.abort();
    this.binding?.destroy();
    this.binding = null;
    this.observer?.disconnect();
    this.scene3d.orbit?.removeEventListener("change", this.onOrbitChange);
    this.disposeModel();
    this.lighting.dispose();
    this.envTexture?.dispose();
    this.scene3d.dispose();
    this.overlay.destroy();
    this.box.destroy();
    this.listeners.clear();
  }

  get isDestroyed(): boolean {
    return this.destroyed;
  }

  private disposeModel(): void {
    this.director?.dispose();
    this.director = null;
    const root = this.model;
    if (!root) return;
    this.scene3d.scene.remove(root);
    root.traverse((o) => {
      const mesh = o as Partial<import("three").Mesh>;
      mesh.geometry?.dispose();
      const mats = mesh.material ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : [];
      for (const mat of mats) {
        for (const v of Object.values(mat))
          if (v && typeof v === "object" && (v as { isTexture?: boolean }).isTexture)
            (v as { dispose(): void }).dispose();
        mat.dispose();
      }
    });
    this.model = null;
    this.registry = null;
  }

  // ------------------------------------------------------------------ timeline

  /** Recompiles the timeline from the record (after edits) and re-applies the current position. */
  rebuild(): void {
    const reg = this.registry;
    const kfs = this.record.scene.keyframes;
    this.timeline = reg ? compileTimeline(kfs, reg.keys, reg.base) : null;
    this.sample = new Float64Array(this.timeline?.stride ?? 0);
    const created = kfs.length > 0 && !this.binding;
    if (created) {
      this.binding = createScrollBinding({
        scrub: this.options.scrub ?? DEFAULT_SCRUB,
        onUpdate: (p) => {
          this.progress = p;
          this.applyState();
        },
      });
    } else if (kfs.length === 0 && this.binding) {
      this.binding.destroy();
      this.binding = null;
    }
    // keep the current (smoothed) playhead when only the keyframes changed, so an edit never moves
    // what is on screen; a new binding starts at the live scroll position
    if (created) this.binding?.snap();
    if (!this.binding) this.progress = progressFromScroll(window.scrollY, maxScroll());
    else if (created) this.progress = this.binding.progress;
    this.applyState();
  }

  /** The single place where timeline state reaches the DOM and the scene. Allocation-free. */
  private applyState(): void {
    const tl = this.timeline;
    const out = this.sample;
    if (tl && sampleInto(tl, this.progress, this.seg, out)) {
      if (!this.boxLocked) this.applyBox(out);
      if (!this.sceneLocked) {
        const cam = this.scene3d.camera;
        cam.position.set(
          out[CAMERA_POSITION] as number,
          out[CAMERA_POSITION + 1] as number,
          out[CAMERA_POSITION + 2],
        );
        this.scene3d.target.set(
          out[CAMERA_TARGET] as number,
          out[CAMERA_TARGET + 1] as number,
          out[CAMERA_TARGET + 2],
        );
        cam.lookAt(this.scene3d.target);
        const entries = this.registry?.entries ?? [];
        const linkKf = linkKeyframe(tl.keyframes, this.seg);
        for (let i = 0; i < entries.length; i++) {
          const e = entries[i] as MeshEntry;
          const o = meshOffset(i);
          e.mesh.position.set(
            out[o + M_POSITION] as number,
            out[o + M_POSITION + 1] as number,
            out[o + M_POSITION + 2],
          );
          const mat = e.material;
          if (mat) {
            if (mat.metalness !== undefined) mat.metalness = out[o + M_METALNESS];
            if (mat.roughness !== undefined) mat.roughness = out[o + M_ROUGHNESS];
            mat.color?.setRGB(
              out[o + M_COLOR] as number,
              out[o + M_COLOR + 1] as number,
              out[o + M_COLOR + 2] as number,
            );
          }
          const ls = linkKf?.meshes[e.key];
          const ud = e.mesh.userData as { link?: string; newTab?: boolean };
          const link = ls ? ls.link : "";
          const newTab = ls ? ls.newTab : false;
          if (ud.link !== link) ud.link = link;
          if (ud.newTab !== newTab) ud.newTab = newTab;
        }
        const preset = resolveLighting(tl.keyframes, this.seg);
        if (preset) this.lighting.apply(preset);
        this.director?.apply(resolveAnimation(tl.keyframes, this.seg));
      }
    }
    this.requestRender();
    this.emit("state");
  }

  private applyBox(out: Float64Array): void {
    const resized = this.box.apply(
      out[BOX] as number,
      out[BOX + 1] as number,
      out[BOX + 2] as number,
      out[BOX + 3] as number,
      out[BOX + 4] as number,
      out[BOX + 5] as number,
    );
    if (resized) this.scene3d.setSize(this.box.state.width, this.box.state.height);
  }

  // ------------------------------------------------------------------ render loop

  requestRender(): void {
    this.dirty = true;
    this.schedule();
  }

  private schedule(): void {
    if (this.raf || this.destroyed) return;
    this.raf = requestAnimationFrame(this.frame);
  }

  private readonly onOrbitChange = (): void => {
    this.requestRender();
  };

  private readonly frame = (now: number): void => {
    this.raf = 0;
    const dt = this.lastTime ? Math.min(0.1, (now - this.lastTime) / 1000) : 0;
    this.lastTime = now;
    let continuous = false;
    if (this.visible) {
      if (this.director?.update(dt)) {
        this.dirty = true;
        continuous = true;
      }
      if (this.interaction.update(now)) {
        this.dirty = true;
        continuous = true;
      }
      const orbit = this.scene3d.orbit;
      if (orbit?.enabled && orbit.update(dt)) {
        this.dirty = true;
        continuous = true;
      }
      if (this.dirty) {
        this.dirty = false;
        this.scene3d.render();
        this.renders++;
      }
    }
    if (continuous || this.interaction.active) this.schedule();
    else this.lastTime = 0;
  };

  // ------------------------------------------------------------------ controls

  get rotateEnabled(): boolean {
    return this.record.scene.options.rotateEnabled;
  }

  /** Orbit rules: viewer → off; layout → off; scene → on (pan on); rotate option off → off. */
  setControlMode(mode: ControlMode): void {
    this.controlMode = mode;
    this.applyControlRules();
    this.emit("mode");
  }

  private applyControlRules(): void {
    const orbit = this.scene3d.orbit;
    const scene = this.controlMode === "scene";
    if (orbit) {
      orbit.enabled = scene;
      orbit.enablePan = scene;
    }
    this.scene3d.setExact(scene);
    const c = this.scene3d.canvas;
    c.style.touchAction = this.controlMode === "viewer" ? "pan-y" : "none";
    this.requestRender();
  }

  // ------------------------------------------------------------------ editor API

  /** Editor: install OrbitControls (kept out of the viewer bundle). */
  useOrbit(orbit: OrbitControls): void {
    this.scene3d.attachOrbit(orbit);
    orbit.addEventListener("change", this.onOrbitChange);
    this.applyControlRules();
  }

  on(event: InstanceEvent, fn: () => void): () => void {
    let set = this.listeners.get(event);
    if (!set) this.listeners.set(event, (set = new Set()));
    set.add(fn);
    return () => set.delete(fn);
  }

  private emit(event: InstanceEvent): void {
    const set = this.listeners.get(event);
    if (set) for (const fn of set) fn();
    if (event === "record" && this.options.onChange) {
      const r = this.record;
      this.callback(() => this.options.onChange?.(toSceneData(r)));
    }
  }

  /** User callbacks must not break the editor. */
  private callback(fn: () => void): void {
    try {
      fn();
    } catch (e) {
      this.log.error("callback threw", e);
    }
  }

  /** public API: a copy of the current record (the caller may change it freely) */
  getRecord(): ElementRecord {
    return clone(this.record);
  }

  /** public API: the current data in the public JSON format (a copy) */
  getData(): SceneData {
    return toSceneData(this.record);
  }

  /** `onSave` after the adapter stored the record; with CallbackAdapter the adapter already called it. */
  private notifySaved(r: ElementRecord): void {
    this.emit("saved");
    if (!(this.storage instanceof CallbackAdapter))
      this.callback(() => this.options.onSave?.(toSceneData(r)));
  }

  private notifySaveError(e: unknown, r: ElementRecord): Error {
    const err = e instanceof Error ? e : new Error(String(e));
    this.lastSaveError = err.message;
    this.emit("saveError");
    this.callback(() => this.options.onSaveError?.(err, toSceneData(r)));
    return err;
  }

  /** public API: saves now (skips the debounce) and resolves with the stored record */
  async saveNow(): Promise<ElementRecord> {
    clearTimeout(this.saveTimer);
    const r = this.record;
    try {
      const stored = await this.storage.save(r);
      this.notifySaved(r);
      return clone(stored);
    } catch (e) {
      throw this.notifySaveError(e, r);
    }
  }

  get currentProgress(): number {
    return this.progress;
  }

  get scrollProgress(): number {
    return progressFromScroll(window.scrollY, maxScroll());
  }

  get maxScroll(): number {
    return maxScroll();
  }

  /** Current live state as a keyframe at the displayed position (the smoothed playhead). */
  capture(progress = this.binding ? this.progress : this.scrollProgress): Keyframe {
    const cam = this.scene3d.camera;
    const tgt = this.scene3d.target;
    const meshes: Record<string, MeshState> = {};
    for (const e of this.registry?.entries ?? []) {
      const ud = e.mesh.userData as { link?: string; newTab?: boolean };
      meshes[e.key] = {
        position: { x: e.mesh.position.x, y: e.mesh.position.y, z: e.mesh.position.z },
        metalness: e.material?.metalness ?? 0,
        roughness: e.material?.roughness ?? 1,
        color: e.material?.color ? `#${e.material.color.getHexString()}` : "#ffffff",
        link: ud.link ?? "",
        newTab: ud.newTab === true,
      };
    }
    const d = this.director;
    const anim: AnimationSetting | null =
      d?.hasClips === true
        ? (() => {
            const s = d.state;
            const kfAnim = this.timeline ? resolveAnimation(this.timeline.keyframes, this.seg) : null;
            return kfAnim
              ? { ...kfAnim }
              : { enabled: s.index >= 0, index: Math.max(0, s.index), speed: 1, loop: true, time: 0 };
          })()
        : null;
    return {
      progress,
      box: { ...this.box.state },
      camera: {
        position: { x: cam.position.x, y: cam.position.y, z: cam.position.z },
        target: { x: tgt.x, y: tgt.y, z: tgt.z },
      },
      meshes,
      lighting: this.lighting.preset ?? "studio",
      animation: anim,
    };
  }

  /** Animation setting of the active segment (null when the model has no clips or no keyframes). */
  currentAnimation(): AnimationSetting | null {
    if (!this.director?.hasClips || !this.timeline) return null;
    return resolveAnimation(this.timeline.keyframes, this.seg) ?? null;
  }

  setScene(scene: SceneDocument): void {
    this.record = { ...this.record, scene, selected: scene.keyframes.length > 0 };
    this.rebuild();
    this.emit("record");
    this.persist();
  }

  updateRecord(patch: Partial<Pick<ElementRecord, "model" | "hdri" | "title">>): void {
    this.record = { ...this.record, ...patch };
    this.emit("record");
    this.persist();
  }

  /** Drops a pending debounced save (before the record is deleted). */
  cancelPendingSave(): void {
    clearTimeout(this.saveTimer);
  }

  /** Debounced save. */
  persist(delay = 400): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      const saved = this.record;
      this.storage.save(saved).then(
        () => this.notifySaved(saved),
        (e: unknown) => void this.notifySaveError(e, saved),
      );
    }, delay);
  }

  lastSaveError = "";
  /** message of the last failed model load ("" after a successful one) */
  lastModelError = "";

  async changeModel(path: string): Promise<void> {
    this.director?.stop();
    this.record = {
      ...this.record,
      model: path,
      scene: { ...this.record.scene, keyframes: [] },
      selected: false,
    };
    this.emit("record");
    this.persist(0);
    await this.loadAssets(path, "");
  }

  async changeHdri(path: string): Promise<void> {
    this.updateRecord({ hdri: path });
    if (!path) return;
    try {
      const tex = await loadHdri(path, () => undefined);
      this.envTexture?.dispose();
      this.envTexture = tex;
      this.scene3d.setEnvironment(tex);
      this.requestRender();
    } catch (e) {
      this.log.error("HDRI failed", e);
    }
  }

  stopAnimation(): void {
    this.director?.stop();
    this.requestRender();
  }

  // ------------------------------------------------------------------ diagnostics

  inspect(): InspectSnapshot {
    const cam = this.scene3d.camera;
    const tgt = this.scene3d.target;
    const d = this.director;
    const kfAnim = this.timeline ? resolveAnimation(this.timeline.keyframes, this.seg) : null;
    return {
      progress: this.progress,
      box: { ...this.box.state },
      camera: { position: cam.position.toArray(), target: tgt.toArray(), aspect: cam.aspect },
      meshes: (this.registry?.entries ?? []).map((e) => {
        const c = e.material?.color;
        const ud = e.mesh.userData as { link?: string; newTab?: boolean };
        return {
          key: e.key,
          name: e.name,
          position: e.mesh.position.toArray(),
          metalness: e.material?.metalness ?? 0,
          roughness: e.material?.roughness ?? 1,
          color: c ? `#${c.getHexString()}` : "#ffffff",
          colorLinear: c ? [c.r, c.g, c.b] : [1, 1, 1],
          link: ud.link ?? "",
          newTab: ud.newTab === true,
          screen: ((): [number, number] => {
            const v = new Vector3();
            e.mesh.geometry.computeBoundingBox();
            e.mesh.geometry.boundingBox?.getCenter(v);
            e.mesh.localToWorld(v).project(cam);
            const { width, height } = this.scene3d.size;
            return [((v.x + 1) / 2) * width, ((1 - v.y) / 2) * height];
          })(),
        };
      }),
      modelRotationY: this.model?.rotation.y ?? 0,
      lighting: this.lighting.preset,
      animation: d?.hasClips ? { ...d.state, enabled: kfAnim?.enabled ?? false } : null,
      orbit: {
        enabled: this.scene3d.orbit?.enabled ?? false,
        enablePan: this.scene3d.orbit?.enablePan ?? false,
      },
      canvas: { width: this.scene3d.canvas.width, height: this.scene3d.canvas.height },
      controlMode: this.controlMode,
      renders: this.renders,
      keyframes: this.record.scene.keyframes.map((k) => k.progress),
      rotateEnabled: this.rotateEnabled,
    };
  }
}
