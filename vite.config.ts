import tailwindcss from "@tailwindcss/vite";
import { resolve } from "node:path";
import { cpSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";

/** Demo build: ship the small licensed test assets and the converted fixture next to the page. */
const copyDemoData = (): Plugin => ({
  name: "copy-demo-data",
  apply: "build",
  closeBundle() {
    cpSync("test-assets", "dist-demo/test-assets", { recursive: true });
    cpSync("fixtures/points.new.json", "dist-demo/fixtures/points.new.json");
  },
});

/**
 * three's DRACOLoader / KTX2Loader point at their default decoder files with `new URL(…, import.meta.url)`,
 * which library mode would inline as megabytes of base64. We always pass the decoder location
 * (`decoderPaths`, see runtime/loaders.ts), so those defaults are dropped.
 */
const dropDecoderAssets = (): Plugin => ({
  name: "drop-decoder-assets",
  enforce: "pre",
  transform(code, id) {
    if (!/three[\\/]examples[\\/]jsm[\\/]loaders[\\/](DRACOLoader|KTX2Loader)\.js$/.test(id)) return null;
    return code.replace(/new URL\(\s*['"][^'"]+['"]\s*,\s*import\.meta\.url\s*\)\.toString\(\)/g, "''");
  },
});

/**
 * Modes:
 *   (dev)          demo app + test pages, editor enabled
 *   build          ESM library: dist/allinone3d.js (viewer) + lazily imported editor chunk
 *   build --mode iife  classic <script> viewer-only build: dist/allinone3d.iife.js
 *   build --mode demo  static demo site: dist-demo/
 */
export default defineConfig(({ command, mode }) => {
  const iife = mode === "iife";
  const base = {
    plugins: [tailwindcss(), dropDecoderAssets()],
    define: { __S3D_EDITOR__: JSON.stringify(!iife) },
    oxc: { jsx: { runtime: "automatic" as const, importSource: "preact" } },
    server: { port: 5173, strictPort: true },
  };
  if (command === "serve" || mode === "demo") {
    return {
      ...base,
      base: mode === "demo" ? "./" : "/",
      plugins: [...base.plugins, ...(mode === "demo" ? [copyDemoData()] : [])],
      build: {
        outDir: "dist-demo",
        rolldownOptions: { input: { index: resolve(import.meta.dirname, "index.html") } },
      },
    };
  }
  return {
    ...base,
    build: {
      outDir: "dist",
      emptyOutDir: !iife,
      sourcemap: true,
      minify: true,
      target: "es2022",
      lib: {
        entry: resolve(import.meta.dirname, "src/index.ts"),
        name: "AllInOne3D",
        formats: iife ? ["iife"] : ["es"],
        fileName: (format) => (format === "iife" ? "allinone3d.iife.js" : "allinone3d.js"),
      },
      rolldownOptions: {
        output: { codeSplitting: !iife, minify: true, chunkFileNames: "chunks/[name]-[hash].js" },
      },
    },
  };
});
