import type { ElementRecord } from "../types";
import { StorageError, type StorageAdapter } from "./types";
import { fromWire } from "./wire";

/**
 * Read-only adapter for static deployments: records come from an in-memory object or a JSON URL
 * (a wire row, an array of rows, or an `{ [id]: row }` map). Saving is rejected.
 */
export class JsonAdapter implements StorageAdapter {
  private cache: Promise<unknown> | null = null;

  constructor(
    private readonly source: unknown,
    private readonly fetchImpl?: typeof fetch,
  ) {}

  async load(id: string): Promise<ElementRecord | null> {
    const data = await this.data();
    const rows: unknown[] = Array.isArray(data)
      ? data
      : typeof data === "object" && data !== null
        ? "bls_id" in data
          ? [data]
          : Object.values(data)
        : [];
    for (const row of rows) {
      const rec = fromWire(row);
      if (rec?.id === id) return rec;
    }
    return null;
  }

  save(): Promise<ElementRecord> {
    return Promise.reject(new StorageError("JsonAdapter is read-only"));
  }

  private data(): Promise<unknown> {
    if (!this.cache) {
      if (typeof this.source === "string") {
        const f = this.fetchImpl ?? fetch;
        this.cache = f(this.source).then((r) => {
          if (!r.ok) throw new StorageError(`HTTP ${r.status}`);
          return r.json() as Promise<unknown>;
        });
      } else {
        this.cache = Promise.resolve(this.source);
      }
    }
    return this.cache;
  }
}
