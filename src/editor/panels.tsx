/** Layers panel, mesh list and toolbar. */
import { Button } from "../ui/Button";
import { Tooltip } from "../ui/Feedback";
import { Panel } from "../ui/Panel";
import { cx, tokens } from "../ui/tokens";
import type { EditorController } from "./controller";
import type { EditorStore } from "./store";

export function LayersPanel(p: { store: EditorStore; title: string }) {
  const sel = p.store.selected;
  return (
    <Panel title={p.title} class="w-56">
      <ul class="max-h-56 overflow-y-auto p-1" role="listbox" aria-label={p.title}>
        {p.store.controllers.map((c) => (
          <li
            key={c.id}
            class={cx(
              "group flex items-center rounded-md",
              c === sel ? "bg-neutral-700 text-neutral-50" : "text-neutral-300 hover:bg-neutral-800",
            )}
          >
            <button
              type="button"
              role="option"
              aria-selected={c === sel}
              class={cx(
                "flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px]",
                tokens.focus,
              )}
              onClick={() => p.store.select(c.id)}
            >
              <span
                class={cx(
                  "size-2 shrink-0 rounded-full",
                  c.instance.record.scene.keyframes.length ? "bg-neutral-200" : "bg-neutral-600",
                )}
              />
              <span class="truncate">{c.instance.t("layers.element", { id: c.id })}</span>
            </button>
            <button
              type="button"
              data-testid="layer-remove"
              title={c.instance.t("layers.remove")}
              aria-label={c.instance.t("layers.removeElement", { id: c.id })}
              class={cx(
                "mr-1 grid size-6 shrink-0 place-items-center rounded-md text-neutral-500 hover:bg-red-600/90 hover:text-white",
                "opacity-60 group-hover:opacity-100 focus-visible:opacity-100",
                tokens.focus,
              )}
              onClick={() => void c.remove()}
            >
              <svg
                viewBox="0 0 16 16"
                class="size-3.5"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                aria-hidden="true"
              >
                <path
                  d="M3 4.5h10M6.5 4.5V3h3v1.5M5 4.5l.6 8.5h4.8l.6-8.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export function MeshList(p: { c: EditorController }) {
  const t = p.c.instance.t;
  const entries = p.c.instance.registry?.entries ?? [];
  return (
    <Panel title={t("meshes.title")} class="max-h-72 w-56">
      <ul class="overflow-y-auto p-1" role="listbox" aria-label={t("meshes.title")}>
        {entries.map((e) => (
          <li key={e.key}>
            <button
              type="button"
              role="option"
              aria-selected={p.c.selectedMesh === e}
              title={e.key}
              class={cx(
                "w-full truncate rounded-md px-2 py-1 text-left text-[12px]",
                p.c.selectedMesh === e
                  ? "bg-neutral-700 text-neutral-50"
                  : "text-neutral-300 hover:bg-neutral-800",
                tokens.focus,
              )}
              onClick={() => p.c.selectMesh(e)}
            >
              {e.name || t("meshes.unnamed")}
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export function Toolbar(p: { store: EditorStore }) {
  const c = p.store.selected;
  const first = p.store.controllers[0];
  if (!first) return null;
  const t = (c ?? first).instance.t;
  const onAdd = (c ?? first).instance.options.onAddElement;
  const scene = c?.mode === "scene";
  return (
    <div
      class={cx(tokens.panel, "pointer-events-auto flex items-center gap-2 px-2 py-1.5")}
      role="toolbar"
      aria-label={t("a11y.editor")}
    >
      <span
        data-testid="mode"
        class={cx(
          "rounded-md px-2 py-1 text-[11px] font-semibold tracking-wide uppercase",
          scene ? "bg-neutral-100 text-neutral-900" : "bg-neutral-800 text-neutral-300",
        )}
      >
        {scene ? t("mode.scene") : t("mode.layout")}
      </span>
      <span class="hidden text-[11px] text-neutral-500 md:inline">{t("mode.hint")}</span>
      <span class="mx-1 h-5 w-px bg-neutral-800" />
      <Button disabled={!c || scene} onClick={() => c?.addPoint()}>
        {t("toolbar.addPoint")}
      </Button>
      <Button disabled={!c || scene} onClick={() => c?.removePoint()}>
        {t("toolbar.removePoint")}
      </Button>
      <Tooltip text={t("confirm.clear")}>
        <Button variant="danger" disabled={!c || scene} onClick={() => void c?.clear()}>
          {t("toolbar.clear")}
        </Button>
      </Tooltip>
      {onAdd && (
        <Button variant="primary" onClick={() => onAdd()}>
          {t("toolbar.addElement")}
        </Button>
      )}
    </div>
  );
}
