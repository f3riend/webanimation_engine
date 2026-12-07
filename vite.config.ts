import tailwindcss from "@tailwindcss/vite";
import { resolve } from "node:path";
import { defineConfig } from "vite";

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
    plugins: [tailwindcss()],
    define: { __S3D_EDITOR__: JSON.stringify(!iife) },
    oxc: { jsx: { runtime: "automatic" as const, importSource: "preact" } },
    server: { port: 5173, strictPort: true },
  };
  if (command === "serve" || mode === "demo") {
    return {
      ...base,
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
      target: "es2022",
      lib: {
        entry: resolve(import.meta.dirname, "src/index.ts"),
        name: "AllInOne3D",
        formats: iife ? ["iife"] : ["es"],
        fileName: (format) => (format === "iife" ? "allinone3d.iife.js" : "allinone3d.js"),
      },
      rolldownOptions: { output: { codeSplitting: !iife } },
    },
  };
});
