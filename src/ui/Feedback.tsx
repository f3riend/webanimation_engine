/** Toasts, confirmation modal and tooltip. */
import type { ComponentChildren } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { Button } from "./Button";
import { cx, tokens } from "./tokens";

export interface ToastItem {
  id: number;
  kind: "info" | "error";
  message: string;
}

export function Toasts(p: {
  items: readonly ToastItem[];
  closeLabel: string;
  onClose: (id: number) => void;
}) {
  return (
    <div
      class="pointer-events-none fixed right-4 bottom-28 z-30 flex w-72 flex-col gap-2"
      role="status"
      aria-live="polite"
    >
      {p.items.map((t) => (
        <div
          key={t.id}
          class={cx(
            tokens.panel,
            "pointer-events-auto flex items-start gap-2 px-3 py-2 text-[12px]",
            t.kind === "error" ? "border-red-500/60 text-red-200" : "text-neutral-200",
          )}
        >
          <span class="flex-1">{t.message}</span>
          <button
            type="button"
            aria-label={p.closeLabel}
            class={cx("rounded px-1 text-neutral-500 hover:text-neutral-200", tokens.focus)}
            onClick={() => p.onClose(t.id)}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}

export interface ConfirmState {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
  resolve: (ok: boolean) => void;
}

export function ConfirmDialog(p: { state: ConfirmState | null }) {
  const ok = useRef<HTMLButtonElement>(null);
  const s = p.state;
  useEffect(() => {
    if (s) ok.current?.focus();
  }, [s]);
  if (!s) return null;
  return (
    <div
      class="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black/50 backdrop-blur-sm"
      onKeyDown={(e) => {
        if (e.key === "Escape") s.resolve(false);
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="s3d-confirm-title"
        aria-describedby="s3d-confirm-msg"
        class={cx(tokens.panel, "w-80 p-4")}
      >
        <h2 id="s3d-confirm-title" class="mb-1 text-[13px] font-semibold text-neutral-100">
          {s.title}
        </h2>
        <p id="s3d-confirm-msg" class="mb-4 text-[12px] text-neutral-400">
          {s.message}
        </p>
        <div class="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => s.resolve(false)}>
            {s.cancelLabel}
          </Button>
          <button
            ref={ok}
            type="button"
            class={cx(
              "inline-flex h-7 items-center rounded-md px-2.5 text-[12px] font-medium",
              s.destructive
                ? "bg-red-600 text-white hover:bg-red-500"
                : "bg-neutral-100 text-neutral-900 hover:bg-white",
              tokens.focus,
            )}
            onClick={() => s.resolve(true)}
          >
            {s.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Lightweight tooltip: shows `text` on hover/focus of the wrapped element. */
export function Tooltip(p: { text: string; children: ComponentChildren }) {
  return (
    <span class="group relative inline-flex">
      {p.children}
      <span
        role="tooltip"
        class="pointer-events-none absolute top-full left-1/2 z-50 mt-1.5 -translate-x-1/2 rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1 text-[11px] whitespace-nowrap text-neutral-300 opacity-0 shadow-lg transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
      >
        {p.text}
      </span>
    </span>
  );
}
