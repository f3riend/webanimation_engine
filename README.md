# AllInOne3D

Scroll-driven 3D for ordinary web pages. Site owners place their own model (glTF/GLB or OBJ + MTL) in a box on
the page and keyframe it with a visual editor. When visitors scroll, the box's position, size, rotation and
opacity animate, along with the camera, each mesh's position and material, the light preset and the glTF clip.

- **Viewer**: about 216 kB gzip, including three.js and GSAP. No framework, no global CSS, no global DOM ids.
  Each element lives in its own shadow root, and several elements can run on one page.
- **Editor**: a lazily loaded chunk (about 31 kB gzip) that visitors never download. It uses Preact and Tailwind
  inside Shadow DOM, so host-page CSS and the editor's CSS cannot affect each other.
- **Backend-agnostic**: a small `StorageAdapter` interface with localStorage, HTTP (form-encoded, compatible with
  the existing PHP endpoint) and read-only JSON implementations.

This is a TypeScript rewrite of a 6000-line jQuery/dat.GUI/ScrollSmoother script (kept in `legacy/` for reference).
Equivalence with the old behaviour is checked numerically against a recorded baseline. See
[`docs/legacy-behavior.md`](docs/legacy-behavior.md), [`docs/CHANGES.md`](docs/CHANGES.md) and
[`docs/decisions.md`](docs/decisions.md).

## Usage

### ES module (viewer + editor)

```html
<script type="module">
  import { mount, HttpAdapter } from "https://cdn.example.com/allinone3d/allinone3d.js";

  const storage = new HttpAdapter("/database3d.php");
  await mount({ id: "hero-3d", storage }); // viewer (default)

  // editor for site owners (loads the editor chunk on demand)
  await mount({
    id: "hero-3d",
    storage,
    mode: "editor",
    models: [{ name: "Glasses", path: "/models/glasses.glb" }],
    hdris: [{ name: "Studio", path: "/hdri/studio_1k.hdr" }],
  });
</script>
```

### Classic `<script>` (viewer only)

```html
<script src="https://cdn.example.com/allinone3d/allinone3d.iife.js"></script>
<script>
  AllInOne3D.mount({ id: "hero-3d", storage: new AllInOne3D.HttpAdapter("/database3d.php") });
</script>
```

IIFE builds cannot split code, so `mode: "editor"` throws a descriptive error in this build.

### Options

| Option                      | Default               |                                                          |
| --------------------------- | --------------------- | -------------------------------------------------------- |
| `id`                        | (required)            | element id (`bls_id`)                                    |
| `storage`                   | `LocalStorageAdapter` | where the scene is loaded from / saved to                |
| `mode`                      | `"viewer"`            | `"viewer"` or `"editor"`                                 |
| `model`, `hdri`             | –                     | used when the record does not exist yet                  |
| `container`                 | `document.body`       | the box is positioned in this element's coordinate space |
| `scrub`                     | `0.8`                 | scroll smoothing in seconds (`true` = none)              |
| `locale`                    | `"tr"`                | `"tr"` or `"en"` (all UI text is in `src/i18n`)          |
| `models`, `hdris`           | `[]`                  | editor: choices for the model / HDRI selects             |
| `onAddElement`              | –                     | editor: shows "Add element"; the host decides the new id |
| `onRemoveElement`           | –                     | editor: an element was removed in the layers panel       |
| `uploadModel`               | data URL              | editor: stores the uploaded model (always one `.glb`)    |
| `allowModelUpload`          | `true`                | editor: shows the model upload buttons                   |
| `onChange`, `onSave`        | –                     | `(record, row)` on every edit / after each save          |
| `onSaveError`               | –                     | `(error, record)`                                        |
| `decoderPaths`              | public CDNs           | `{ draco, basis }` decoder folders for compressed glTF   |
| `zIndex`, `siteNo`, `debug` | –                     |                                                          |

`mount()` returns `{ id, mode, ready, refresh(), inspect(), destroy(), getRecord(), getRow(), save(), on() }`.
`destroy()` removes listeners, the ScrollTrigger, the GSAP timeline, the WebGL context (`forceContextLoss`) and
the DOM.

Reading the edited data from the host page:

```js
const el = await mount({ id: "hero-3d", mode: "editor", storage });
el.getRecord(); // copy of { id, model, hdri, scene: { version, options, keyframes }, ... }
el.getRow(); // backend columns as strings: { bls_id, site_no, baslik, selected, points, path, hdriPath }
el.on("change", (record, row) => {}); // also "save" and "saveError"; returns an unsubscribe function
await el.save(); // save now instead of waiting for the debounce
```

### Models

glTF (`.glb`, `.gltf` with external or embedded resources, Draco / Meshopt / KTX2 compressed) and OBJ (+ MTL)
are loaded from URLs; legacy `KHR_materials_pbrSpecularGlossiness` materials are converted approximately. Editor
uploads accept a single file, several files (a `.gltf` with its `.bin` and textures, an `.obj` with its `.mtl` and
textures, an `.fbx` with its textures), a folder or a `.zip`; they are packed in the browser into **one
self-contained `.glb`** before `uploadModel` receives them, so a stored model never depends on companion files.
A picked folder or `.zip` first shows a summary (tree up to 4 levels, models with their animations and textures,
missing and unsupported files) and lets the user choose when it holds several models. Textures above 2048 px or
4 MB in total can be scaled down and stored as WebP (`EXT_texture_webp`) before the model is saved.
Models can also be dropped onto the page (files, folders, links) or pasted as a link (Ctrl+V). Without
`uploadModel`, records kept in `LocalStorageAdapter` reference the GLB in IndexedDB (`local-model:…`), because
localStorage holds only ~5 MB; other adapters get a data URL. GitHub `blob` and Dropbox share links are turned
into direct downloads; a remote server must allow CORS.
A PHP + MySQL backend (storage endpoint, upload endpoint, example page) is in [`examples/php`](examples/php).

### Storage contract

`HttpAdapter` posts `application/x-www-form-urlencoded` to one endpoint:

| `action`         | fields                                                      | response                                                     |
| ---------------- | ----------------------------------------------------------- | ------------------------------------------------------------ |
| `cell`           | `bls_id`                                                    | the row (object or 1-element array), empty body when missing |
| `add` / `update` | `bls_id, site_no, baslik, selected, points, path, hdriPath` | the stored row                                               |
| `delete`         | `bls_id`                                                    | any 2xx                                                      |

`points` carries the scene as opaque JSON (`{ version: 1, options, keyframes }`, see `src/types.ts`).
Keyframes store normalised scroll progress (0–1), not pixels.

## Editor

- **Layout mode** (default): drag or resize the box (8 handles). The camera is never touched (orbit is off and
  drag events never reach OrbitControls).
- **Scene mode** (double-click the box): orbit the camera, pick meshes (list or click), move them with the gizmo,
  and edit material and link. Page scroll is locked.
- Leaving scene mode, finishing a drag and committing a field each save a keyframe at the current scroll
  position. Within ±10 px of an existing keyframe it is updated, otherwise a keyframe is inserted.
- Timeline bar: a scroll slider, draggable keyframe markers (10 px minimum gap, keyboard: ←/→, Shift for larger
  steps) and the keyframe list.
- Saves are debounced and show a toast. Destructive actions use an in-page confirm dialog (no `alert`, `confirm`
  or `prompt`).

## Architecture

```
src/
  index.ts            mount() – public API
  instance.ts         one element: owns box, scene, timeline, render loop; applyState() is the only writer
  runtime/            scene3d (renderer, viewport-region rendering), loaders, lighting presets,
                      meshRegistry (stable keys), animationDirector (single clip controller), interaction
  timeline/           buildTimeline (flat Float64Array channels), segments (discrete values),
                      normalize, keyframes (editing rules), scrollBinding (the ONLY GSAP import)
  box/                page-space DOM box with its own shadow root
  storage/            adapters + wire format
  editor/ (lazy)      modes, dragResize, controller, inspector, timeline bar, panels
  ui/                 tokens + components (Tailwind, adopted into shadow roots)
  i18n/               tr (default), en
```

Per frame, nothing is allocated, logged or looked up by name. Each instance has one GSAP timeline and one
ScrollTrigger. Rendering happens only when something changed (scroll, active clip, easing, orbit damping), and
pauses when the box is off-screen. Animating the box size never reallocates the drawing buffer: it renders into a
viewport region of a grow-only buffer.

## Development

```bash
npm ci
npx playwright install chromium

npm run dev          # demo (http://localhost:5173) + test pages
npm run lint         # eslint (strictTypeChecked) + prettier
npm run typecheck
npm test             # unit tests (vitest)
npm run build        # dist/: ESM + lazy chunks, IIFE, size report
npm run test:e2e     # playwright: legacy-baseline equivalence, viewer, editor, build smoke tests
npm run test:php     # examples/php on PHP's built-in server + SQLite (needs php 8.2+, PHP_BIN to override)
npm run build:demo   # static demo in dist-demo/
```

The demo stores elements in localStorage. Use `?mode=viewer` to see what visitors get and "Demoyu sıfırla" to
reset it.

### Performance

`LEGACY_ASSETS_DIR=/path/to/models npm run perf` compares script time per scroll frame and idle CPU with the legacy
script (results: [`docs/performance.md`](docs/performance.md)).

### Legacy baseline

`npm run legacy:baseline` runs the untouched legacy script in a backend-free harness (`legacy/harness`) and records
`baseline/legacy.baseline.json`. `tests/e2e/baseline.spec.ts` replays every stop against the new runtime.

## Licence notes

Test assets and their licences are listed in [`ASSETS.md`](ASSETS.md). Large demo models are not part of the
repository; performance runs read them from `LEGACY_ASSETS_DIR` (see `.env.example`).
