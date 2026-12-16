/**
 * Form controls. Value changes are split in two callbacks:
 *   onInput  – live preview while typing / dragging
 *   onCommit – the edit is finished (blur, Enter, drag end, toggle) → the editor saves a keyframe
 */
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { cx, tokens } from "./tokens";

let seq = 0;
const useId = (): string => useState(() => `s3d-f-${++seq}`)[0];

export function FieldRow(props: {
  label: string;
  htmlFor?: string;
  children: ComponentChildren;
  labelProps?: Record<string, unknown>;
}) {
  return (
    <div class="grid grid-cols-[88px_1fr] items-center gap-2">
      <label
        htmlFor={props.htmlFor}
        class="truncate text-[12px] text-neutral-400 select-none"
        {...props.labelProps}
      >
        {props.label}
      </label>
      <div class="min-w-0">{props.children}</div>
    </div>
  );
}

const format = (v: number, decimals: number): string => String(parseFloat(v.toFixed(decimals)));

export interface NumberFieldProps {
  label: string;
  value: number;
  step?: number;
  min?: number;
  max?: number;
  decimals?: number;
  disabled?: boolean;
  onInput?: (v: number) => void;
  onCommit: (v: number) => void;
}

/** Number input: type + Enter/blur, ↑/↓ (Shift ×10), Esc reverts, drag the label to scrub. */
export function NumberField(p: NumberFieldProps) {
  const id = useId();
  const decimals = p.decimals ?? 2;
  const step = p.step ?? 1;
  const [text, setText] = useState(format(p.value, decimals));
  const editing = useRef(false);
  const scrub = useRef<{ x: number; start: number; moved: boolean } | null>(null);

  useEffect(() => {
    if (!editing.current && !scrub.current) setText(format(p.value, decimals));
  }, [p.value, decimals]);

  const clampV = (v: number) => Math.min(p.max ?? Infinity, Math.max(p.min ?? -Infinity, v));
  const parse = (s: string): number | null => {
    const v = parseFloat(s.replace(",", "."));
    return Number.isFinite(v) ? clampV(v) : null;
  };
  const commit = (v: number | null) => {
    editing.current = false;
    if (v === null) {
      setText(format(p.value, decimals));
      return;
    }
    setText(format(v, decimals));
    p.onCommit(v);
  };

  return (
    <FieldRow
      label={p.label}
      htmlFor={id}
      labelProps={{
        class: cx(
          "truncate text-[12px] text-neutral-400 select-none",
          !p.disabled && "cursor-ew-resize hover:text-neutral-200",
        ),
        onPointerDown: (e: PointerEvent) => {
          if (p.disabled || e.button !== 0) return;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          scrub.current = { x: e.clientX, start: p.value, moved: false };
          e.preventDefault();
        },
        onPointerMove: (e: PointerEvent) => {
          const s = scrub.current;
          if (!s) return;
          const dx = e.clientX - s.x;
          if (Math.abs(dx) > 2) s.moved = true;
          const v = clampV(s.start + Math.round(dx) * step * (e.shiftKey ? 10 : 1));
          setText(format(v, decimals));
          p.onInput?.(v);
        },
        onPointerUp: () => {
          const s = scrub.current;
          scrub.current = null;
          if (s?.moved) commit(parse(text));
        },
      }}
    >
      <input
        id={id}
        type="text"
        inputMode="decimal"
        spellcheck={false}
        disabled={p.disabled}
        value={text}
        class={cx(tokens.input, tokens.focus, "tabular-nums")}
        onFocus={() => (editing.current = true)}
        onInput={(e) => {
          const s = e.currentTarget.value;
          setText(s);
          const v = parse(s);
          if (v !== null) p.onInput?.(v);
        }}
        onBlur={() => editing.current && commit(parse(text))}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            commit(parse(text));
            e.currentTarget.blur();
          } else if (e.key === "Escape") {
            editing.current = false;
            setText(format(p.value, decimals));
            p.onInput?.(p.value);
            e.currentTarget.blur();
          } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const cur = parse(text) ?? p.value;
            const v = clampV(cur + (e.key === "ArrowUp" ? 1 : -1) * step * (e.shiftKey ? 10 : 1));
            setText(format(v, decimals));
            p.onInput?.(v);
            p.onCommit(v);
          }
        }}
      />
    </FieldRow>
  );
}

export function TextField(p: {
  label: string;
  value: string;
  placeholder?: string;
  disabled?: boolean;
  /** return false to refuse the value: the field then shows the current value again */
  onCommit: (v: string) => unknown;
}) {
  const id = useId();
  const [text, setText] = useState(p.value);
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setText(p.value);
  }, [p.value]);
  const commit = () => {
    editing.current = false;
    if (text !== p.value && p.onCommit(text) === false) setText(p.value);
  };
  return (
    <FieldRow label={p.label} htmlFor={id}>
      <input
        id={id}
        type="text"
        spellcheck={false}
        disabled={p.disabled}
        placeholder={p.placeholder}
        value={text}
        class={cx(tokens.input, tokens.focus)}
        onFocus={() => (editing.current = true)}
        onInput={(e) => setText(e.currentTarget.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            editing.current = false;
            setText(p.value);
            e.currentTarget.blur();
          }
        }}
      />
    </FieldRow>
  );
}

const HEX = /^#?[0-9a-fA-F]{6}$/;

export function ColorField(p: {
  label: string;
  value: string;
  disabled?: boolean;
  onInput?: (v: string) => void;
  onCommit: (v: string) => void;
}) {
  const id = useId();
  const [hex, setHex] = useState(p.value);
  useEffect(() => setHex(p.value), [p.value]);
  const norm = (s: string) => `#${s.replace("#", "").toLowerCase()}`;
  return (
    <FieldRow label={p.label} htmlFor={id}>
      <div class="flex items-center gap-1.5">
        <input
          type="color"
          aria-label={p.label}
          disabled={p.disabled}
          value={p.value}
          class={cx(
            "h-7 w-8 shrink-0 cursor-pointer rounded-md border border-neutral-700 bg-neutral-950 p-0.5",
            tokens.focus,
          )}
          onInput={(e) => {
            const v = e.currentTarget.value;
            setHex(v);
            p.onInput?.(v);
          }}
          onChange={(e) => p.onCommit(e.currentTarget.value)}
        />
        <input
          id={id}
          type="text"
          spellcheck={false}
          disabled={p.disabled}
          value={hex}
          class={cx(tokens.input, tokens.focus, "font-mono")}
          onInput={(e) => {
            const v = e.currentTarget.value;
            setHex(v);
            if (HEX.test(v)) p.onInput?.(norm(v));
          }}
          onBlur={() => (HEX.test(hex) ? p.onCommit(norm(hex)) : setHex(p.value))}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
      </div>
    </FieldRow>
  );
}

export function Select<T extends string | number>(p: {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  disabled?: boolean;
  onCommit: (v: T) => void;
}) {
  const id = useId();
  return (
    <FieldRow label={p.label} htmlFor={id}>
      <select
        id={id}
        disabled={p.disabled}
        class={cx(tokens.input, tokens.focus, "cursor-pointer pr-6")}
        value={String(p.value)}
        onChange={(e) => {
          const raw = e.currentTarget.value;
          const opt = p.options.find((o) => String(o.value) === raw);
          if (opt) p.onCommit(opt.value);
        }}
      >
        {p.options.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
    </FieldRow>
  );
}

export function Toggle(p: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onCommit: (v: boolean) => void;
}) {
  const id = useId();
  return (
    <FieldRow label={p.label} htmlFor={id}>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={p.checked}
        disabled={p.disabled}
        onClick={() => p.onCommit(!p.checked)}
        class={cx(
          "relative inline-flex h-5 w-9 items-center rounded-full border transition-colors disabled:opacity-40",
          p.checked ? "border-neutral-300 bg-neutral-200" : "border-neutral-700 bg-neutral-800",
          tokens.focus,
        )}
      >
        <span
          class={cx(
            "inline-block size-3.5 rounded-full transition-transform",
            p.checked ? "translate-x-4.5 bg-neutral-900" : "translate-x-0.5 bg-neutral-400",
          )}
        />
      </button>
    </FieldRow>
  );
}

export function Slider(p: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  disabled?: boolean;
  onInput?: (v: number) => void;
  onCommit: (v: number) => void;
}) {
  const id = useId();
  return (
    <FieldRow label={p.label} htmlFor={id}>
      <div class="flex items-center gap-2">
        <input
          id={id}
          type="range"
          min={p.min}
          max={p.max}
          step={p.step}
          value={p.value}
          disabled={p.disabled}
          class={cx("h-1.5 w-full cursor-pointer", tokens.focus)}
          onInput={(e) => p.onInput?.(parseFloat(e.currentTarget.value))}
          onChange={(e) => p.onCommit(parseFloat(e.currentTarget.value))}
        />
        <span class="w-9 text-right text-[11px] tabular-nums text-neutral-400">{p.value.toFixed(2)}</span>
      </div>
    </FieldRow>
  );
}
