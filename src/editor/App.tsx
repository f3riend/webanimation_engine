import { useEffect, useState } from "preact/hooks";
import { ConfirmDialog, Toasts } from "../ui/Feedback";
import { ScanDialog } from "../ui/ScanDialog";
import { Inspector } from "./inspector/Inspector";
import { LayersPanel, MeshList, Toolbar } from "./panels";
import type { EditorStore } from "./store";
import { TimelineBar } from "./timelineBar";

function useStore(store: EditorStore): void {
  const [, setV] = useState(0);
  useEffect(() => {
    const off = store.subscribe(() => setV(store.version));
    // catch updates that happened between the first render and this subscription
    setV(store.version);
    store.notify();
    return off;
  }, [store]);
}

export function App(p: { store: EditorStore }) {
  useStore(p.store);
  const store = p.store;
  const c = store.selected;
  const first = store.controllers[0];
  const t = (c ?? first)?.instance.t;
  if (!t) return null;
  return (
    <div
      class="pointer-events-none fixed inset-0 z-10 flex flex-col gap-2 p-3 text-[12px] text-neutral-200"
      data-testid="editor"
    >
      <div class="flex justify-center">
        <Toolbar store={store} />
      </div>
      <div class="flex min-h-0 flex-1 justify-between gap-2">
        <div class="flex flex-col gap-2">
          <LayersPanel store={store} title={t("layers.title")} />
          {c?.mode === "scene" && <MeshList c={c} />}
        </div>
        <Inspector c={c} emptyLabel={t("inspector.empty")} />
      </div>
      <TimelineBar c={c} />
      <Toasts items={store.toasts} closeLabel={t("toast.close")} onClose={(id) => store.dismiss(id)} />
      <ConfirmDialog state={store.confirm} />
      <ScanDialog state={store.scan} t={t} />
      {store.dropTarget !== null && (
        <div
          data-testid="drop-overlay"
          class="pointer-events-none fixed inset-3 grid place-items-center rounded-xl border-2 border-dashed border-neutral-300 bg-neutral-950/60"
        >
          <div class="text-center">
            <div class="text-[15px] font-medium text-neutral-50">
              {t("drop.hint", { target: t("layers.element", { id: store.dropTarget }) })}
            </div>
            <div class="mt-1 text-neutral-300">{t("drop.sub")}</div>
          </div>
        </div>
      )}
    </div>
  );
}
