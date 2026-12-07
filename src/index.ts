/**
 * Public API.
 *
 *   const el = await mount({ id: "hero", model: "/m.glb", hdri: "/env.hdr", storage: new HttpAdapter("/database3d.php") });
 *   el.destroy();
 */
import { Instance, type InspectSnapshot, type MountOptions } from "./instance";
import { LocalStorageAdapter } from "./storage/localStorageAdapter";

export { HttpAdapter, type HttpAdapterOptions } from "./storage/httpAdapter";
export { JsonAdapter } from "./storage/jsonAdapter";
export { LocalStorageAdapter } from "./storage/localStorageAdapter";
export { StorageError, type StorageAdapter } from "./storage/types";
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
}

export async function mount(options: MountOptions): Promise<AllInOne3D> {
  const mode = options.mode ?? "viewer";
  if (mode === "editor" && !__S3D_EDITOR__) {
    throw new Error(
      "allinone3d: mode 'editor' is not available in the classic <script> (IIFE) build. Use the ES module build (allinone3d.js) to load the editor.",
    );
  }
  const instance = new Instance(options, options.storage ?? new LocalStorageAdapter());
  let detachEditor: (() => void) | null = null;
  if (mode === "editor" && __S3D_EDITOR__) {
    const { attachEditor } = await import("./editor/index");
    detachEditor = attachEditor(instance);
  }
  return {
    id: instance.id,
    mode,
    ready: instance.ready,
    refresh: () => instance.rebuild(),
    inspect: () => instance.inspect(),
    destroy: () => {
      detachEditor?.();
      instance.destroy();
    },
  };
}
