/**
 * Timeline: a scroll slider synced with the page, draggable keyframe markers (clamped between
 * neighbours with a 10 px gap) and the keyframe list.
 */
import { useRef, useState } from "preact/hooks";
import { clampMarker, scrollFromProgress } from "../timeline/normalize";
import { Panel } from "../ui/Panel";
import { cx, tokens } from "../ui/tokens";
import type { EditorController } from "./controller";

const pct = (p: number) => `${(p * 100).toFixed(1)}%`;

export function TimelineBar(p: { c: EditorController | null }) {
  const c = p.c;
  const track = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ index: number; progress: number; id: number } | null>(null);
  if (!c) return null;
  const inst = c.instance;
  const t = inst.t;
  const kfs = inst.record.scene.keyframes;
  const progresses = kfs.map((k) => k.progress);
  const scroll = inst.scrollProgress;
  const max = inst.maxScroll;
  const locked = c.mode === "scene";
  const toProgress = (clientX: number) => {
    const r = track.current?.getBoundingClientRect();
    return r && r.width > 0 ? (clientX - r.left) / r.width : 0;
  };
  const commitMove = (index: number, progress: number) => c.moveMarker(index, progress);

  return (
    <Panel label={t("timeline.title")} class="w-full px-3 py-2">
      <div class="flex items-center gap-3">
        <span class="w-14 shrink-0 text-[11px] tabular-nums text-neutral-400">{pct(scroll)}</span>
        <div class="relative flex-1 py-3">
          <input
            type="range"
            min={0}
            max={1000}
            step={1}
            value={Math.round(scroll * 1000)}
            disabled={locked}
            aria-label={t("timeline.scroll")}
            class={cx("relative z-0 w-full cursor-pointer", tokens.focus)}
            onInput={(e) =>
              window.scrollTo(0, scrollFromProgress(parseFloat(e.currentTarget.value) / 1000, max))
            }
          />
          <div ref={track} class="pointer-events-none absolute inset-x-0 top-0 h-full">
            {kfs.map((k, i) => {
              const shown = drag?.index === i ? drag.progress : k.progress;
              return (
                <button
                  key={i}
                  type="button"
                  role="slider"
                  data-testid="marker"
                  aria-label={t("a11y.marker", { n: i + 1, p: pct(shown) })}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(shown * 100)}
                  disabled={locked}
                  style={{ left: `${shown * 100}%` }}
                  class={cx(
                    "pointer-events-auto absolute top-0 -ml-1.5 h-3 w-3 cursor-ew-resize rounded-sm border border-neutral-900 bg-neutral-200 shadow hover:bg-white disabled:cursor-default disabled:opacity-50",
                    tokens.focus,
                  )}
                  onPointerDown={(e) => {
                    if (e.button !== 0 || locked) return;
                    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                    setDrag({ index: i, progress: k.progress, id: e.pointerId });
                  }}
                  onPointerMove={(e) => {
                    if (drag?.id !== e.pointerId) return;
                    setDrag({ ...drag, progress: clampMarker(progresses, i, toProgress(e.clientX), max) });
                  }}
                  onPointerUp={(e) => {
                    if (drag?.id !== e.pointerId) return;
                    setDrag(null);
                    if (drag.progress !== k.progress) commitMove(i, drag.progress);
                  }}
                  onKeyDown={(e) => {
                    const stepPx = e.shiftKey ? 50 : 10;
                    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
                    if (!d || max <= 0) return;
                    e.preventDefault();
                    commitMove(i, k.progress + (d * stepPx) / max);
                  }}
                />
              );
            })}
          </div>
        </div>
      </div>
      <ol class="mt-1 flex gap-1 overflow-x-auto pb-0.5" aria-label={t("timeline.title")}>
        {kfs.length === 0 && <li class="text-[11px] text-neutral-500">{t("timeline.empty")}</li>}
        {kfs.map((k, i) => (
          <li key={i}>
            <button
              type="button"
              class={cx(
                "rounded-md border px-2 py-0.5 text-[11px] whitespace-nowrap tabular-nums",
                Math.abs(k.progress - scroll) * max <= 10
                  ? "border-neutral-300 bg-neutral-700 text-neutral-50"
                  : "border-neutral-700 text-neutral-400 hover:bg-neutral-800",
                tokens.focus,
              )}
              onClick={() => window.scrollTo(0, scrollFromProgress(k.progress, max))}
            >
              {t("timeline.point", { n: i + 1, p: pct(k.progress) })}
            </button>
          </li>
        ))}
      </ol>
    </Panel>
  );
}
