// Minimal dependency-free static file server used by the legacy test harness.
// Serves the repository root. Never use in production.
import { createServer } from "node:http";
import { createReadStream, statSync } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const port = Number(process.env.PORT ?? 4173);
// optional read-only mount for large local models (performance runs): /local-assets/* -> LEGACY_ASSETS_DIR/*
const localAssets = process.env.LEGACY_ASSETS_DIR ? resolve(process.env.LEGACY_ASSETS_DIR) : null;

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".bin": "application/octet-stream",
  ".hdr": "application/octet-stream",
  ".obj": "text/plain; charset=utf-8",
  ".mtl": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
};

createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  let base = root;
  let pathname = decodeURIComponent(url.pathname);
  if (localAssets && pathname.startsWith("/local-assets/")) {
    base = localAssets;
    pathname = pathname.slice("/local-assets".length);
  }
  const rel = normalize(pathname).replace(/^([/\\])+/, "");
  const file = join(base, rel);
  if (file !== base && !file.startsWith(base + sep)) {
    res.writeHead(403).end();
    return;
  }
  let target = file;
  try {
    if (statSync(target).isDirectory()) target = join(target, "index.html");
    const size = statSync(target).size;
    res.writeHead(200, {
      "Content-Type": types[extname(target).toLowerCase()] ?? "application/octet-stream",
      "Content-Length": size,
      "Cache-Control": "no-store",
    });
    createReadStream(target).pipe(res);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
  }
}).listen(port, "127.0.0.1", () => {
  console.log(`static server: http://127.0.0.1:${port}/`);
});
