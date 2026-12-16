import type { ConfirmState, ToastItem } from "../ui/Feedback";
import type { ScanState } from "../ui/ScanDialog";
import type { ScanReport } from "./folderScan";
import type { EditorController } from "./controller";

/** Editor-wide state shared by all elements on the page. Renders are coalesced to one per frame. */
export class EditorStore {
  readonly controllers: EditorController[] = [];
  selectedId: string | null = null;
  toasts: ToastItem[] = [];
  confirm: ConfirmState | null = null;
  /** folder summary waiting for the user (see ScanDialog) */
  scan: ScanState | null = null;
  /** id of the element a model is being dragged onto (drop overlay), null when nothing is dragged */
  dropTarget: string | null = null;
  version = 0;
  private readonly listeners = new Set<() => void>();
  private raf = 0;
  private toastSeq = 0;

  get selected(): EditorController | null {
    return this.controllers.find((c) => c.id === this.selectedId) ?? null;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.version++;
      for (const fn of this.listeners) fn();
    });
  }

  select(id: string): void {
    if (this.selectedId === id) return;
    this.selectedId = id;
    for (const c of this.controllers) c.refreshChrome();
    this.notify();
  }

  toast(message: string, kind: ToastItem["kind"] = "info"): void {
    const id = ++this.toastSeq;
    this.toasts = [...this.toasts.slice(-3), { id, kind, message }];
    this.notify();
    setTimeout(() => this.dismiss(id), kind === "error" ? 6000 : 2500);
  }

  dismiss(id: number): void {
    this.toasts = this.toasts.filter((t) => t.id !== id);
    this.notify();
  }

  /** Shows the folder summary; resolves with the chosen model path, or null when cancelled. */
  askScan(report: ScanReport): Promise<string | null> {
    return new Promise((resolve) => {
      this.scan = {
        report,
        resolve: (path) => {
          this.scan = null;
          this.notify();
          resolve(path);
        },
      };
      this.notify();
    });
  }

  ask(opts: Omit<ConfirmState, "resolve">): Promise<boolean> {
    return new Promise((resolve) => {
      this.confirm = {
        ...opts,
        resolve: (ok) => {
          this.confirm = null;
          this.notify();
          resolve(ok);
        },
      };
      this.notify();
    });
  }
}
