/** Selection frame + 8 resize handles, rendered inside the box's shadow root (layout mode only). */
import type { Translate } from "../i18n";
import { HANDLE_DIRS } from "./dragResize";

const STYLE = `
.chrome { position: absolute; inset: 0; pointer-events: none; display: none; }
.chrome[data-visible] { display: block; }
.frame { position: absolute; inset: -1px; border: 1px solid rgb(229 229 229 / .9); box-shadow: 0 0 0 1px rgb(0 0 0 / .4); border-radius: 2px; }
.chrome[data-mode=scene] .frame { border-style: dashed; border-color: rgb(163 163 163 / .8); }
.chrome[data-mode=scene] .h { display: none; }
.h { position: absolute; width: 9px; height: 9px; margin: -5px 0 0 -5px; background: #fafafa; border: 1px solid #171717;
  border-radius: 2px; pointer-events: auto; touch-action: none; }
.h:focus-visible { outline: 2px solid #d4d4d4; outline-offset: 1px; }
.h[data-handle=n],.h[data-handle=s] { cursor: ns-resize } .h[data-handle=e],.h[data-handle=w] { cursor: ew-resize }
.h[data-handle=ne],.h[data-handle=sw] { cursor: nesw-resize } .h[data-handle=nw],.h[data-handle=se] { cursor: nwse-resize }
`;
const POS: Record<string, [string, string]> = {
  n: ["50%", "0"],
  ne: ["100%", "0"],
  e: ["100%", "50%"],
  se: ["100%", "100%"],
  s: ["50%", "100%"],
  sw: ["0", "100%"],
  w: ["0", "50%"],
  nw: ["0", "0"],
};

export class BoxChrome {
  private readonly el: HTMLDivElement;
  private readonly style: HTMLStyleElement;

  constructor(root: ShadowRoot, t: Translate) {
    const doc = root.ownerDocument;
    this.style = doc.createElement("style");
    this.style.textContent = STYLE;
    this.el = doc.createElement("div");
    this.el.className = "chrome";
    const frame = doc.createElement("div");
    frame.className = "frame";
    this.el.append(frame);
    for (const dir of HANDLE_DIRS) {
      const h = doc.createElement("div");
      h.className = "h";
      h.dataset.handle = dir;
      h.setAttribute("role", "button");
      h.setAttribute("aria-label", t("a11y.resize", { dir }));
      const [left, top] = POS[dir] ?? ["0", "0"];
      h.style.left = left;
      h.style.top = top;
      this.el.append(h);
    }
    root.append(this.style, this.el);
  }

  update(visible: boolean, mode: "layout" | "scene"): void {
    this.el.toggleAttribute("data-visible", visible);
    this.el.dataset.mode = mode;
  }

  destroy(): void {
    this.el.remove();
    this.style.remove();
  }
}
