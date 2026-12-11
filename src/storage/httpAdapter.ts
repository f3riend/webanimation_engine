import type { ElementRecord } from "../types";
import { StorageError, type StorageAdapter } from "./types";
import { fromWire, toWire } from "./wire";

export interface HttpAdapterOptions {
  /** extra request headers (e.g. a CSRF token) */
  headers?: Record<string, string>;
  credentials?: RequestCredentials;
  fetch?: typeof fetch;
}

/**
 * Talks to the existing PHP endpoint: POST, `application/x-www-form-urlencoded`,
 * `action=cell|add|update|delete` + the wire columns (see wire.ts).
 * `save` sends `update`; when the record was never stored (load returned null) it sends `add`.
 */
export class HttpAdapter implements StorageAdapter {
  private readonly known = new Set<string>();

  constructor(
    private readonly endpoint: string,
    private readonly options: HttpAdapterOptions = {},
  ) {}

  async load(id: string): Promise<ElementRecord | null> {
    const data = await this.post({ action: "cell", bls_id: id });
    const rec = fromWire(data);
    if (rec) this.known.add(rec.id);
    return rec;
  }

  async save(record: ElementRecord): Promise<ElementRecord> {
    const action = this.known.has(record.id) ? "update" : "add";
    const data = await this.post({ action, ...toWire(record) });
    this.known.add(record.id);
    return fromWire(data) ?? record;
  }

  /** `action=delete&bls_id=…`. The endpoint must implement it (any 2xx response counts as success). */
  async remove(id: string): Promise<void> {
    await this.post({ action: "delete", bls_id: id });
    this.known.delete(id);
  }

  private async post(fields: Record<string, string>): Promise<unknown> {
    const doFetch = this.options.fetch ?? fetch;
    let res: Response;
    try {
      res = await doFetch(this.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", ...this.options.headers },
        body: new URLSearchParams(fields).toString(),
        credentials: this.options.credentials ?? "same-origin",
      });
    } catch (e) {
      throw new StorageError(`network error: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (!res.ok) throw new StorageError(`HTTP ${res.status}`);
    const text = await res.text();
    if (!text.trim()) return null;
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new StorageError("invalid JSON response");
    }
  }
}
