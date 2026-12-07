# Legacy behaviour inventory (`legacy/main3.js`)

Source of truth: `legacy/main3.js` (= `documents/js/main3_clean.js`, 6089 lines). Line numbers refer to that file.
This document is the behaviour contract for the rewrite. Each item is tagged:

- **KEEP**: must survive unchanged (covered by the baseline or a test).
- **CHANGE**: intentional behaviour change, listed in the phase report.
- **BUG**: defect; the fix is an acceptance criterion.
- **DROP**: dead code or a debug feature, removed without replacement (each one is listed in a report).

## 1. Module-level setup

| # | Behaviour | Lines | Tag |
|---|-----------|-------|-----|
| 1.1 | `ScrollSmoother.create({ wrapper: "#smooth-wrapper", content: "#smooth-content", effects: true, normalizeScroll: true })` at import time. The whole page lives in a fixed wrapper. | 16–23 | CHANGE: ScrollSmoother is removed; smoothing comes from `scrub: <number>` |
| 1.2 | `pageHeight = scrollHeight - innerHeight` is computed once at import and again on window `resize`. Points store **pixels** (`pertence`), so changing the page height silently shifts every keyframe. | 113–122 | CHANGE: normalised progress 0–1 |
| 1.3 | `scrollPertence` (px) is driven by a hidden `span.slideElement` tween with `scrub: 1` over the whole page. It is a string (`toFixed`) and lags the real scroll position by about 1 s. | 141–165 | BUG |
| 1.4 | Timeline slider `#slider` (`input[type=range]`, width = pageHeight px) maps to `window.scrollTo(0, value)` on input. The `#timeline` element's `scrollLeft` follows the scroll position. | 170–187 | KEEP (as a timeline bar) |
| 1.5 | Global DOM ids/classes: `#smooth-wrapper`, `#smooth-content`, `#slider`, `#points`, `#timeline`, `.layers`, `.points > input`, `.draggable`, `.dlayers`, `#addPoint`, `#removePoint`, `#clear`, `#rotate`, `#hdri`, `#x`… `#opacity`. `#rotate`, `#hdri` and `#x`… do not exist in `index.html`. | many | BUG: no globals |
| 1.6 | `createScrollElement()` is called once in this file. The task brief mentions a second call in the original `main3.js`. | 185 | n/a |
| 1.7 | `ADD ELEMENT` button exists in HTML but has **no handler** in `main3.js` (presumably wired in PHP). | — | KEEP as a feature (multi-instance) |

## 2. Construction and loading

| # | Behaviour | Lines | Tag |
|---|-----------|-------|-----|
| 2.1 | `new AllInOne3d(id, no, path, hdriPath, texturePath, isNew, options)`; `texturePath` unused; `isNew` → `adapter.create`. | 197–322 | CHANGE: `mount({...})` |
| 2.2 | Default adapter `LocalStorageAdapter`, key `AllInOne3d_<id>`, record `{bls_id, site_no, baslik, selected, points, path, hdriPath}`. `load` of a missing key returns a default record (`selected:false, points:[]`). `create` never overwrites. | 33–69 | KEEP (as adapter) |
| 2.3 | `FetchAdapter`: `POST` **JSON** body `{action:"cell"|"add"|"update", ...record, points: JSON.stringify(points)}`; response may be an object or a 1-element array. The PHP contract described in the brief is **form-encoded**. The file's last line instantiates with `FetchAdapter("database3d.php")`. | 81–108, 6084–6089 | Open question (encoding) |
| 2.4 | `loadData()` → `selected = data.selected == "1" \|\| data.selected === true`; `points` used as an array (the localStorage adapter stores real arrays; the PHP path is expected to return parsed JSON). Errors are swallowed unless `debug`. | 6010–6025 | KEEP |
| 2.5 | `updateData()` saves the whole record; after saving, `selected = updated.selected == "1"` (so a boolean `true` survives only through loose equality). No debounce; called many times per interaction. | 6027–6048 | CHANGE: debounced save + toast |
| 2.6 | Element: `div#<id>.draggable[title=id]`, appended to `#smooth-content`. Layer: `span#layer<id>` in `.layers`. The newest element becomes `.selected`. | 324–342 | CHANGE: no global ids |
| 2.7 | Renderer: `antialias, alpha, powerPreference high-performance`, initial size **100×100**, `pixelRatio min(dpr,2)`, ACES filmic tone mapping, exposure 1, PCF soft shadows, `physicallyCorrectLights = true`. `outputColorSpace = THREE.SRGBColorSpace` is set but **does not exist in r135** (no-op). `outputEncoding = sRGBEncoding` is only set after the HDRI loads. | 344–358, 2513 | CHANGE: r170+ colour management, recalibrate |
| 2.8 | Camera: `PerspectiveCamera(45, w/h, 0.1, 5000)`, default `(0,0,5)`. `OrbitControls` on the canvas. `TransformControls` on the canvas. | 360–411 | KEEP |
| 2.9 | If `selected`, `createGSAP()` runs **before** the model is loaded. | 375–377 | n/a |
| 2.10 | Two lighting rigs: `setupLighting(preset)` (ambient, main directional with shadow 1024², point fill (distance 50, decay 2), rim directional, hemisphere 0.4) **plus** an extra `AmbientLight(0xededed, 0.8)` and `DirectionalLight(0xffffff, 1)` at (10,11,7) that are never removed. | 383, 396–401, 2097–2166 | KEEP as preset data (recalibrated) |
| 2.11 | Load order: HDRI first (`loadHDRIONCE`, overlay "HDR Yükleniyor %"), then 800 ms + 500 ms fade, then `loadModel()`. On HDRI error, the model is still loaded after 1.5 s + 0.5 s. HDRI = `scene.environment` only, never the background. | 2436–2546 | CHANGE: one `LoadingOverlay`, parallel loads |
| 2.12 | `loadHDRI()` binds `#hdri` change (the element does not exist). | 2416–2434 | DROP |
| 2.13 | GLTF/GLB: `GLTFLoader` + overlay; `setupModel`: cast/receive shadow, camera framed on the bounding box (`pos = center + (0.5·max, 0.4·max, 1.5·max)`, `lookAt(center)`, `orbit.target = center`), mesh list, `setAnimationLoop(animate)`. | 2762–2954 | KEEP framing |
| 2.14 | OBJ: fetch the OBJ text; if it has `mtllib`, fetch `<same path>.mtl` (the `mtllib` value is **ignored**). The MTL is parsed manually (Kd, map_Kd/map_metallic/map_roughness/map_normal|map_bump `.png` only). Each mesh gets `MeshStandardMaterial({color, roughness .5, metalness .5, DoubleSide})` with maps when its **name contains** a material name; otherwise grey `0xcccccc`. `MTLLoader` is imported but unused. | 2679–2760, 2956–3203 | KEEP (+ use the `mtllib` name; CHANGE) |
| 2.15 | After every `loadModel()`: `scrollTo(scrollPertence + 8)` then 1 ms later `-8` to force ScrollTrigger callbacks. | 2909–2912 | BUG → `ScrollTrigger.refresh()` |
| 2.16 | Render loop: `setAnimationLoop` renders **every frame forever** (also off-screen), updates the mixer, TransformControls and OrbitControls. | 3600–3614 | CHANGE: dirty-flag render |
| 2.17 | `onWindowResize` sets the renderer to `this.width × this.height`, which are always **100×100**. | 3594–3598 | BUG |
| 2.18 | Debug keys: `q` logs the style/GSAP values; `e` reads `localStorage.clone` and applies it to the camera (throws if missing). Bound on `window` for every instance, also in viewer mode. Space/arrow keys rebuild the animation GUI. | 3522–3592 | DROP (debug) |
| 2.19 | Listeners are added to `window`/`document` per instance and never removed (`resize`, `keydown`, `scroll`, `mousemove`, `mouseup`, `touchmove`, `touchend`, `#points` mousemove/mouseup, buttons). A `setInterval(2000)` runs forever. | 433–1139 | BUG |

## 3. Scroll timeline (runtime)

| # | Behaviour | Lines | Tag |
|---|-----------|-------|-----|
| 3.1 | `createGSAP()` resets `left/top` to 0, empties `#points`, `killTweensOf(element)` (**does not kill the ScrollTriggers**: triggers from previous calls leak and keep firing). | 4374–4382 | BUG |
| 3.2 | For each pair `(p[i], p[i+1])`, one `gsap.fromTo(element, {x,y,width,height,opacity,rotate}, {…, scrollTrigger:{scrub:true, start:"<pct>% <pct>%", end:"<pct2>% <pct2>%"}})`. The **trigger is the element itself**, so a segment's real scroll range depends on the element's layout position and size, not only on `pertence`. The baseline records the actual `start/end` of every trigger. | 4463–5006 | CHANGE: one master timeline, exact keyframe positions |
| 3.3 | Single point → `gsap.set(element, p[0])`. | 5007–5016 | KEEP |
| 3.4 | Box: page coordinates; `left:0; top:0` + `transform: translate(x,y) rotate(r)`, `width/height` px, `opacity`. | 4375, 4465 | KEEP |
| 3.5 | Every 3D update below happens **only in `onUpdate` and only when the element has the class `selected`** (the most recently created or clicked element). Other instances animate their DOM box but freeze their 3D state. | 4492 | CHANGE: all instances animate (brief §10) |
| 3.6 | Camera position: lerp `cameraX/Y/Z` (`\|\| 0`, `\|\| 0`, `\|\| 5` defaults on the start point only). | 4723–4733, 4830 | KEEP |
| 3.7 | Camera orientation: lerps `cameraMatrix`, `orbitMatrix` (written to `camera.matrix`, which is recomputed from position/quaternion anyway), Euler rotation and the raw quaternion (unnormalised lerp), then `orbit.update()`, which calls `camera.lookAt(target)`. **The net result is `lookAt(lerp(target))`**; rotation, quaternion and matrix are overwritten. | 4735–4920 | CHANGE: store position + target only (verified in the baseline) |
| 3.8 | Orbit target: lerp `target`. | 4883–4899 | KEEP |
| 3.9 | Aspect: lerp `cameraAspectRatio` (not derived from the box). `renderer.setSize(clientWidth, clientHeight)` on every update. | 4877–4915 | CHANGE: aspect = box w/h |
| 3.10 | Sub-meshes: deep-copies `subs` (`JSON.parse(JSON.stringify)`) on every update; matches by **index** in `subs` and then looks up the object by **name** (`getObjectByName`, which may return a non-mesh with the same name) or by runtime `id`; lerps position, metalness, roughness, RGB colour (8-bit rounding); sets `material.needsUpdate = true` each frame. | 4768–4828, 3434–3518 | KEEP semantics, BUG for perf |
| 3.11 | Link/newTab: `progress < 0.95` → start point's value, else the end point's value. | 4808–4815 | KEEP |
| 3.12 | Lighting preset: when **both** points have `lightingPreset`, the start point's preset is applied (lights recreated). | 4924–4936 | KEEP (start point) |
| 3.13 | `#rotate` (missing) gets `p[i+1].rotate`. | 4917 | DROP |
| 3.14 | While in scene mode (`lock == false`), every `onUpdate` re-creates jQuery UI draggable/resizable and **sets `orbit.enabled = false`**. | 4982–5001 | BUG |
| 3.15 | `enableDamping = true, dampingFactor 0.05` set in `createGSAP`. | 4450 | KEEP (damping) |

## 4. GLTF animation (four overlapping controllers)

| # | Controller | Lines | Rule |
|---|-----------|-------|------|
| 4.1 | `createGSAP` `onUpdate` (throttled 200 ms per segment) | 4495–4652 | Start point's `animation`: if enabled → `playAnimation(index, speed, loop)`; if disabled → `stopAnimation` and, 100 ms later, play the **nearest** point's animation |
| 4.2 | `window scroll` → `scrollAnimationControl()` (throttled 100 ms) | 1112–1120, 4191–4322 | Segment by `window.scrollY` vs `pertence`; outside all segments the nearest point wins; loop detection via the private `_loopCount` |
| 4.3 | `setInterval(ensureAnimationIsPlaying, 2000)` | 1122–1132, 3696–3747 | Nearest point's **index only** at **speed 1.0**; restarts a stopped animation, so "disabled" never holds for long in the viewer |
| 4.4 | `createGSAP` tail | 5020–5220 | Nearest point (or `firstPointAnimation`); otherwise clip 0 at timeScale 0.0001 ("frozen") |
| 4.5 | Data: `point.animation = {enabled,index,speed,loop,time}`. `initializePointAnimationData` fills missing ones with `{enabled:true,index:0,speed:1,loop:true,time:0}` and saves. | 5884–5913 | KEEP data; CHANGE: one director, start point of the active segment |
| 4.6 | Clips are prepared with weight 0, paused, `LoopRepeat`, `clampWhenFinished = true`. `playAnimation` stops the other clips (pose snaps), `reset()`s if not running. "Disable" in the GUI sets timeScale 0.0001. | 3622–3691, 3804–3840 | CHANGE: disable = freeze the current pose (timeScale 0) |
| 4.7 | `animation.time` is captured on save and restored with `mixer.setTime(time)` only in the `preserveAnimation` path. | 4419–4421 | KEEP `time` as the start time on segment entry |

## 5. Interaction

| # | Behaviour | Lines | Tag |
|---|-----------|-------|-----|
| 5.1 | Click on a mesh (raycast against all meshes, traversed on every click): `lock` (layout/viewer) → open `userData.link` (`window.open(_blank)` or `location.href`); scene mode → attach TransformControls. | 2301–2348 | KEEP; mesh list built once |
| 5.2 | Rotate-and-release: if `points[0].rightClickRotationEnabled` (fallback `true`) and `lock`: button 2 (editor) / button 0 (viewer) on the element → `model.rotation.y += dx·0.01` on `document` mousemove; on mouseup the model eases back to the saved rotation over 500 ms (`1-(1-t)²` = power2.out). Orbit is disabled while dragging. Context menu suppressed. Viewer: right button is swallowed. | 719–956 | KEEP |
| 5.3 | Touch: one finger, `dx·0.005`, **enables** orbit during the drag (so the camera also orbits), no `preventDefault`. | 958–1110 | BUG (orbit) / KEEP rotation |
| 5.4 | Orbit rules at startup: rotation option off → orbit off; viewer → orbit on, pan off; editor → orbit **on**, pan on (overrides the `orbit.enabled=false` at 449). | 728–750 | BUG in editor (see §6.1) |
| 5.5 | `rightClickRotationEnabled` is stored only on `points[0]` (and on every point created by `add()`). The constructor value defaults to `true`. | 219, 5728 | KEEP |

## 6. Editor

| # | Behaviour | Lines | Tag |
|---|-----------|-------|-----|
| 6.1 | Start state: `lock = true` (layout mode), jQuery UI draggable + resizable. Because of 5.4, OrbitControls is **enabled** in layout mode, and its pointer listeners on the canvas also receive the drag → **the camera orbits while the box is dragged**. | 443–474, 742–749 | BUG (acceptance test) |
| 6.2 | `dragStart`: `gsap.set(x:0,y:0, …)`; jQuery UI moves `left/top` (with a `+scrollTop` hack). `dragEnd` saves (see 6.6). Resize: `renderer.setSize`, aspect update. | 450–473, 5592–5716 | KEEP behaviour |
| 6.3 | Double-click toggles `lock`. To scene mode (`lock=false`): orbit on, dat.GUI built, draggable/resizable destroyed, `smoother.paused(true)` (page scroll frozen), mesh list (`ul.dlayers`, fixed) shown, TransformControls attached to the first mesh. Back to layout mode: orbit off, TransformControls detached, GUI hidden, draggable re-enabled, smoother resumed, **state saved as a point** (6.6). | 492–717 | KEEP (modes) |
| 6.4 | Point capture `getSelectedInformation(true)`: `pertence = scrollPertence` (lagging), `x,y = jQuery offset()` (top-left of the **rotated bounding box**, not the transform origin), `width/height = outerWidth/outerHeight`, `opacity` = computed CSS string, `rotate` = from the matrix, rounded to whole degrees, camera pos (2 dp), rotation/quaternion/matrices (4 dp), aspect, `target: this.orbit.target` (**live reference**), `subs` (all meshes: name, runtime id, position Vector3, metalness, roughness, colour hex without `#`, link, newTab), `lightingPreset`. | 5915–6004 | BUG (live target, offset vs transform, strings) |
| 6.5 | Points: `input[type=range]` per point in `#points`, rebuilt from `points` by `createGSAP`. Dragging: on `mousemove` over `#points`, every slider left of the cursor gets a clamping handler (neighbours ±10 px). On `mouseup` → save + `createGSAP`. | 4324–4372, 5496–5511 | KEEP (min gap 10 px) |
| 6.6 | Save rule (dragEnd, leaving scene mode, panel blur): if `scrollPertence` is within ±10 px of an existing point (`Math.round` on both sides), **replace** that point (keep `animation`, refresh `animation.time = mixer.time`); else insert at `getInsertIndex()` (sorted position); a new point copies `animation` from the **nearest** point (else from the GUI, else `{enabled:true,…}`). Only when `selected` (data flag) is true; the first point can only be created with ADD POINT. | 5604–5716, 578–628 | KEEP |
| 6.7 | ADD POINT: appends (does **not** sort) the current state at `scrollPertence`, sets `selected=true`, copies animation from the **last** point, `rightClickRotationEnabled` added. | 5721–5771 | CHANGE: insert sorted |
| 6.8 | REMOVE POINT: removes the point at `getInsertIndex()-1` (the point at or before the scroll position). | 5823–5831 | KEEP |
| 6.9 | CLEAR: `killTweensOf`, `selected=false`, `points=[]`, save. Does **not** stop the mixer or the leaked triggers. | 5811–5821 | KEEP + stop animation (brief) |
| 6.10 | Model change (GUI): destroy GUI, remove model, reset animation, clear points, `selected=false`, save, load the new model, then programmatic `dblclick` (toggle mode). No confirmation. | 2350–2414 | CHANGE: custom confirm dialog |
| 6.11 | dat.GUI folders "Pozisyon & Boyut" (x, y, width, height, angle, opacity, model), "Materyal" (metalness, roughness, color of the selected mesh, `needsUpdate`), "Işıklandırma" (HDRI select, preset select, helpers toggle), "Bağlantılar" (link, newTab: saved immediately to the matching point's `subs` by runtime id), "Opsiyonlar" (right-click rotation → `points[0]`), "Animasyonlar" (enabled, clip, speed 0.1–2.0, loop). Numeric fields: `onChange` previews, `onFinishChange` saves using rule 6.6. The angle and number sanitiser strips `-`, so **negative values are impossible**. | 1231–2094, 2549–2677 | KEEP sections; BUG (negatives) |
| 6.12 | Material edits from the GUI are not written into the current point (only via the next save). | 1941–1976 | KEEP (save on commit) |
| 6.13 | `saveLightingPreset` uses `prompt`/`alert`; it is never called. `addAnimationControlsToPointGUI`, `switchAnimation`, `updateAnimationGUIOnScroll`, `updateSelectedPointAnimationData`, `handleInitialDisplay`, `animateModelBetweenPoints`, `panelUpdate`, `updateSelectedElement`, `MTLLoader` are unused. | — | DROP (dead code) |
| 6.14 | Light helpers toggle (Directional/Point helpers). | 2168–2187 | KEEP |
| 6.15 | Layer click / element click → selection (global `.selected`), rebuild point sliders. | 5513–5590 | KEEP |

## 7. Layout facts the rewrite must reproduce

`style.css` and `draggable.css` are lost. The remaining facts come from inline styles and the baseline measurements
(`baseline/legacy.baseline.json` → `layout`):

- The box is a block `div` whose `left/top` are reset to `0px` and whose position comes from the GSAP transform
  (`translate(x, y) rotate(r)`) plus explicit `width/height` and `opacity`. jQuery UI makes it `position: relative` when
  it is static, so its origin is its normal-flow position inside `#smooth-content`. With several elements they stack in
  normal flow, so element *n*'s origin depends on the heights of the elements before it. **BUG**: the rewrite positions
  every box absolutely at page (0, 0).
- The canvas is the box's child, sized by `renderer.setSize` (CSS size = drawing-buffer size / DPR). No other z-index or
  pointer-events rules exist in code. Loading overlays are `position:absolute; inset 0; z-index 1000`.
- The mesh list `ul.dlayers` is `position: fixed; z-index: 10` on `document.body`.

## 8. Measured facts (baseline, `baseline/legacy.baseline.json`)

Harness: viewport 1280×720, DPR 1, `#smooth-content` 5000 px → `pageHeight` 4296, ScrollSmoother max 4280.
Fixture: 4 points at `pertence` 0 / 1289 / 2792 / 4296 for each record (`box`, `fox`, `obj`).

| # | Finding | Consequence for the rewrite |
|---|---------|-----------------------------|
| 8.1 | Segment triggers measure `[8,1292]`, `[1292,2790]`, `[2790,4288]`, so a keyframe lands within ±8 px of its `pertence` (body margin + smoother clamp), not exactly on it. | With normalised progress keyframes land exactly; the difference (< 0.2 % of the scroll range) is within tolerance. |
| 8.2 | **At scroll 0 after load the box shows point 2's state** (`x 200, y 2852, 400×400, −12°, opacity 0.5`, off screen): every `fromTo` renders its *from* state immediately and the last created segment wins. The camera keeps the default framing and the canvas stays 100×100 until the first scroll. | BUG. Stop 0 is **excluded** from the equivalence check; the rewrite must show point 0. |
| 8.3 | `scrollPertence` differs from the real position (424 vs 430, 1070 vs 1074, 3226 vs 3222, 4288 at the max) because of `scrub: 1` and the `"0% top" → "100% bottom"` mapping. | BUG (1.3). |
| 8.4 | Camera orientation equals `lookAt(target)` at every stop (`lookAtError` = 0.0000 rad). | Confirms 3.7: storing position + target is sufficient. |
| 8.5 | Light preset = start point's preset; `cool` (point 3) is never shown, because no segment starts at the last point. | KEEP the rule. |
| 8.6 | Animation: start point's settings (fox: clip 0 → clip 1 at ×1.5 → disabled = stopped, `currentIndex -1`). At the very end (fox, stop 1.0) the state depends on timing: clip 2 `once` ×0.5 was running and was stopped 2.2 s later. At stop 0 the `fox` record has no running clip while `box` has one (timer race). | KEEP the start-point rule; CHANGE: deterministic, disabled = frozen. |
| 8.7 | Sub-mesh colour lerp rounds to 8-bit per channel (`3466ff` vs `3366ff` at progress ≈ 0.9999). | Tolerance ±1 per channel. |
| 8.8 | Defect: dragging the box (canvas centre, 150 px) in layout mode moves the camera from `(1.58, 0.72, 0.55)` to `(−0.50, 1.58, 0.48)`; `orbit.enabled` is `true`. | Acceptance test. |
| 8.9 | Defect: 50 ms after a window resize the canvas is 100×100; the debounced ScrollTrigger refresh restores it (~850 ms) only while the box sits inside a segment. | Acceptance test. |
| 8.10 | Defect: `getSelectedInformation(true).target === orbit.target` (live reference). | Acceptance test. |
