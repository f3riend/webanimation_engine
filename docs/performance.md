# Performance

Measured 2026-12-07 with `npm run perf` (`tests/perf/perf.spec.ts`). Legacy = `legacy/main3.js` in the
harness (three r135, jQuery, ScrollSmoother). New = the production ESM build (`dist/allinone3d.js`).

Setup: Chromium (Playwright), software WebGL (SwiftShader), 1280×720, DPR 1. Both pages have 5000 px of content,
the same model and HDRI, and three keyframes that change the box, the camera and **every** mesh (position, colour,
metalness). The page is scrolled top → bottom in 240 animation frames, then given 1.5 s for the smoothing tail.
Numbers are renderer-process `ScriptDuration` / `TaskDuration` from CDP `Performance.getMetrics`, divided by the
frames counted with `requestAnimationFrame`. SwiftShader runs WebGL on the CPU, so draw calls show up as script
time and the absolute values are far higher than on a GPU. Compare the ratios, not the milliseconds.

| Model                                        | Script / frame (legacy → new) | Task / frame (legacy → new) | Idle script ms/s (legacy → new) | JS heap MB (legacy → new) |
| -------------------------------------------- | ----------------------------- | --------------------------- | ------------------------------- | ------------------------- |
| Fox (1 mesh, skinned, 3 clips)               | 19.6 → **13.4** ms (−32 %)    | 20.8 → 14.1 ms              | 24.0 → **20.3**                 | 8.8 → 8.9                 |
| two-boxes OBJ (2 meshes, no clips)           | 32.1 → **10.6** ms (−67 %)    | 33.4 → 11.2 ms              | 16.3 → **2.7**                  | 7.7 → 7.3                 |
| ultimate_monsters_pack (266 meshes, skinned) | 380.4 → **180.5** ms (−53 %)  | 383.8 → 182.0 ms            | 137.3 → **24.1**                | 26.3 → 14.7               |

Idle = 3 s with no scrolling. If the active keyframe has a glTF clip enabled, both versions keep animating it, so
idle work is expected there. With no clip (OBJ row) the new runtime renders nothing (`tests/e2e/viewer.spec.ts` asserts the render counter
stays flat); the remaining ~3 ms/s comes from the browser/GSAP ticker, not from rendering. The legacy one renders
every frame forever.

Where the time goes in the new runtime: per frame, `applyState()` samples one Float64Array (no allocation, no
name lookups, no `needsUpdate`), and the rest is three.js rendering (shadow pass + main pass) and skinning. The
legacy code also deep-copied every point's `subs` (`JSON.parse(JSON.stringify)`), searched each mesh by name
(`getObjectByName` traverses the scene), set `material.needsUpdate` and resized the renderer on every update,
logged to the console, and ran a render loop permanently.

## Bundle size (`npm run build`)

| Bundle                                                                   | raw      | gzip         |
| ------------------------------------------------------------------------ | -------- | ------------ |
| Viewer ESM (`allinone3d.js` + static chunks, three.js and GSAP included) | 787.3 kB | **215.6 kB** |
| Lazy chunks (editor, OBJ loader)                                         | 116.5 kB | 31.4 kB      |
| Viewer IIFE (`allinone3d.iife.js`)                                       | 784.1 kB | 214.7 kB     |
