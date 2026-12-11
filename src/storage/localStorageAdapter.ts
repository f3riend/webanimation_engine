import type { ElementRecord } from "../types";
import { StorageError, type StorageAdapter } from "./types";
import { fromWire, toWire } from "./wire";

/** Stores records in localStorage (wire format, one key per element). For demos and local editing. */
export class LocalStorageAdapter implements StorageAdapter {
  constructor(
    private readonly prefix = "allinone3d:",
    private readonly storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null = safeLocalStorage(),
  ) {}

  load(id: string): Promise<ElementRecord | null> {
    try {
      const raw = this.storage?.getItem(this.prefix + id);
      return Promise.resolve(raw ? fromWire(JSON.parse(raw) as unknown) : null);
    } catch {
      return Promise.resolve(null);
    }
  }

  save(record: ElementRecord): Promise<ElementRecord> {
    if (!this.storage) return Promise.reject(new StorageError("localStorage is not available"));
    try {
      this.storage.setItem(this.prefix + record.id, JSON.stringify(toWire(record)));
      return Promise.resolve(record);
    } catch (e) {
      return Promise.reject(new StorageError(e instanceof Error ? e.message : "localStorage write failed"));
    }
  }

  remove(id: string): Promise<void> {
    try {
      this.storage?.removeItem(this.prefix + id);
      return Promise.resolve();
    } catch (e) {
      return Promise.reject(new StorageError(e instanceof Error ? e.message : "localStorage remove failed"));
    }
  }
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
