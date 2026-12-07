/**
 * Box move / 8-direction resize with Pointer Events + setPointerCapture (see docs/decisions.md for why
 * not interact.js). Listens in the capture phase on the box host and stops propagation, so the drag
 * never reaches OrbitControls / the canvas.
 */
import type { BoxState } from "../types";

export type HandleDir = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";
export const HANDLE_DIRS: readonly HandleDir[] = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];
export const MIN_BOX_SIZE = 40;

/**
 * Pure geometry: new box for a move or resize by (dx, dy) page px. Resizing works in the box's rotated
 * frame and keeps the opposite edge/corner fixed on the page.
 */
export function dragBox(
  start: BoxState,
  kind: "move" | HandleDir,
  dx: number,
  dy: number,
  min = MIN_BOX_SIZE,
): BoxState {
  if (kind === "move") return { ...start, x: start.x + dx, y: start.y + dy };
  const a = (start.rotate * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  // page delta → box-local delta
  const lx = dx * cos + dy * sin;
  const ly = -dx * sin + dy * cos;
  const sx = kind.includes("e") ? 1 : kind.includes("w") ? -1 : 0;
  const sy = kind.includes("s") ? 1 : kind.includes("n") ? -1 : 0;
  const w = Math.max(min, start.width + sx * lx);
  const h = Math.max(min, start.height + sy * ly);
  // anchor = the opposite side, in local coordinates relative to the centre
  const ax0 = (-sx * start.width) / 2;
  const ay0 = (-sy * start.height) / 2;
  const ax1 = (-sx * w) / 2;
  const ay1 = (-sy * h) / 2;
  const rot = (x: number, y: number): [number, number] => [x * cos - y * sin, x * sin + y * cos];
  const [p0x, p0y] = rot(ax0, ay0);
  const [p1x, p1y] = rot(ax1, ay1);
  const cx = start.x + start.width / 2 + p0x - p1x;
  const cy = start.y + start.height / 2 + p0y - p1y;
  return { ...start, width: w, height: h, x: cx - w / 2, y: cy - h / 2 };
}

export interface DragResizeOptions {
  enabled: () => boolean;
  getBox: () => BoxState;
  onStart: () => void;
  onMove: (box: BoxState) => void;
  onEnd: (box: BoxState, changed: boolean) => void;
}

export function attachDragResize(host: HTMLElement, opts: DragResizeOptions, signal: AbortSignal): void {
  let drag: {
    id: number;
    kind: "move" | HandleDir;
    x: number;
    y: number;
    start: BoxState;
    last: BoxState;
  } | null = null;

  host.addEventListener(
    "pointerdown",
    (e) => {
      if (drag || e.button !== 0 || !opts.enabled()) return;
      const target = e.composedPath()[0] as HTMLElement | undefined;
      const handle = target?.dataset.handle as HandleDir | undefined;
      e.stopPropagation();
      e.preventDefault();
      host.setPointerCapture(e.pointerId);
      const start = { ...opts.getBox() };
      drag = { id: e.pointerId, kind: handle ?? "move", x: e.pageX, y: e.pageY, start, last: start };
      opts.onStart();
    },
    { capture: true, signal },
  );
  host.addEventListener(
    "pointermove",
    (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      e.stopPropagation();
      drag.last = dragBox(drag.start, drag.kind, e.pageX - drag.x, e.pageY - drag.y);
      opts.onMove(drag.last);
    },
    { capture: true, signal },
  );
  const end = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    e.stopPropagation();
    const d = drag;
    drag = null;
    const changed =
      d.last.x !== d.start.x ||
      d.last.y !== d.start.y ||
      d.last.width !== d.start.width ||
      d.last.height !== d.start.height;
    opts.onEnd(d.last, changed);
  };
  host.addEventListener("pointerup", end, { capture: true, signal });
  host.addEventListener("pointercancel", end, { capture: true, signal });
}
