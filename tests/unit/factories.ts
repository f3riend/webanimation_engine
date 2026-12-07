import { SCHEMA_VERSION, type Keyframe, type MeshState, type SceneDocument } from "../../src/types";

export function mesh(over: Partial<MeshState> = {}): MeshState {
  return {
    position: { x: 0, y: 0, z: 0 },
    metalness: 0,
    roughness: 1,
    color: "#ffffff",
    link: "",
    newTab: false,
    ...over,
  };
}

export function kf(progress: number, over: Partial<Keyframe> = {}): Keyframe {
  return {
    progress,
    box: { x: 0, y: 0, width: 100, height: 100, opacity: 1, rotate: 0 },
    camera: { position: { x: 0, y: 0, z: 5 }, target: { x: 0, y: 0, z: 0 } },
    meshes: { "0:a": mesh() },
    lighting: "studio",
    animation: { enabled: true, index: 0, speed: 1, loop: true, time: 0 },
    ...over,
  };
}

export function scene(keyframes: Keyframe[]): SceneDocument {
  return { version: SCHEMA_VERSION, options: { rotateEnabled: true }, keyframes };
}
