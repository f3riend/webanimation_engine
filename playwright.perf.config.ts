import { defineConfig, devices } from "@playwright/test";

// Phase 5 performance comparison (legacy harness vs production build). Requires `npm run build`.
// Set LEGACY_ASSETS_DIR to include the large local model.
const PORT = 4174;

export default defineConfig({
  testDir: "tests/perf",
  workers: 1,
  timeout: 600_000,
  reporter: [["list"]],
  use: {
    ...devices["Desktop Chrome"],
    channel: "chromium",
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
  },
  webServer: {
    command: "node tools/static-server.mjs",
    url: `http://127.0.0.1:${PORT}/tests/perf/new.html`,
    env: { PORT: String(PORT), LEGACY_ASSETS_DIR: process.env.LEGACY_ASSETS_DIR ?? "" },
    reuseExistingServer: false,
  },
});
