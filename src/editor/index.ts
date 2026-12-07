import type { Instance } from "../instance";

/** Attaches the editor UI to an instance. Returns a detach function. */
export function attachEditor(instance: Instance): () => void {
  instance.setControlMode("layout");
  return () => undefined;
}
