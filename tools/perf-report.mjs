// perf/results.json (+ dist/size-report.json) → docs/performance.md
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const { date, results } = JSON.parse(readFileSync("perf/results.json", "utf8"));
const size = existsSync("dist/size-report.json")
  ? JSON.parse(readFileSync("dist/size-report.json", "utf8"))
  : null;
const f = (n, d = 1) => n.toFixed(d);
const pct = (a, b) => `${b <= a ? "−" : "+"}${f((Math.abs(a - b) / a) * 100, 0)} %`;

let md = `# Performance

Measured ${date.slice(0, 10)} with \`npm run perf\` (\`tests/perf/perf.spec.ts\`). Legacy = \`legacy/main3.js\` in the
harness (three r135, jQuery, ScrollSmoother). New = the production ESM build (\`dist/allinone3d.js\`).

Setup: Chromium (Playwright), software WebGL (SwiftShader), 1280×720, DPR 1. Both pages have 5000 px of content,
the same model and HDRI, and three keyframes that change the box, the camera and **every** mesh (position, colour,
metalness). The page is scrolled top → bottom in 240 animation frames, then given 1.5 s for the smoothing tail.
Numbers are renderer-process \`ScriptDuration\` / \`TaskDuration\` from CDP \`Performance.getMetrics\`, divided by the
frames counted with \`requestAnimationFrame\`. SwiftShader runs WebGL on the CPU, so draw calls show up as script
time and the absolute values are far higher than on a GPU. Compare the ratios, not the milliseconds.

| Model | Script / frame (legacy → new) | Task / frame (legacy → new) | Idle script ms/s (legacy → new) | JS heap MB (legacy → new) |
| --- | --- | --- | --- | --- |
`;
for (const r of results) {
  const L = r.legacy;
  const N = r.rewrite;
  md += `| ${r.model} | ${f(L.scriptMsPerFrame)} → **${f(N.scriptMsPerFrame)}** ms (${pct(L.scriptMsPerFrame, N.scriptMsPerFrame)}) | ${f(L.taskMsPerFrame)} → ${f(N.taskMsPerFrame)} ms | ${f(L.idleScriptMsPerSecond)} → **${f(N.idleScriptMsPerSecond)}** | ${f(L.heapMB)} → ${f(N.heapMB)} |\n`;
}
md += `
Idle = 3 s with no scrolling. If the active keyframe has a glTF clip enabled, both versions keep animating it, so
idle work is expected there. With no clip (OBJ row) the new runtime renders nothing (\`tests/e2e/viewer.spec.ts\` asserts the render counter
stays flat); the remaining ~3 ms/s comes from the browser/GSAP ticker, not from rendering. The legacy one renders
every frame forever.

Where the time goes in the new runtime: per frame, \`applyState()\` samples one Float64Array (no allocation, no
name lookups, no \`needsUpdate\`), and the rest is three.js rendering (shadow pass + main pass) and skinning. The
legacy code also deep-copied every point's \`subs\` (\`JSON.parse(JSON.stringify)\`), searched each mesh by name
(\`getObjectByName\` traverses the scene), set \`material.needsUpdate\` and resized the renderer on every update,
logged to the console, and ran a render loop permanently.
`;
if (size) {
  const kb = (n) => `${(n / 1024).toFixed(1)} kB`;
  md += `
## Bundle size (\`npm run build\`)

| Bundle | raw | gzip |
| --- | --- | --- |
| Viewer ESM (\`allinone3d.js\` + static chunks, three.js and GSAP included) | ${kb(size.viewerEsm.raw)} | **${kb(size.viewerEsm.gzip)}** |
| Lazy chunks (editor, OBJ loader) | ${kb(size.lazyChunks.raw)} | ${kb(size.lazyChunks.gzip)} |
| Viewer IIFE (\`allinone3d.iife.js\`) | ${kb(size.viewerIife.raw)} | ${kb(size.viewerIife.gzip)} |
`;
}
writeFileSync("docs/performance.md", md);
console.log("docs/performance.md written");
