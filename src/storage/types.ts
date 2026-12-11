import type { ElementRecord } from "../types";

/** Persistence for element records. Implementations must not throw synchronously. */
export interface StorageAdapter {
  /** Resolves null when the record does not exist. */
  load(id: string): Promise<ElementRecord | null>;
  /** Creates or replaces the record and resolves with the stored version. */
  save(record: ElementRecord): Promise<ElementRecord>;
  /**
   * Deletes the record (editor: "remove element" in the layers panel). Optional: when an adapter does not
   * implement it, the element is only removed from the page.
   */
  remove?(id: string): Promise<void>;
}

export class StorageError extends Error {
  override name = "StorageError";
}
