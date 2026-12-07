// Bundle size report: viewer ESM = entry + its static imports (transitively), excluding the lazily
// imported editor chunk. Writes dist/size-report.json and prints a table.
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { dirname, join, relative } from "node:path";

const dist = "dist";
const size = (file) => {
  const buf = readFileSync(file);
  return { raw: buf.length, gzip: gzipSync(buf, { level: 9 }).length };
};
const staticImports = (file) => {
  const src = readFileSync(file, "utf8");
  const out = new Set();
  // static `import ... from "./x.js"` and `export ... from "./x.js"`, not `import("./x.js")`
  for (const m of src.matchAll(/(?:^|[;\s}])(?:import|export)\s*(?:[\w*{}\s,$]+from\s*)?["'](\.[^"']+)["']/g))
    out.add(join(dirname(file), m[1]));
  return [...out];
};
const closure = (entry) => {
  const seen = new Set();
  const stack = [entry];
  while (stack.length) {
    const f = stack.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    stack.push(...staticImports(f));
  }
  return [...seen];
};
const files = (dir) =>
  readdirSync(dir).flatMap((n) =>
    statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : [join(dir, n)],
  );

const entry = join(dist, "allinone3d.js");
const viewerFiles = closure(entry);
const all = files(dist).filter((f) => f.endsWith(".js"));
const editorFiles = all.filter((f) => !viewerFiles.includes(f) && !f.endsWith(".iife.js"));
const sum = (list) =>
  list.map(size).reduce((a, b) => ({ raw: a.raw + b.raw, gzip: a.gzip + b.gzip }), { raw: 0, gzip: 0 });
const report = {
  viewerEsm: { files: viewerFiles.map((f) => relative(dist, f)), ...sum(viewerFiles) },
  lazyChunks: { files: editorFiles.map((f) => relative(dist, f)), ...sum(editorFiles) },
  viewerIife: existsSync(join(dist, "allinone3d.iife.js")) ? size(join(dist, "allinone3d.iife.js")) : null,
};
writeFileSync(join(dist, "size-report.json"), `${JSON.stringify(report, null, 2)}\n`);
const kb = (n) => `${(n / 1024).toFixed(1)} kB`;
console.log("bundle            raw        gzip");
console.log(
  `viewer (ESM)      ${kb(report.viewerEsm.raw).padEnd(10)} ${kb(report.viewerEsm.gzip)}   ${report.viewerEsm.files.join(", ")}`,
);
console.log(
  `lazy chunks      ${kb(report.lazyChunks.raw).padEnd(10)} ${kb(report.lazyChunks.gzip)}   ${report.lazyChunks.files.join(", ")}`,
);
if (report.viewerIife)
  console.log(`viewer (IIFE)     ${kb(report.viewerIife.raw).padEnd(10)} ${kb(report.viewerIife.gzip)}`);
