/**
 * New models by drag & drop and by paste, anywhere on the page while the editor is open:
 *   - files, several files or whole folders (folders keep their relative paths, so a dropped model folder
 *     brings its scene.bin and textures/ with it)
 *   - a link (dragged from another tab, or pasted with Ctrl+V)
 * The model goes to the element under the pointer, else to the selected element.
 */
import type { EditorController } from "./controller";
import type { EditorStore } from "./store";

const MODEL_LINK = /^(https?:\/\/|\/|\.{1,2}\/)\S+$/i;
const MODEL_EXT = /\.(glb|gltf|obj|zip)(\?|#|$)/i;

/** A pasted / dropped text that should be treated as a model link. */
export function modelLinkFrom(text: string): string | null {
  const v = text
    .trim()
    .split(/\r?\n/)
    .find((l) => l && !l.startsWith("#"));
  if (!v) return null;
  const clean = v.trim().replace(/^["'<]+|["'>]+$/g, "");
  if (/^https?:\/\//i.test(clean)) return clean; // any http(s) link: the loader recognises the content
  if (MODEL_LINK.test(clean) && MODEL_EXT.test(clean)) return clean;
  if (/^[a-z]:[\\/]/i.test(clean) || /^file:/i.test(clean)) return clean; // reported as a local path
  return null;
}

const withPath = (file: File, path: string): File => {
  Object.defineProperty(file, "webkitRelativePath", { value: path.replace(/^\/+/, ""), configurable: true });
  return file;
};

function readAll(dir: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = dir.createReader();
  const out: FileSystemEntry[] = [];
  return new Promise((resolve, reject) => {
    const next = () =>
      reader.readEntries((batch) => {
        if (!batch.length) resolve(out);
        else {
          out.push(...batch);
          next(); // readEntries returns at most 100 entries per call
        }
      }, reject);
    next();
  });
}

async function walk(entry: FileSystemEntry, out: File[]): Promise<void> {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) =>
      (entry as FileSystemFileEntry).file(resolve, reject),
    );
    out.push(withPath(file, entry.fullPath));
  } else if (entry.isDirectory) {
    for (const child of await readAll(entry as FileSystemDirectoryEntry)) await walk(child, out);
  }
}

/**
 * Files of a drop, folders expanded (`folder`: a folder was among them). Entries must be taken
 * synchronously inside the event.
 */
function dropFiles(dt: DataTransfer): () => Promise<{ files: File[]; folder: boolean }> {
  const entries = [...dt.items]
    .filter((i) => i.kind === "file")
    .map((i) => (typeof i.webkitGetAsEntry === "function" ? i.webkitGetAsEntry() : null));
  const plain = [...dt.files];
  return async () => {
    const real = entries.filter((e): e is FileSystemEntry => e !== null);
    if (real.length && real.length === entries.length) {
      const out: File[] = [];
      for (const e of real) await walk(e, out);
      return { files: out, folder: real.some((e) => e.isDirectory) };
    }
    return { files: plain, folder: false };
  };
}

const hasModelData = (dt: DataTransfer | null): boolean =>
  !!dt && [...dt.types].some((t) => t === "Files" || t === "text/uri-list" || t === "text/plain");

/** The element under the event (its box host), else the selected one. */
function targetOf(store: EditorStore, e: Event): EditorController | null {
  for (const n of e.composedPath()) {
    if (n instanceof HTMLElement && n.dataset.s3dBox !== undefined) {
      const hit = store.controllers.find((c) => c.instance.box.host === n);
      if (hit) return hit;
    }
  }
  return store.selected ?? store.controllers[0] ?? null;
}

const isTextField = (e: Event): boolean => {
  const el = e.composedPath()[0];
  return (
    el instanceof HTMLElement &&
    (el.isContentEditable ||
      el instanceof HTMLTextAreaElement ||
      (el instanceof HTMLInputElement &&
        !["button", "checkbox", "radio", "range", "file", "color"].includes(el.type)))
  );
};

/** Installs the listeners on the document; returns a function that removes them. */
export function installDropPaste(doc: Document, store: EditorStore): () => void {
  const abort = new AbortController();
  const signal = abort.signal;
  let depth = 0;
  const show = (c: EditorController | null) => {
    const id = c?.id ?? null;
    if (store.dropTarget !== id) {
      store.dropTarget = id;
      store.notify();
    }
  };
  const hide = () => {
    depth = 0;
    show(null);
  };

  doc.addEventListener(
    "dragenter",
    (e) => {
      if (!hasModelData(e.dataTransfer)) return;
      depth++;
      show(targetOf(store, e));
    },
    { signal },
  );
  doc.addEventListener(
    "dragover",
    (e) => {
      if (!hasModelData(e.dataTransfer)) return;
      e.preventDefault(); // allow dropping
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
      show(targetOf(store, e));
    },
    { signal },
  );
  doc.addEventListener(
    "dragleave",
    () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) show(null);
    },
    { signal },
  );
  doc.addEventListener(
    "drop",
    (e) => {
      const dt = e.dataTransfer;
      if (!hasModelData(dt) || !dt) return;
      e.preventDefault(); // never let the browser navigate to the dropped file
      const target = targetOf(store, e);
      hide();
      if (!target) return;
      const getFiles = dropFiles(dt);
      const text = dt.getData("text/uri-list") || dt.getData("text/plain");
      void (async () => {
        const { files, folder } = await getFiles();
        if (files.length) await target.uploadModel(files, { folder });
        else {
          const link = modelLinkFrom(text);
          if (link) await target.setModelUrl(link);
        }
      })();
    },
    { signal },
  );
  doc.addEventListener("dragend", hide, { signal });

  doc.addEventListener(
    "paste",
    (e) => {
      if (isTextField(e)) return; // typing a URL into a field stays a normal paste
      const dt = e.clipboardData;
      if (!dt) return;
      const target = store.selected ?? store.controllers[0];
      if (!target) return;
      const files = [...dt.files];
      if (files.length) {
        e.preventDefault();
        void target.uploadModel(files);
        return;
      }
      const link = modelLinkFrom(dt.getData("text/uri-list") || dt.getData("text/plain"));
      if (link) {
        e.preventDefault();
        void target.setModelUrl(link);
      }
    },
    { signal },
  );
  return () => abort.abort();
}
