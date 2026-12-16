/**
 * Public API.
 *
 *   const el = await mount({ id: "hero", model: "/m.glb", hdri: "/env.hdr", storage: new HttpAdapter("/database3d.php") });
 *   el.getRecord();                 // current data, e.g. to keep in a variable
 *   el.on("change", (record, row) => …); // row = backend columns (bls_id, points, path, …)
 *   el.destroy();
 */
import { Instance, type InspectSnapshot, type MountOptions } from "./instance";
import { LocalStorageAdapter } from "./storage/localStorageAdapter";
import { toWire, type WireRow } from "./storage/wire";
import type { ElementRecord } from "./types";

export { HttpAdapter, type HttpAdapterOptions } from "./storage/httpAdapter";
export { JsonAdapter } from "./storage/jsonAdapter";
export { fileToModelDataUrl } from "./modelDataUrl";
export { LocalStorageAdapter } from "./storage/localStorageAdapter";
export { StorageError, type StorageAdapter } from "./storage/types";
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
  /**
   * The element's current data (a copy): model, HDRI and the whole scene (keyframes). Assign it to a
   * variable, send it to your own API, or store it with `JSON.stringify(record)`.
   */
  getRecord(): ElementRecord;
  /**
   * The same data as flat backend columns, all strings — exactly what `HttpAdapter` POSTs:
   * `{ bls_id, site_no, baslik, selected, points, path, hdriPath }` (`points` is a JSON string).
   */
  getRow(): WireRow;
  /** Saves immediately through the storage adapter (instead of waiting for the debounce). */
  save(): Promise<ElementRecord>;
  /**
   * Subscribes to data changes; returns an unsubscribe function.
   *   "change": any edit (not debounced) · "save": stored by the adapter · "saveError": storing failed
   */
  on(event: "change" | "save" | "saveError", fn: (record: ElementRecord, row: WireRow) => void): () => void;
}

export async function mount(options: MountOptions): Promise<AllInOne3D> {
  const mode = options.mode ?? "viewer";
  if (mode === "editor" && !__S3D_EDITOR__) {
    throw new Error(
      "allinone3d: mode 'editor' is not available in the classic <script> (IIFE) build. Use the ES module build (allinone3d.js) to load the editor.",
    );
  }
  const storage = options.storage ?? new LocalStorageAdapter();
  const instance = new Instance(options, storage);
  let detachEditor: (() => void) | null = null;
  const handle: AllInOne3D = {
    id: instance.id,
    mode,
    ready: instance.ready,
    refresh: () => instance.rebuild(),
    inspect: () => instance.inspect(),
    getRecord: () => instance.getRecord(),
    getRow: () => toWire(instance.record),
    save: () => instance.saveNow(),
    on: (event, fn) => {
      const internal = event === "change" ? "record" : event === "save" ? "saved" : "saveError";
      return instance.on(internal, () => {
        const r = instance.getRecord();
        fn(r, toWire(r));
      });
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
