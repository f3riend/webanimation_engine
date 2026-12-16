/**
 * Public API.
 *
 *   const el = await mount({
 *     id: "hero",
 *     mode: "editor",
 *     data: savedJson,                          // from your own database (or null for a new scene)
 *     onSave: (json) => fetch("/api/hero", { method: "POST", body: JSON.stringify(json) }),
 *   });
 *   el.getData();                                // current data, same format as onSave receives
 *   el.on("change", (json) => …);
 *   el.destroy();
 */
import { Instance, type InspectSnapshot, type MountOptions } from "./instance";
import { parseSceneData, type SceneData } from "./sceneData";
import { CallbackAdapter } from "./storage/callbackAdapter";
import { LocalStorageAdapter } from "./storage/localStorageAdapter";
import type { StorageAdapter } from "./storage/types";
import { toWire, type WireRow } from "./storage/wire";
import type { ElementRecord } from "./types";

export { DATA_VERSION, parseSceneData, toSceneData, type SceneData } from "./sceneData";
export { fileToModelDataUrl } from "./modelDataUrl";
export { JsonAdapter } from "./storage/jsonAdapter";
export { LocalStorageAdapter } from "./storage/localStorageAdapter";
export { StorageError, type StorageAdapter } from "./storage/types";
/** @deprecated legacy PHP backend (bls_id, points, …); use `data` + `onSave` instead */
export { HttpAdapter, type HttpAdapterOptions } from "./storage/httpAdapter";
/** @deprecated legacy PHP backend row format; use `SceneData` / `parseSceneData` instead */
export { fromWire, toWire, type WireRow } from "./storage/wire";
export type { DecoderPaths } from "./runtime/loaders";
export type { AssetOption, InspectSnapshot, MountOptions } from "./instance";
export type * from "./types";

declare const __S3D_EDITOR__: boolean;

export interface AllInOne3D {
  readonly id: string;
  readonly mode: "viewer" | "editor";
  /** resolves when the record, model and HDRI are loaded (or failed) */
  readonly ready: Promise<void>;
  /** re-measure after the page layout changed */
  refresh(): void;
  /** current state, for diagnostics and tests (allocates; do not call per frame) */
  inspect(): InspectSnapshot;
  /** releases listeners, ScrollTrigger, GSAP, WebGL context and DOM */
  destroy(): void;
  /** The element's current data (a copy) in the public JSON format, the same `onSave` receives. */
  getData(): SceneData;
  /**
   * Saves immediately (instead of waiting for the debounce): calls `onSave`, or the storage adapter.
   * Rejects when saving failed.
   */
  save(): Promise<ElementRecord>;
  /**
   * Subscribes to data changes; returns an unsubscribe function.
   *   "change": any edit (not debounced) · "save": saved · "saveError": saving failed
   */
  on(event: "change" | "save" | "saveError", fn: (data: SceneData) => void): () => void;
  /** @deprecated internal record shape; use `getData()` */
  getRecord(): ElementRecord;
  /** @deprecated legacy PHP backend columns (`bls_id`, `points`, …); use `getData()` */
  getRow(): WireRow;
}

export async function mount(options: MountOptions): Promise<AllInOne3D> {
  const mode = options.mode ?? "viewer";
  if (mode === "editor" && !__S3D_EDITOR__) {
    throw new Error(
      "allinone3d: mode 'editor' is not available in the classic <script> (IIFE) build. Use the ES module build (allinone3d.js) to load the editor.",
    );
  }
  // data / onSave without a storage adapter: the site keeps the JSON itself (the recommended setup);
  // nothing at all: records stay in this browser's localStorage (trying things out)
  const callbacks = options.data !== undefined || options.onSave !== undefined;
  const storage: StorageAdapter =
    options.storage ??
    (callbacks ? new CallbackAdapter(options.data, options.onSave) : new LocalStorageAdapter());
  const instance = new Instance(options, storage);
  if (options.data !== undefined && options.data !== null && !parseSceneData(options.data, instance.id))
    instance.log.warn("`data` is not allinone3d scene data; starting with an empty scene", options.data);
  let detachEditor: (() => void) | null = null;
  const handle: AllInOne3D = {
    id: instance.id,
    mode,
    ready: instance.ready,
    refresh: () => instance.rebuild(),
    inspect: () => instance.inspect(),
    getData: () => instance.getData(),
    // the deprecated members still have to be provided
    // eslint-disable-next-line @typescript-eslint/no-deprecated
    getRecord: () => instance.getRecord(),
    // eslint-disable-next-line @typescript-eslint/no-deprecated
    getRow: () => toWire(instance.record),
    save: () => instance.saveNow(),
    on: (event, fn) => {
      const internal = event === "change" ? "record" : event === "save" ? "saved" : "saveError";
      return instance.on(internal, () => fn(instance.getData()));
    },
    destroy: () => {
      detachEditor?.();
      detachEditor = null;
      instance.destroy();
    },
  };
  if (mode === "editor" && __S3D_EDITOR__) {
    const { attachEditor } = await import("./editor/index");
    // "remove element" (layers panel): delete the record first, so a storage error keeps the element
    detachEditor = attachEditor(instance, async () => {
      instance.cancelPendingSave();
      try {
        await storage.remove?.(instance.id);
      } catch (e) {
        instance.persist(0); // keep the edits that were waiting to be saved
        throw e;
      }
      handle.destroy();
      options.onRemoveElement?.(instance.id);
    });
  }
  return handle;
}
