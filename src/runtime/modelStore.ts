/**
 * Browser-side file store for uploaded models (IndexedDB). localStorage holds about 5 MB in total, so a
 * model must not live inside the record: the record keeps a short reference instead,
 * `local-model:<id>#name=<file name>`, which the loaders resolve here.
 *
 * Only for sites that keep their records in the browser (LocalStorageAdapter, demos). A model stored here
 * exists only in this browser; real sites pass `uploadModel` and store the file on their server.
 */
const DB = "allinone3d-models";
const STORE = "models";
export const LOCAL_MODEL_PREFIX = "local-model:";

export const isLocalModel = (url: string): boolean => url.startsWith(LOCAL_MODEL_PREFIX);

const idOf = (ref: string): string => ref.slice(LOCAL_MODEL_PREFIX.length).split("#")[0] ?? "";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is not available"));
      return;
    }
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error ?? req.error ?? new Error("IndexedDB failed"));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB aborted (storage full?)"));
    });
  } finally {
    db.close();
  }
}

/** Stores the file and resolves with its reference for the record. */
export async function putLocalModel(file: File): Promise<string> {
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  await run("readwrite", (s) => s.put(file, id));
  return `${LOCAL_MODEL_PREFIX}${id}#name=${encodeURIComponent(file.name)}`;
}

export async function getLocalModel(ref: string): Promise<Blob> {
  const blob = await run<Blob | undefined>(
    "readonly",
    (s) => s.get(idOf(ref)) as IDBRequest<Blob | undefined>,
  );
  if (!blob)
    throw new Error(
      "this model was stored in another browser (or the browser data was cleared). Upload it again.",
    );
  return blob;
}

export async function deleteLocalModel(ref: string): Promise<void> {
  if (!isLocalModel(ref)) return;
  await run("readwrite", (s) => s.delete(idOf(ref)));
}
