/**
 * The DOM box in page coordinates: `position:absolute; left:0; top:0` + `translate(x,y) rotate(r)`,
 * explicit width/height and opacity. It owns a shadow root so neither page CSS nor ours leaks.
 *
 *   host (absolute, page space)
 *   └─ #shadow
 *      ├─ .viewport (overflow:hidden, 100%×100%)  ← canvas lives here
 *      └─ .overlay  (loading overlay, editor chrome)
 */
import type { BoxState } from "../types";

const STYLE = `
:host { all: initial; position: absolute; left: 0; top: 0; display: block; box-sizing: border-box;
  transform-origin: 50% 50%; contain: layout style; }
.viewport { position: absolute; inset: 0; overflow: hidden; }
.viewport canvas { position: absolute; left: 0; top: 0; display: block; outline: none; }
.overlay { position: absolute; inset: 0; pointer-events: none; }
`;

export class Box {
  readonly host: HTMLDivElement;
  readonly root: ShadowRoot;
  readonly viewport: HTMLDivElement;
  readonly overlay: HTMLDivElement;
  /** current state; mutate only through apply() */
  readonly state: BoxState = { x: 0, y: 0, width: 0, height: 0, opacity: 1, rotate: 0 };

  constructor(container: HTMLElement, id: string, zIndex: number | null) {
    const doc = container.ownerDocument;
    this.host = doc.createElement("div");
    this.host.dataset.s3dBox = id;
    if (zIndex !== null) this.host.style.zIndex = String(zIndex);
    this.root = this.host.attachShadow({ mode: "open" });
    const style = doc.createElement("style");
    style.textContent = STYLE;
    this.viewport = doc.createElement("div");
    this.viewport.className = "viewport";
    this.overlay = doc.createElement("div");
    this.overlay.className = "overlay";
    this.root.append(style, this.viewport, this.overlay);
    container.appendChild(this.host);
  }

  /** Writes only what changed. Returns true when width/height changed. */
  apply(x: number, y: number, width: number, height: number, opacity: number, rotate: number): boolean {
    const s = this.state;
    const st = this.host.style;
    if (x !== s.x || y !== s.y || rotate !== s.rotate) {
      s.x = x;
      s.y = y;
      s.rotate = rotate;
      st.transform = `translate(${x}px, ${y}px) rotate(${rotate}deg)`;
    }
    if (opacity !== s.opacity) {
      s.opacity = opacity;
      st.opacity = String(opacity);
    }
    if (width !== s.width || height !== s.height) {
      s.width = width;
      s.height = height;
      st.width = `${width}px`;
      st.height = `${height}px`;
      return true;
    }
    return false;
  }

  applyState(b: BoxState): boolean {
    return this.apply(b.x, b.y, b.width, b.height, b.opacity, b.rotate);
  }

  destroy(): void {
    this.host.remove();
  }
}
