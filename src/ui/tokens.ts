/** Design tokens as Tailwind class strings (neutral, dark; red only for destructive actions). */
export const tokens = {
  panel: "bg-neutral-900/95 backdrop-blur border border-neutral-800 rounded-lg shadow-lg shadow-black/40",
  surface: "bg-neutral-800 border border-neutral-700 rounded-lg",
  textMuted: "text-neutral-400",
  text: "text-neutral-200",
  focus:
    "outline-none focus-visible:ring-2 focus-visible:ring-neutral-300 focus-visible:ring-offset-1 focus-visible:ring-offset-neutral-900",
  input:
    "h-7 w-full min-w-0 rounded-md bg-neutral-950 border border-neutral-700 px-2 text-[12px] text-neutral-100 placeholder:text-neutral-500 hover:border-neutral-600 disabled:opacity-50",
} as const;

export const cx = (...parts: Array<string | false | null | undefined>): string =>
  parts.filter(Boolean).join(" ");
