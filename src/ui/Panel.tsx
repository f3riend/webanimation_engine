import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { cx, tokens } from "./tokens";

export function Panel(props: {
  title?: string;
  class?: string;
  children: ComponentChildren;
  label?: string;
}) {
  return (
    <section
      aria-label={props.label ?? props.title}
      class={cx(tokens.panel, "pointer-events-auto flex flex-col overflow-hidden", props.class)}
    >
      {props.title && (
        <h2 class="border-b border-neutral-800 px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
          {props.title}
        </h2>
      )}
      {props.children}
    </section>
  );
}

let sectionSeq = 0;

export function Section(props: {
  title: string;
  children: ComponentChildren;
  defaultOpen?: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(props.defaultOpen ?? true);
  const [id] = useState(() => `s3d-sec-${++sectionSeq}`);
  return (
    <div class="border-b border-neutral-800 last:border-b-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        class={cx(
          "flex w-full items-center justify-between px-3 py-2 text-left text-[12px] font-semibold text-neutral-200 hover:bg-neutral-800/60",
          tokens.focus,
        )}
        onClick={() => setOpen(!open)}
      >
        {props.title}
        <svg
          aria-hidden="true"
          viewBox="0 0 12 12"
          class={cx("size-3 text-neutral-500 transition-transform", open && "rotate-90")}
        >
          <path d="M4 2l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.5" />
        </svg>
      </button>
      {open && (
        <div id={id} class={cx("space-y-2 px-3 pb-3", props.disabled && "opacity-60")}>
          {props.children}
        </div>
      )}
    </div>
  );
}

export function Hint(props: { children: ComponentChildren }) {
  return <p class="text-[11px] text-neutral-500">{props.children}</p>;
}
