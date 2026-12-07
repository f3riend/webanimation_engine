# Decisions

Versions were checked with `npm view <pkg> version` on 2026-12-07 and are pinned exactly in `package.json`.

## Toolchain

| Package                               | Version                   | Note                                                                                                                                    |
| ------------------------------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| three / @types/three                  | 0.187.0                   | r135 → r187 migration, see below                                                                                                        |
| gsap                                  | 3.15.1                    | bundled; ScrollTrigger only                                                                                                             |
| preact                                | 10.29.8                   | editor chunk only (see below)                                                                                                           |
| vite                                  | 8.4.1                     | library + demo build                                                                                                                    |
| typescript                            | **6.0.3**                 | `latest` is 7.0.2, but `typescript-eslint@8.74.0` requires `>=4.8.4 <6.1.0`. A type-aware linter matters more than the newest compiler. |
| tailwindcss / @tailwindcss/vite       | 4.3.5                     | editor UI                                                                                                                               |
| vitest / happy-dom                    | 5.1.2 / 21.0.4            | unit tests                                                                                                                              |
| @playwright/test                      | 1.65.2                    | e2e + legacy baseline                                                                                                                   |
| eslint / typescript-eslint / prettier | 10.16.0 / 8.74.0 / 3.10.2 | `strictTypeChecked`                                                                                                                     |

## Drag & resize: own Pointer Events implementation (not interact.js)

interact.js **is** maintained (1.10.29, published 2026-11-22), so it was evaluated first. Rejected because:

1. The box is positioned with a transform (`translate(x,y) rotate(r)`) in page space, not with `left/top`.
   interact.js only reports deltas, so the state model, clamping and rotation still have to be written by hand.
   The library would only replace ~40 lines of pointer bookkeeping.
2. Button routing: left = move/resize, right = rotate-and-release (legacy). interact.js filters buttons per
   interactable; mixing that with our own right-button handler on the same element is more fragile than one
   `pointerdown` switch.
3. The eight handles live inside the box's shadow root. `setPointerCapture` works across shadow boundaries
   without any configuration.
4. Size: about 2 kB vs about 30 kB min+gzip, in a chunk that every editor session downloads.

Implementation: `src/editor/dragResize.ts`. It uses `setPointerCapture`, `touch-action: none` on handles, an
8-direction resize with a minimum size, and `stopPropagation` so no event ever reaches OrbitControls (see the
camera-drag acceptance test).

## Editor UI: Preact, lazy chunk only

- The viewer has no UI framework: it uses plain DOM and one shadow root per box.
- The editor UI (panels, inspector, timeline, dialogs) is Preact 10.29.8 (~4 kB gz), loaded with `import()` only
  when `mode: "editor"`. Visitors never download it.
- Preact 11.3.0 is the newest release, but it came out 2 days before this decision. 10.x is the mature
  line with the broadest tooling support.
- JSX is compiled by Vite's built-in transformer (`jsxImportSource: "preact"` in tsconfig), with no Babel preset.

## Tailwind inside Shadow DOM

The editor UI renders into a shadow root, so host-page CSS cannot leak in and ours cannot leak out. Tailwind v4
emits `@property` rules (shadows, rings, transforms, gradients). **`@property` is ignored inside shadow roots**:
it only registers at document level.

Chosen path:

1. Tailwind is compiled at build time into a string (`?inline`) that is never injected into the page.
2. The string is split at runtime (`src/ui/styles.ts`):
   - `@property` rules → one `<style data-s3d-properties>` in `document.head`. These only register
     `--tw-*` custom properties with their initial values; they cannot style any host element. If the host also
     uses Tailwind v4, the registrations are identical.
   - everything else → a constructed `CSSStyleSheet` attached with `adoptedStyleSheets` to every editor shadow
     root (one parse, shared).
3. Preflight stays enabled. Inside the shadow root it only resets our own elements.

A prefix (`s3d:`) with preflight off was the fallback; it was not needed.

## GSAP isolation

Only `src/timeline/scrollBinding.ts` imports GSAP. Per instance it creates **one** timeline that tweens one proxy
`{ progress }` from 0 to 1 (linear), and **one** ScrollTrigger (`start: 0, end: "max", scrub`) driving it. Everything
else (sampling, discrete values, rendering) consumes a plain number, so GSAP can be swapped by rewriting one file.

Tweening a single progress value is equivalent to tweening every channel: all channels are linear in the
keyframe-local `t`, and the scrub smoothing acts on the playhead.

## Rendering

- One render path: the ScrollTrigger callback only stores the progress and sets a dirty flag. A
  `requestAnimationFrame` loop runs only while something is dirty or a continuous source is active (animation
  mixer, orbit damping, rotate-and-release easing). Otherwise it stops: zero CPU when idle.
- An IntersectionObserver pauses rendering for off-screen boxes.
- **Box size animation**: resizing the WebGL drawing buffer on every scroll frame reallocates it. Instead the canvas
  keeps a buffer at the largest size seen (grow-only). The CSS size of the canvas equals that buffer, the box
  clips it (`overflow: hidden`), and each frame renders with `setViewport/setScissor` into the top-left `w×h`
  region with `camera.aspect = w/h`. The picture is pixel-identical to a resized canvas, with zero
  reallocations during scroll. `renderer.setSize` runs only when the box grows beyond the buffer (editor resize,
  window DPR change).

## No ResizeObserver

The box size is always set by the runtime (timeline or editor), never by page CSS, so its size changes are known
where they happen (`Instance.applyBox` → `Scene3D.setSize`, a no-op when nothing changed). A ResizeObserver would
only report changes we made ourselves. Window resizes only re-check the device pixel ratio.

## Colour management (r135 → r187)

The legacy renderer had no colour management. Hex colours (materials, lights) were used as **linear** values, and
`getHexString()` returned linear hex. In r187, `Color.setHex`/`getHexString` work in sRGB.

- Stored colours are sRGB hex (`#rrggbb`), what the colour picker shows.
- Interpolation happens in linear RGB (`timeline/interpolate.ts`), which is numerically what the legacy did.
- `tools/legacy-to-new.ts` treats legacy hex values as linear, so converted scenes look the same.
- Light preset colours are applied as linear values (`LinearSRGBColorSpace`), as before.
- `renderer.outputColorSpace = SRGBColorSpace`, ACES Filmic, exposure 1. Legacy only switched to sRGB output after
  the HDRI loaded, which is the steady state that is compared.
- `physicallyCorrectLights` no longer exists. Physical units are the default since r155, and the legacy already
  ran in physical mode, so intensities carry over (recalibration: `docs/CHANGES.md`).
- WebGL2 only (r163+). Addons are imported from `three/addons/...`.

## Stable mesh identity

`traversalIndex:name/path` (for example `3:Scene/Truck/wheel_L`), computed once when the model loads
(`runtime/meshRegistry.ts`). It replaces `Object3D.id`, which depends on load order. Each mesh's material is
cloned once at registration, so per-mesh colour/metalness/roughness edits cannot leak to other meshes that share
a material.

## Storage

`StorageAdapter { load(id), save(record) }` with three implementations:

- localStorage, for the demo.
- HTTP: form-encoded `action=cell|add|update` against the unchanged PHP endpoint, configured by option. The
  demo reads `VITE_S3D_ENDPOINT`.
- read-only JSON, for static deployments.

The legacy `FetchAdapter` sent JSON; the brief specifies form-encoded, and that was used. The scene (format
`version: 1`) travels in the `points` column as opaque JSON.

## Box easing (found while reproducing the baseline)

The legacy box `fromTo` tweens set no `ease`, so GSAP's default `power1.out` applied per segment, while the 3D
values were lerped linearly with the trigger progress. The baseline confirms this: at local t = 0.3287 the box
sits at 1-(1-t)² = 0.549 of the segment. The rewrite keeps it: `buildTimeline.ts` eases the six box channels
with power1.out and the 3D channels stay linear. Both still come from one sampled progress value, so they stay in sync.

## Lighting calibration

The baseline comparison (`tests/e2e/baseline.spec.ts`, soft check) gives a mean absolute RGB difference inside the box,
over non-background pixels, of 1–21 for `box` and 9–14 for `obj`, on a 0–255 scale. The residue comes from
anti-aliasing, a slightly stronger specular highlight and the test page background. `fox` reaches 13–52 because
the animated pose depends on time. Since the light intensities and colour handling carry over (see
"Colour management"), `INTENSITY_SCALE` stays 1. No preset needed recalibration.

## Initial scroll position

`scrollBinding.snap()` derives the progress from the live scroll position (`st.scroll()` against `start`/`end`).
`st.progress` can be stale right after a refresh, and the first test run caught exactly that. Until the user
interacts (wheel, touch, pointer, key), every ScrollTrigger refresh snaps without smoothing, so browser scroll
restoration does not animate from 0.
