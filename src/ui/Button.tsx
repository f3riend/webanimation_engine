import type { ButtonHTMLAttributes, ComponentChildren } from "preact";
import { cx, tokens } from "./tokens";

type Variant = "default" | "ghost" | "danger" | "primary";

const variants: Record<Variant, string> = {
  default: "bg-neutral-800 border border-neutral-700 text-neutral-200 hover:bg-neutral-700",
  primary: "bg-neutral-100 text-neutral-900 hover:bg-white",
  ghost: "text-neutral-300 hover:bg-neutral-800",
  danger: "bg-red-600/90 text-white hover:bg-red-500",
};

export interface ButtonProps extends Omit<ButtonHTMLAttributes, "class"> {
  variant?: Variant;
  children: ComponentChildren;
  class?: string;
}

export function Button({ variant = "default", class: className, children, type, ...rest }: ButtonProps) {
  return (
    <button
      type={type ?? "button"}
      class={cx(
        "inline-flex h-7 items-center justify-center gap-1.5 rounded-md px-2.5 text-[12px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-40",
        variants[variant],
        tokens.focus,
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
