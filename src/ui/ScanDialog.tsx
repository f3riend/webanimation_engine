/** Summary of a picked model folder (see editor/folderScan.ts): tree, models to choose from, warnings. */
import { useEffect, useRef, useState } from "preact/hooks";
import type { ScanModel, ScanReport, TreeNode } from "../editor/folderScan";
import type { Translate } from "../i18n";
import { Button } from "./Button";
import { cx, tokens } from "./tokens";

export interface ScanState {
  report: ScanReport;
  /** chosen model path, or null when cancelled */
  resolve: (path: string | null) => void;
}

const MARK: Record<TreeNode["kind"], string> = {
  dir: "",
  model: "text-emerald-300",
  unsupported: "text-amber-300",
  image: "text-sky-300",
  other: "text-neutral-500",
};

function modelSummary(m: ScanModel, t: Translate): string {
  const parts: string[] = [];
  parts.push(
    m.animations.length
      ? t("scan.animations", { n: m.animations.length, names: m.animations.join(", ") })
      : t("scan.noAnimations"),
  );
  const textures = m.embeddedTextures + m.externalTextures.length;
  if (textures) parts.push(t("scan.textures", { n: textures }));
  if (m.missing.length) parts.push(t("scan.missing", { n: m.missing.length }));
  return parts.join(" · ");
}

/** `tree`-style lines: prefix (├─ └─ │), node. */
function lines(node: TreeNode, prefix = ""): Array<{ prefix: string; node: TreeNode }> {
  const out: Array<{ prefix: string; node: TreeNode }> = [];
  node.children.forEach((c, i) => {
    const last = i === node.children.length - 1;
    out.push({ prefix: prefix + (last ? "└─ " : "├─ "), node: c });
    if (c.dir) out.push(...lines(c, prefix + (last ? "   " : "│  ")));
  });
  return out;
}

export function ScanDialog(p: { state: ScanState | null; t: Translate }) {
  const s = p.state;
  const t = p.t;
  const [chosen, setChosen] = useState<string | null>(null);
  const load = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setChosen(s?.report.models[0]?.path ?? null);
    if (s) load.current?.focus();
  }, [s]);
  if (!s) return null;
  const r = s.report;
  const byPath = new Map(r.models.map((m) => [m.path, m]));
  const warnings: string[] = [];
  if (!r.models.length) warnings.push(t("scan.noModel"));
  if (r.unsupported.length)
    warnings.push(t("scan.unsupported", { files: r.unsupported.slice(0, 4).join(", ") }));
  for (const m of r.models) {
    if (m.missing.length)
      warnings.push(t("scan.missingFiles", { model: m.path, files: m.missing.slice(0, 4).join(", ") }));
    if (m.specGloss) warnings.push(t("scan.specGloss", { model: m.path }));
  }
  if (r.unusedImages.length && r.models.some((m) => m.embeddedTextures > 0))
    warnings.push(t("scan.unusedImages", { n: r.unusedImages.length }));
  if (r.skippedDeep) warnings.push(t("scan.skippedDeep", { n: r.skippedDeep }));

  return (
    <div
      class="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black/50 backdrop-blur-sm"
      onKeyDown={(e) => {
        if (e.key === "Escape") s.resolve(null);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="s3d-scan-title"
        data-testid="scan-dialog"
        class={cx(tokens.panel, "flex max-h-[80vh] w-[34rem] max-w-[92vw] flex-col p-4")}
      >
        <h2 id="s3d-scan-title" class="mb-2 text-[13px] font-semibold text-neutral-100">
          {t("scan.title")}
        </h2>
        <pre class="mb-3 min-h-0 flex-1 overflow-auto rounded-md bg-neutral-950/70 p-2 font-mono text-[11px] leading-[1.5] text-neutral-300">
          <div class="text-neutral-100">{r.root}/</div>
          {lines(r.tree).map(({ prefix, node }) => {
            const m = byPath.get(node.path);
            return (
              <div key={node.path}>
                <span class="text-neutral-600">{prefix}</span>
                <span class={MARK[node.kind]}>
                  {node.name}
                  {node.dir ? "/" : ""}
                </span>
                {m && <span class="text-neutral-500">{`  ${modelSummary(m, t)}`}</span>}
              </div>
            );
          })}
        </pre>
        {r.models.length > 1 && (
          <fieldset class="mb-3">
            <legend class="mb-1 text-[12px] text-neutral-400">{t("scan.choose")}</legend>
            {r.models.map((m) => (
              <label key={m.path} class="flex items-center gap-2 py-0.5 text-[12px] text-neutral-200">
                <input
                  type="radio"
                  name="scan-model"
                  value={m.path}
                  checked={chosen === m.path}
                  onChange={() => setChosen(m.path)}
                />
                <span class="font-mono">{m.path}</span>
              </label>
            ))}
          </fieldset>
        )}
        {warnings.length > 0 && (
          <ul class="mb-3 list-disc pl-4 text-[12px] text-amber-200/90">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}
        <div class="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => s.resolve(null)}>
            {t("confirm.cancel")}
          </Button>
          <button
            ref={load}
            type="button"
            disabled={!chosen}
            class={cx(
              "inline-flex h-7 items-center rounded-md bg-neutral-100 px-2.5 text-[12px] font-medium text-neutral-900 hover:bg-white disabled:cursor-not-allowed disabled:opacity-40",
              tokens.focus,
            )}
            onClick={() => chosen && s.resolve(chosen)}
          >
            {t("scan.load")}
          </button>
        </div>
      </div>
    </div>
  );
}
