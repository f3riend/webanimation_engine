# FBX + texture shrink Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upload `.fbx` models (with animations and textures) and offer to shrink oversized textures to ≤2048 px WebP.

**Architecture:** FBX is parsed by three's FBXLoader in the lazy editor chunk, materials are converted to MeshStandardMaterial and exported through the existing GLTFExporter path. Texture shrinking rewrites a GLB in place (images re-encoded, BIN rebuilt) with an injectable encoder so the GLB surgery is unit-testable.

**Tech Stack:** three r187 (FBXLoader, GLTFExporter), createImageBitmap + canvas, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-16-fbx-and-texture-shrink-design.md`

## Global Constraints

- Shrink thresholds: ask when total embedded image bytes > 4 MiB or any side > 2048 px. Target: longest side ≤ 2048, WebP quality 0.85.
- Skip shrinking for GLBs with `EXT_meshopt_compression`, `KHR_texture_basisu`, or any buffer other than the BIN chunk.
- FBX code must not enter the viewer bundle (dynamic import only).
- New user-visible text in tr + en.

## Review Focus

- FBX whose textures are referenced by absolute author paths → found by file name. Covered by the fixture (FileName is `C:\author\…`).
- FBX texture missing → model still loads, texture listed in the missing toast. E2E with only `quad.fbx` picked as a file.
- Browser without WebP encoding → `convertToBlob` returns PNG; image only resized, mime kept. Unit test with an encoder returning the original mime.
- Re-encoded image larger than the original and not resized → original kept. Unit test.
- Geometry bytes unchanged after BIN rebuild. Unit test compares accessor bytes.

---

### Task 1: FBX → GLB and FBX in the folder summary

**Files:** Create `src/editor/fbx.ts`; Modify `src/editor/modelPackage.ts` (MAIN_EXT gets `"fbx"` last, accept list, `packModel`), `src/editor/folderScan.ts` (fbx not unsupported; `scanFbx`), `src/editor/controller.ts` (`modelFileExtension`); Add `test-assets/models/quad-fbx/` + `ASSETS.md` row; Tests `tests/unit/folderScan.test.ts`, `tests/e2e/editor.spec.ts`.

**Interfaces:**

- `parseFbx(data: ArrayBuffer, texture: (name: string) => string | null): Promise<{ root: Object3D; clips: AnimationClip[]; embedded: number; found: string[]; missing: string[] }>` — `texture` returns a URL for a referenced file name or null (then a 1×1 placeholder is used and the name goes to `missing`); waits until all textures settled.
- `toStandardMaterials(root: Object3D): void` — Phong/Lambert → MeshStandardMaterial (color, map, normalMap, emissive, emissiveMap, alphaMap, opacity, transparent, side; roughness = √(2/(shininess+2)), metalness 0).
- `ScanModel.format` becomes `MainExt` incl. `"fbx"`.

- [ ] Unit (folderScan): `quad.fbx` + `textures/checker.png` → model `{ format: "fbx", animations: ["bounce"], externalTextures: ["textures/checker.png"], missing: [] }`; without the png → `missing: ["checker.png"]`; `x.fbx` no longer in `unsupported`.
- [ ] E2E: folder `quad-fbx` → summary shows "bounce" → Yükle → meshes `"fbx_quad"`, animation clip names include "bounce"; `quad.fbx` alone via `model-file` → missing-textures ask appears with `checker.png`.
- [ ] Implement, all green.

### Task 2: Texture shrink

**Files:** Create `src/editor/textureShrink.ts`; Modify `src/editor/controller.ts` (`offerShrink` after `offerOptimize`), i18n; Tests `tests/unit/textureShrink.test.ts`, e2e.

**Interfaces:**

```ts
export const SHRINK_MAX_SIDE = 2048;
export const SHRINK_MAX_BYTES = 4 * 1024 * 1024;
export interface TextureStats {
  count: number;
  bytes: number;
  maxSide: number;
}
export function imageSize(bytes: Uint8Array): { width: number; height: number } | null; // PNG, JPEG, WebP
export function textureStats(glb: Uint8Array): TextureStats;
export function shouldShrink(glb: Uint8Array): boolean; // thresholds + skip rules
export type Encoder = (
  bytes: Uint8Array,
  mime: string,
  maxSide: number,
) => Promise<{ bytes: Uint8Array; mime: string } | null>;
export async function shrinkTextures(
  glb: Uint8Array,
  encode?: Encoder,
): Promise<{ glb: Uint8Array<ArrayBuffer>; before: number; after: number }>;
```

WebP results set `textures[i].extensions.EXT_texture_webp = { source }`, delete `textures[i].source`, add the extension to `extensionsUsed` and `extensionsRequired`.

- [ ] Unit: imageSize on generated PNG (64×64) and a minimal JPEG SOF; `textureStats(Fox)`; `shouldShrink` false for Fox, true when an image is 3000 px (fake header) ; `shrinkTextures` with a fake encoder returning 10 WebP bytes → JSON wiring as above, accessor bytes identical, BIN smaller; encoder returning bigger bytes without resize → unchanged; encoder returning same mime → no WebP extension.
- [ ] E2E: split Fox with its texture replaced by a 2500×2500 PNG → "Dokular büyük" ask → Küçült → stored GLB JSON uses `EXT_texture_webp`, model loads (meshes `"fox"`).
- [ ] Implement, all green; full lint/typecheck/unit/build/e2e.
