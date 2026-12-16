import { parseSceneData, toSceneData, type SceneData } from "../sceneData";
import type { ElementRecord } from "../types";
import type { StorageAdapter } from "./types";

/**
 * Storage for `mount({ data, onSave })`: the site keeps the JSON wherever it likes. Loading returns the
 * `data` the page passed in; saving IS calling `onSave` with the public format and waiting for it, so a
 * rejected promise (or a thrown error) shows up in the editor as a failed save.
 */
export class CallbackAdapter implements StorageAdapter {
  constructor(
    private readonly data: unknown,
    private readonly onSave: ((data: SceneData) => unknown) | undefined,
  ) {}

  load(id: string): Promise<ElementRecord | null> {
    return Promise.resolve(
      this.data === null || this.data === undefined ? null : parseSceneData(this.data, id),
    );
  }

  async save(record: ElementRecord): Promise<ElementRecord> {
    await this.onSave?.(toSceneData(record));
    return record;
  }
}
