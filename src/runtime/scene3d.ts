/**
 * Renderer, scene, camera and orbit controls of one instance.
 *
 * Box-size animation without per-frame buffer reallocation: the drawing buffer only grows
 * (`ensureCapacity`), the canvas CSS size equals the buffer, the box clips it, and every frame renders
 * into the top-left `w×h` region via viewport + scissor with `aspect = w/h` (see docs/decisions.md).
 * `exact` mode (editor scene mode) sizes the buffer to the box so pointer maths in OrbitControls /
 * TransformControls (which use the canvas rect) stay correct.
 */
import {
  ACESFilmicToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  SRGBColorSpace,
  Scene,
  Vector3,
  WebGLRenderer,
  type Texture,
} from "three";
import type { OrbitControls } from "three/addons/controls/OrbitControls.js";

export class Scene3D {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(45, 1, 0.1, 5000);
  /** created by the editor only (the viewer never orbits, see docs/CHANGES.md #7) */
  orbit: OrbitControls | null = null;
  readonly target = new Vector3();
  private capW = 0;
  private capH = 0;
  private w = 1;
  private h = 1;
  private exact = false;

  constructor(parent: HTMLElement) {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    const r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.outputColorSpace = SRGBColorSpace;
    r.toneMapping = ACESFilmicToneMapping;
    r.toneMappingExposure = 1;
    r.shadowMap.enabled = true;
    r.shadowMap.type = PCFShadowMap;
    r.setClearColor(0x000000, 0);
    r.autoClear = true;
    parent.appendChild(r.domElement);
    this.camera.position.set(0, 0, 5);
  }

  attachOrbit(orbit: OrbitControls): void {
    orbit.enabled = false;
    orbit.enableDamping = true;
    orbit.dampingFactor = 0.05;
    orbit.target = this.target;
    this.orbit = orbit;
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  setEnvironment(tex: Texture | null): void {
    this.scene.environment = tex;
  }

  /** Box size in CSS px. Cheap when nothing changes. */
  setSize(width: number, height: number): void {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    if (w !== this.w || h !== this.h) {
      this.w = w;
      this.h = h;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
    const needW = this.exact ? w : Math.max(this.capW, w);
    const needH = this.exact ? h : Math.max(this.capH, h);
    if (needW !== this.capW || needH !== this.capH) {
      this.capW = needW;
      this.capH = needH;
      this.renderer.setSize(needW, needH);
    }
  }

  setExact(exact: boolean): void {
    if (exact === this.exact) return;
    this.exact = exact;
    const w = this.w;
    const h = this.h;
    this.w = 0;
    this.setSize(w, h);
  }

  /** Re-applies the device pixel ratio (e.g. after moving to another screen). */
  updatePixelRatio(): void {
    const pr = Math.min(window.devicePixelRatio || 1, 2);
    if (pr !== this.renderer.getPixelRatio()) {
      this.renderer.setPixelRatio(pr);
      this.renderer.setSize(this.capW, this.capH);
    }
  }

  get size(): { width: number; height: number } {
    return { width: this.w, height: this.h };
  }

  /** Converts a pointer position in box-local CSS px to normalised device coordinates. */
  toNdc(localX: number, localY: number, out: { x: number; y: number }): void {
    out.x = (localX / this.w) * 2 - 1;
    out.y = -(localY / this.h) * 2 + 1;
  }

  render(): void {
    const r = this.renderer;
    const y = this.capH - this.h;
    r.setViewport(0, y, this.w, this.h);
    r.setScissor(0, y, this.w, this.h);
    r.setScissorTest(true);
    r.render(this.scene, this.camera);
  }

  dispose(): void {
    this.orbit?.dispose();
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
