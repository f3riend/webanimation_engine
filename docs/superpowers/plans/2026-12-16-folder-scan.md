# Folder scan + SpecularGlossiness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show what a picked model folder contains (tree, models, animations, textures, unsupported files), let the user choose among several models, and render SpecularGlossiness models with their textures.

**Architecture:** A pure async scanner reads only file headers (GLB JSON chunk, .gltf JSON, .obj/.mtl references) and returns a report; a Preact dialog renders it; the controller decides when to ask. SpecularGlossiness is a GLTFLoader plugin in the runtime, so uploads, links and old records all benefit.

**Tech Stack:** TypeScript, three r187 GLTFLoader plugin API, Preact + Tailwind (shadow DOM), Vitest (happy-dom), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-16-folder-scan-design.md`

## Global Constraints

- Depth limit 4: an entry whose path (root folder already stripped) has more than 4 segments is left out of the tree and model list and counted as skipped. Packing still uses every picked file, so references into deeper folders still resolve.
- Folder / .zip pick or drop → dialog always. Plain file pick/drop/paste → dialog only when supported models ≠ 1 and the picked files contain a model or unsupported 3D file.
- Unsupported 3D extensions: fbx, blend, 3ds, max, c4d, dae, stl, ply, usd, usdz, usdc, abc, ma, mb, x3d, lwo.
- All visible text in `src/i18n/tr.ts` and `src/i18n/en.ts`.
- Viewer bundle growth from the plugin stays under 1 kB min.

## Review Focus

- Folder with no model and no 3D file (only images) → existing "no model found" toast, no dialog. Test in Task 4.
- Two models of the same name in different subfolders → each listed by full path, chosen one loads. Test in Task 4 (e2e two-model folder uses `a/model.glb` and `b/model.glb`).
- Cancelling the dialog → nothing loads, no toast. Test in Task 4.
- A 24 MB GLB is scanned without reading its BIN chunk (header slices only). Unit test in Task 2 asserts `scanEntries` on a GLB whose BIN chunk is garbage still succeeds.
- SpecGloss material with only `diffuseFactor` (no texture) → colour applied. Unit test in Task 1.

---

### Task 1: SpecularGlossiness GLTFLoader plugin

**Files:** Create `src/runtime/specGloss.ts`; Modify `src/runtime/loaders.ts` (`loadModel`, register plugin); Test `tests/unit/specGloss.test.ts`, e2e in `tests/e2e/editor.spec.ts`.

**Interfaces:** Produces `class SpecGlossPlugin { name: "KHR_materials_pbrSpecularGlossiness"; constructor(parser: GLTFParser); extendMaterialParams(index: number, params: Record<string, unknown>): Promise<unknown> }`.

Mapping: `metalness = 0`; `roughness = 1 - g` where `g = glossinessFactor ?? 1`, but `1 - 0.5 * g` when a `specularGlossinessTexture` exists (its alpha cannot be mapped); `diffuseFactor` → `color.setRGB(r,g,b, LinearSRGBColorSpace)`, `opacity = a`; `diffuseTexture` → `parser.assignTexture(params, "map", tex, SRGBColorSpace)`.

- [ ] Unit tests with a fake parser: material with diffuseFactor `[0.5,0.25,1,0.8]`, glossinessFactor 0.3 → color linear (0.5,0.25,1), opacity 0.8, metalness 0, roughness 0.7; material with diffuseTexture `{index:0}` + specularGlossinessTexture → assignTexture called with `("map", {index:0}, SRGBColorSpace)`, roughness 0.5; material without the extension → params untouched.
- [ ] Run, see fail; implement; run, see pass.
- [ ] Register in `loadModel` with `loader.register((p) => new SpecGlossPlugin(p))`.
- [ ] e2e: Fox.glb rewritten so its material uses the extension (baseColorTexture moved to `diffuseTexture`, `extensionsUsed/Required` set, re-encoded with `encodeGlb`), uploaded via `model-file` → `inspect().meshes[0].metalness === 0` and no console "Unknown extension".
- [ ] Commit `fix(loaders): render KHR_materials_pbrSpecularGlossiness models with their textures`.

### Task 2: Folder scanner

**Files:** Create `src/editor/folderScan.ts`; Modify `src/editor/modelPackage.ts` (export `extOf`, `MAIN_EXT`, `MIME_BY_EXT`); Test `tests/unit/folderScan.test.ts`.

**Interfaces:**

```ts
export const SCAN_DEPTH = 4;
export interface TreeNode {
  name: string;
  path: string;
  dir: boolean;
  children: TreeNode[];
  kind: "model" | "unsupported" | "image" | "other" | "dir";
}
export interface ScanModel {
  path: string;
  format: "glb" | "gltf" | "obj";
  animations: string[];
  embeddedTextures: number;
  externalTextures: string[];
  missing: string[]; // missing: buffers + images
  specGloss: boolean;
}
export interface ScanReport {
  root: string;
  tree: TreeNode;
  models: ScanModel[];
  unsupported: string[];
  unusedImages: string[];
  skippedDeep: number;
}
export async function scanEntries(entries: PackageEntry[], root: string): Promise<ScanReport>;
export const isUnsupported3d: (path: string) => boolean;
```

GLB: read `data.slice(0, 20)` then `data.slice(20, 20 + jsonLen)` only. Animation names fall back to `Animation N`. Image paths are resolved with `FileSet.find(uri, modelPath)`. `unusedImages` = image files in range not resolved by any model.

- [ ] Unit tests: (a) `bee/source/x.glb` (Fox with 1 animation-named clips) + `bee/textures/a.png` → one model, animations = Fox clip names, embeddedTextures 1, unusedImages `["textures/a.png"]`; (b) split Fox (`source/scene.gltf`, `source/scene.bin`, `textures/tex_0.png`, uri rewritten to `../textures/tex_0.png`) → externalTextures `["textures/tex_0.png"]`, missing `[]`; (c) gltf without its .bin → missing contains `scene.bin`; (d) `a/model.glb`, `b/model.glb`, `c/model.fbx` → 2 models, unsupported `["c/model.fbx"]`; (e) `1/2/3/4/deep.glb` → skippedDeep 1, models `[]`; (f) GLB with garbage BIN chunk → scan succeeds; (g) obj + mtl with `map_Kd tex.png` present → externalTextures `["tex.png"]`; (h) specGloss glb → `specGloss: true`.
- [ ] Fail → implement → pass → commit `feat(editor): scan picked model folders (models, animations, textures)`.

### Task 3: Pack a chosen model

**Files:** Modify `src/editor/modelPackage.ts` (`packModel`); Test `tests/unit/modelPackage.test.ts`.

**Interfaces:** `packModel(files: Iterable<File>, opts?: { main?: string }): Promise<PackedModel>`; `main` is a `PackageEntry.path`; unknown path → `ModelPackageError`.

- [ ] Test: two GLBs `a/model.glb` (Fox) and `b/other.glb` (a GLB with a distinct JSON `asset.generator`) → with `{ main: "b/other.glb" }` the result's JSON has that generator. Fail → implement → pass → commit (with Task 4 is fine).

### Task 4: Scan dialog and when to ask

**Files:** Create `src/ui/ScanDialog.tsx`; Modify `src/editor/store.ts` (`askScan`), `src/editor/App.tsx`, `src/editor/controller.ts` (`uploadModel`, `packWithCompanions`), `src/editor/inspector/Inspector.tsx`, `src/editor/dropPaste.ts`, `src/i18n/tr.ts`, `src/i18n/en.ts`; Test `tests/e2e/editor.spec.ts`.

**Interfaces:**

- `store.askScan(report: ScanReport): Promise<string | null>` (chosen model path, null = cancel); `store.scan: ScanState | null` rendered by `<ScanDialog state={store.scan} t={...} />`.
- `controller.uploadModel(files: File | Iterable<File>, opts?: { folder?: boolean }): Promise<void>`; Inspector folder input and folder drops pass `{ folder: true }`; a picked `.zip` counts as folder. Dialog `role="dialog"`, `data-testid="scan-dialog"`, radios per model (`name="scan-model"`, first checked), buttons "Yükle" (disabled without models) / "Vazgeç". Tree rendered with `├─ └─ │` prefixes in a monospace block, each model line suffixed by its summary (`3 animasyon (a, b, c) · 4 gömülü doku`), warnings: unsupported files, missing files, specGloss ("eski malzeme biçimi, yaklaşık çevrildi"), unused images ("modelin içinde zaten var"), skippedDeep.
- `dropFiles` returns `{ files: File[]; folder: boolean }` (folder = any dropped entry is a directory).

- [ ] e2e tests: (1) folder pick of `bee/source/Flying.glb` + `bee/textures/x.png` → scan dialog shows "Flying.glb" and "textures" → Yükle → model loads; (2) folder with `a/model.glb` (Fox) and `b/model.glb` (Box) → choose second radio → loaded model has Box mesh names; (3) cancel → record model unchanged, no toast; (4) `model-file` pick of a single Fox.glb → no scan dialog; (5) `model-file` pick of `x.fbx` → scan dialog with Yükle disabled; (6) folder with only images → no dialog, "Model bulunamadı" toast.
- [ ] Fail → implement → pass. Run full: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npx playwright test`.
- [ ] Commit `feat(editor): show a folder summary before loading and let the user pick the model`.
