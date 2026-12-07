/**
 * Backend wire format (unchanged table columns):
 *   bls_id, site_no, baslik, selected, points (opaque JSON string), path, hdriPath
 * `points` now carries the whole SceneDocument.
 */
import { parseScene } from "../schema";
import { emptyScene, type ElementRecord } from "../types";

export type WireRow = Record<
  "bls_id" | "site_no" | "baslik" | "selected" | "points" | "path" | "hdriPath",
  string
>;

export function toWire(r: ElementRecord): WireRow {
  return {
    bls_id: r.id,
    site_no: r.siteNo,
    baslik: r.title ?? "",
    selected: r.selected ? "1" : "0",
    points: JSON.stringify(r.scene),
    path: r.model,
    hdriPath: r.hdri,
  };
}

const s = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

/** Accepts an object or a one-element array (both occur in backend responses). */
export function fromWire(input: unknown): ElementRecord | null {
  const row: unknown = Array.isArray(input) ? input[0] : input;
  if (typeof row !== "object" || row === null) return null;
  const o = row as Record<string, unknown>;
  const id = s(o.bls_id);
  if (!id) return null;
  const sel = o.selected;
  return {
    id,
    siteNo: s(o.site_no),
    title: s(o.baslik) || null,
    selected: sel === true || sel === 1 || sel === "1" || sel === "true",
    model: s(o.path),
    hdri: s(o.hdriPath),
    scene: parseScene(o.points) ?? emptyScene(),
  };
}
