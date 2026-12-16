# AllInOne3D

Scroll-driven 3D for ordinary web pages. Site owners place their own 3D model in a box on the page and keyframe
it with a visual editor. When visitors scroll, the box's position, size, rotation and opacity animate, along with
the camera, each mesh's position and material, the light preset and the model's animation clip.

- **No install, no backend.** Load it from a CDN with one `<script>`. The editor hands you the scene as
  **JSON**; you store it wherever you like (your database, a file, a CMS field) and pass it back for visitors.
- **Viewer**: about 227 kB gzip including three.js and GSAP. No framework, no global CSS, no global DOM ids.
  Each element lives in its own shadow root, and several elements can run on one page.
- **Editor**: a lazily loaded chunk that visitors never download (Preact + Tailwind inside Shadow DOM, so the
  page's CSS and the editor's cannot affect each other). Turkish and English UI.
- **Models**: `.glb` / `.gltf` (also Draco, Meshopt, KTX2), `.obj` + `.mtl`; uploads also accept `.fbx`, whole
  folders and `.zip` files and are packed into one self-contained `.glb` in the browser.

MIT licensed. Turkish guide: [`docs/CDN.md`](docs/CDN.md) · data format: [`docs/DATA.md`](docs/DATA.md) ·
roadmap: [`docs/PROGRESS.md`](docs/PROGRESS.md).

## Quick start (CDN)

```html
<script type="module">
  import { mount } from "https://cdn.jsdelivr.net/gh/f3riend/webanimation_engine@v0.2.0/dist/allinone3d.js";

  // Visitors: give back the JSON you stored
  const json = await fetch("/api/scenes/hero-3d").then((r) => (r.ok ? r.json() : null));
  await mount({ id: "hero-3d", data: json });
</script>
```

The editor page is the same call with `mode: "editor"` and an `onSave` callback:

```js
await mount({
  id: "hero-3d",
  mode: "editor",
  data: json, // null / omitted for a new scene
  model: "https://example.com/models/bee.glb", // starting model for a new scene
  onSave: async (json) => {
    // Called after edits settle. Store the JSON however you like; throw to show "could not save".
    const res = await fetch("/api/scenes/hero-3d", { method: "PUT", body: JSON.stringify(json) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  },
  uploadModel: async (file) => {
    // Needed for model uploads: store the .glb and return its public URL (see "Models" below).
    const body = new FormData();
    body.append("file", file);
    return (await (await fetch("/api/models", { method: "POST", body })).json()).url;
  },
});
```

Serve the page over HTTP (`npx serve .`); ES modules do not run from `file://`. Always pin a version tag
(`@v0.2.0`); `@main` may be served stale from the CDN cache.

### Classic `<script>` (viewer only)

```html
<script src="https://cdn.jsdelivr.net/gh/f3riend/webanimation_engine@v0.2.0/dist/allinone3d.iife.js"></script>
<script>
  fetch("/api/scenes/hero-3d")
    .then((r) => r.json())
    .then((json) => AllInOne3D.mount({ id: "hero-3d", data: json }));
</script>
```

IIFE builds cannot split code, so `mode: "editor"` throws a descriptive error in this build.

## The data (JSON)

```json
{
  "version": 2,
  "id": "hero-3d",
  "model": "https://example.com/models/bee.glb",
  "hdri": "",
  "options": { "rotateEnabled": true },
  "keyframes": [
    { "progress": 0, "box": {}, "camera": {}, "meshes": {}, "lighting": "studio", "animation": null }
  ]
}
```

Store it as text or a JSON column; it is the only thing you need to keep per element. Field reference:
[`docs/DATA.md`](docs/DATA.md), JSON Schema: [`schema/scene-data.v2.json`](schema/scene-data.v2.json). Everything
read back is validated (invalid keyframes are dropped, mesh links other than http(s), `mailto:`, `tel:` and
relative links are removed). Older data (version 1 scene documents, the legacy backend row) is converted
automatically; `parseSceneData()` / `toSceneData()` are exported for migrations.

| Callback / method                              | When                                                                                       |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `onSave(json)`                                 | editor: after edits settle (debounced) and on `el.save()`. Return a promise to be awaited. |
| `onChange(json)`                               | every edit, not debounced (to keep a variable or form field in sync)                       |
| `onSaveError(error, json)`                     | `onSave` threw / rejected                                                                  |
| `el.getData()`                                 | the current JSON (a copy)                                                                  |
| `el.on("change" \| "save" \| "saveError", fn)` | the same events after `mount()`; returns an unsubscribe function                           |
| `el.save()`                                    | save now instead of waiting for the debounce                                               |

Without `data`, `onSave` and `storage`, scenes are kept in this browser's localStorage: handy for trying the
editor, not for a real site.

## Options

| Option                              | Default         |                                                                    |
| ----------------------------------- | --------------- | ------------------------------------------------------------------ |
| `id`                                | (required)      | element id; one JSON per id                                        |
| `data`                              | –               | the stored JSON (object or string); omitted / null for a new scene |
| `onSave`, `onChange`, `onSaveError` | –               | see above                                                          |
| `mode`                              | `"viewer"`      | `"viewer"` or `"editor"`                                           |
| `model`, `hdri`                     | –               | used when the element has no data yet                              |
| `uploadModel`                       | –               | editor: stores an uploaded model (one `.glb`), returns its URL     |
| `allowModelUpload`                  | `true`          | editor: set `false` to hide model uploads                          |
| `models`, `hdris`                   | `[]`            | editor: choices for the model / HDRI selects                       |
| `onAddElement`                      | –               | editor: shows "Add element"; your page decides the new id          |
| `onRemoveElement`                   | –               | editor: an element was removed in the layers panel                 |
| `container`                         | `document.body` | the box is positioned in this element's coordinate space           |
| `scrub`                             | `0.8`           | scroll smoothing in seconds (`true` = none)                        |
| `locale`                            | `"tr"`          | `"tr"` or `"en"`                                                   |
| `decoderPaths`                      | public CDNs     | `{ draco, basis }` decoder folders for compressed glTF             |
| `storage`                           | –               | advanced: a `StorageAdapter` instead of `data` + `onSave`          |
| `zIndex`, `debug`                   | –               |                                                                    |

`mount()` returns `{ id, mode, ready, refresh(), inspect(), destroy(), getData(), save(), on() }`.
`destroy()` removes listeners, the ScrollTrigger, the GSAP timeline, the WebGL context and the DOM.

## Models

Loaded from URLs: glTF (`.glb`, `.gltf` with external or embedded resources, Draco / Meshopt / KTX2 compressed)
and OBJ (+ MTL); legacy `KHR_materials_pbrSpecularGlossiness` materials are converted approximately. The model's
server must allow CORS; GitHub `blob` and Dropbox share links are turned into direct downloads.

Editor uploads accept a single file, several files (a `.gltf` with its `.bin` and textures, an `.obj` with its
`.mtl` and textures, an `.fbx` with its textures), a folder or a `.zip`. A folder or `.zip` first shows a summary
(tree up to 4 levels, models with their animations and textures, missing and unsupported files) and lets the
user choose when it holds several models. Textures above 2048 px or 4 MB in total can be scaled down to WebP.
Everything is packed into **one self-contained `.glb`** that `uploadModel` receives; the JSON then only holds the
URL you return.

Where uploads go:

- `uploadModel` given: your storage (recommended).
- no `uploadModel`, scenes in this browser (no `data`/`onSave`/`storage`): this browser's IndexedDB, for trying
  things out; the console says that visitors cannot load such a model.
- no `uploadModel` otherwise: uploads are off (the JSON must never reference a browser-local file). Model links
  still work. To embed the model in the JSON itself on purpose: `uploadModel: fileToModelDataUrl` (adds about
  4/3 of the model's size to the JSON).

## Legacy backends

`storage` accepts a `StorageAdapter` (`load`, `save`, optional `remove`). `LocalStorageAdapter`, `JsonAdapter`
(read-only) and `HttpAdapter` (the original PHP endpoint: form-encoded `action=cell|add|update|delete` with the
columns `bls_id, site_no, baslik, selected, points, path, hdriPath`) are kept for existing installations, as are
`getRecord()` and `getRow()`; they are marked deprecated. An example PHP backend lives in
[`examples/php`](examples/php) — it is an example, not part of the library.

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
