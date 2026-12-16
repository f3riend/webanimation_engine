/**
 * Pointer interaction on the canvas:
 * - rotate-and-release: horizontal drag rotates the model around Y; on release it eases back to the
 *   original angle in 500 ms (power2.out). Viewer: left button / one finger. Editor layout mode: right button.
 * - click: viewer → open the mesh link; editor scene mode → select the mesh.
 */
import { safeLink } from "./safeLink";
import { Raycaster, Vector2, type Object3D } from "three";
import type { MeshEntry, MeshRegistry } from "./meshRegistry";
import type { Scene3D } from "./scene3d";

export type ControlMode = "viewer" | "layout" | "scene";

export interface InteractionHost {
  readonly scene3d: Scene3D;
  readonly registry: MeshRegistry | null;
  readonly model: Object3D | null;
  readonly controlMode: ControlMode;
  readonly rotateEnabled: boolean;
  requestRender(): void;
  onMeshPick?(entry: MeshEntry | null): void;
}

const RELEASE_MS = 500;
const CLICK_SLOP_PX = 4;

export class Interaction {
  private readonly raycaster = new Raycaster();
  private readonly ndc = new Vector2();
  private pointerId = -1;
  private lastX = 0;
  private travel = 0;
  private startAngle = 0;
  private speed = 0.01;
  private releaseFrom = 0;
  private releaseStart = -1;
  private suppressClick = false;

  constructor(
    private readonly host: InteractionHost,
    signal: AbortSignal,
  ) {
    const c = host.scene3d.canvas;
    c.addEventListener("pointerdown", this.onDown, { signal });
    c.addEventListener("pointermove", this.onMove, { signal });
    c.addEventListener("pointerup", this.onUp, { signal });
    c.addEventListener("pointercancel", this.onUp, { signal });
    c.addEventListener("click", this.onClick, { signal });
    c.addEventListener("contextmenu", this.onContextMenu, { signal });
  }

  /** Called every frame while active. Returns true while the release easing runs. */
  update(now: number): boolean {
    if (this.releaseStart < 0) return false;
    const model = this.host.model;
    const t = Math.min(1, (now - this.releaseStart) / RELEASE_MS);
    const e = 1 - (1 - t) * (1 - t); // power2.out
    if (model) model.rotation.y = this.releaseFrom + (this.startAngle - this.releaseFrom) * e;
    if (t >= 1) this.releaseStart = -1;
    return true;
  }

  get active(): boolean {
    return this.pointerId >= 0 || this.releaseStart >= 0;
  }

  private rotateButton(e: PointerEvent): boolean {
    const mode = this.host.controlMode;
    if (!this.host.rotateEnabled || !this.host.model || mode === "scene") return false;
    if (mode === "viewer") return e.button === 0 && e.isPrimary;
    return e.pointerType === "mouse" && e.button === 2;
  }

  private readonly onDown = (e: PointerEvent): void => {
    this.travel = 0;
    this.suppressClick = false;
    if (this.pointerId >= 0 || !this.rotateButton(e)) return;
    const model = this.host.model;
    if (!model) return;
    // keep the box drag (editor) and OrbitControls away from this gesture
    e.stopPropagation();
    if (e.pointerType === "mouse") e.preventDefault();
    this.pointerId = e.pointerId;
    this.host.scene3d.canvas.setPointerCapture(e.pointerId);
    this.lastX = e.clientX;
    if (this.releaseStart >= 0) this.releaseStart = -1;
    else this.startAngle = model.rotation.y;
    this.speed = e.pointerType === "touch" ? 0.005 : 0.01;
  };

  private readonly onMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.pointerId) return;
    const dx = e.clientX - this.lastX;
    this.lastX = e.clientX;
    this.travel += Math.abs(dx);
    const model = this.host.model;
    if (model) model.rotation.y += dx * this.speed;
    this.host.requestRender();
  };

  private readonly onUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.pointerId) return;
    this.pointerId = -1;
    this.suppressClick = this.travel > CLICK_SLOP_PX;
    const model = this.host.model;
    if (model) {
      this.releaseFrom = model.rotation.y;
      this.releaseStart = performance.now();
    }
    this.host.requestRender();
  };

  private readonly onContextMenu = (e: Event): void => {
    if (this.host.rotateEnabled && this.host.controlMode !== "scene") e.preventDefault();
  };

  private readonly onClick = (e: MouseEvent): void => {
    if (this.suppressClick) {
      this.suppressClick = false;
      return;
    }
    const mode = this.host.controlMode;
    if (mode === "layout") return;
    const entry = this.pick(e.offsetX, e.offsetY);
    if (mode === "scene") {
      this.host.onMeshPick?.(entry);
      return;
    }
    // checked again at the moment of opening: userData may have been set by code other than parseScene
    const link = safeLink(entry?.mesh.userData.link);
    if (!link) return;
    if (entry?.mesh.userData.newTab === true) window.open(link, "_blank", "noopener");
    else window.location.assign(link);
  };

  pick(localX: number, localY: number): MeshEntry | null {
    const reg = this.host.registry;
    if (!reg) return null;
    this.host.scene3d.toNdc(localX, localY, this.ndc);
    this.raycaster.setFromCamera(this.ndc, this.host.scene3d.camera);
    const hit = this.raycaster.intersectObjects([...reg.meshes], false)[0];
    return hit ? (reg.byMesh.get(hit.object) ?? null) : null;
  }
}
