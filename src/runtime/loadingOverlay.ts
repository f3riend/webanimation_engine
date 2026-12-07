/** The single loading overlay (model + HDRI), rendered into the box's shadow root. */
import type { Translate } from "../i18n";

const STYLE = `
.s3d-loading { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center;
  justify-content: center; gap: 10px; background: rgb(10 10 10 / .55); color: #e5e5e5;
  font: 500 13px/1.4 ui-sans-serif, system-ui, sans-serif; transition: opacity .3s ease; pointer-events: none; }
.s3d-loading[data-state=error] { color: #fca5a5; }
.s3d-loading .bar { width: min(80%, 240px); height: 4px; border-radius: 2px; background: rgb(255 255 255 / .15); overflow: hidden; }
.s3d-loading .fill { height: 100%; width: 0; background: #e5e5e5; transition: width .2s ease-out; }
.s3d-loading[data-state=error] .fill { background: #ef4444; width: 100%; }
`;

export class LoadingOverlay {
  private readonly el: HTMLDivElement;
  private readonly text: HTMLDivElement;
  private readonly fill: HTMLDivElement;
  private readonly fractions = new Map<string, number | null>();

  constructor(
    parent: HTMLElement,
    private readonly t: Translate,
  ) {
    const doc = parent.ownerDocument;
    const style = doc.createElement("style");
    style.textContent = STYLE;
    this.el = doc.createElement("div");
    this.el.className = "s3d-loading";
    this.el.setAttribute("role", "progressbar");
    this.el.setAttribute("aria-valuemin", "0");
    this.el.setAttribute("aria-valuemax", "100");
    this.text = doc.createElement("div");
    const bar = doc.createElement("div");
    bar.className = "bar";
    this.fill = doc.createElement("div");
    this.fill.className = "fill";
    bar.append(this.fill);
    this.el.append(style, this.text, bar);
    parent.append(this.el);
    this.render();
  }

  /** Registers a task; `fraction` null = unknown size. */
  progress(task: string, fraction: number | null): void {
    this.fractions.set(task, fraction);
    this.render();
  }

  error(message: string): void {
    this.el.dataset.state = "error";
    this.el.removeAttribute("aria-valuenow");
    this.text.textContent = message;
  }

  hide(): void {
    if (this.el.dataset.state === "error") return;
    this.el.style.opacity = "0";
    setTimeout(() => this.el.remove(), 300);
  }

  destroy(): void {
    this.el.remove();
  }

  private render(): void {
    const values = [...this.fractions.values()];
    const known = values.length ? values.reduce<number>((sum, f) => sum + (f ?? 0), 0) / values.length : 0;
    const pct = Math.round(Math.min(1, known) * 100);
    this.fill.style.width = `${pct}%`;
    this.el.setAttribute("aria-valuenow", String(pct));
    this.text.textContent = this.t("loading.progress", { n: `${pct}%` });
  }
}
