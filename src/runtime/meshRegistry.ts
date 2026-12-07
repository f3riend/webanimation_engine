/**
 * Stable mesh identity, built once per model load.
 * Key = `<mesh traversal index>:<name path from the model root>` (unnamed nodes → "~"),
 * e.g. `1:Scene/Truck/wheel`. Independent of Object3D.id (load-order dependent).
 */
import type { Color, Material, Mesh, Object3D } from "three";
import type { MeshState } from "../types";

/** The material properties keyframes drive (present on MeshStandardMaterial; optional elsewhere). */
export interface ControllableMaterial extends Material {
  color?: Color;
  metalness?: number;
  roughness?: number;
}

export interface MeshEntry {
  readonly key: string;
  readonly name: string;
  readonly mesh: Mesh;
  /** the per-mesh (cloned) material driven by keyframes; null when the mesh has none with a colour */
  readonly material: ControllableMaterial | null;
  /** state at load time (used when a keyframe has no entry for this mesh) */
  readonly base: MeshState;
}

export interface MeshRegistry {
  readonly entries: readonly MeshEntry[];
  readonly keys: readonly string[];
  readonly meshes: readonly Mesh[];
  readonly byKey: ReadonlyMap<string, MeshEntry>;
  /** reverse lookup for raycast hits */
  readonly byMesh: ReadonlyMap<Object3D, MeshEntry>;
  readonly base: Readonly<Record<string, MeshState>>;
}

export function meshPath(root: Object3D, mesh: Object3D): string {
  const names: string[] = [];
  for (let o: Object3D | null = mesh; o && o !== root; o = o.parent) names.push(o.name || "~");
  return names.reverse().join("/");
}

const isMesh = (o: Object3D): o is Mesh => (o as Partial<Mesh>).isMesh === true;

export function buildMeshRegistry(root: Object3D): MeshRegistry {
  const entries: MeshEntry[] = [];
  root.traverse((o) => {
    if (!isMesh(o)) return;
    // clone materials once so per-mesh edits cannot leak through shared materials
    const current: Material | Material[] = o.material;
    const clones = (Array.isArray(current) ? current : [current]).map((m) => m.clone());
    o.material = Array.isArray(current) ? clones : (clones[0] ?? current);
    o.castShadow = true;
    o.receiveShadow = true;
    const material: ControllableMaterial | null = clones[0] ?? null;
    const base: MeshState = {
      position: { x: o.position.x, y: o.position.y, z: o.position.z },
      metalness: material?.metalness ?? 0,
      roughness: material?.roughness ?? 1,
      color: material?.color ? `#${material.color.getHexString()}` : "#ffffff",
      link: "",
      newTab: false,
    };
    entries.push({ key: `${entries.length}:${meshPath(root, o)}`, name: o.name, mesh: o, material, base });
  });
  return {
    entries,
    keys: entries.map((e) => e.key),
    meshes: entries.map((e) => e.mesh),
    byKey: new Map(entries.map((e) => [e.key, e])),
    byMesh: new Map(entries.map((e) => [e.mesh, e])),
    base: Object.fromEntries(entries.map((e) => [e.key, e.base])),
  };
}
