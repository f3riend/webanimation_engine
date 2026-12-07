import { defineConfig, devices } from "@playwright/test";

// Phase 0: runs the untouched legacy module in a harness (no PHP, no MySQL).
//   fixture  - generates fixtures/points.legacy.json by driving the legacy module
//   baseline - records legacy behaviour into baseline/legacy.baseline.json
const PORT = 4173;

export default defineConfig({
  testDir: "tests/legacy",
  fullyParallel: false,
  workers: 1,
  timeout: 180_000,
  reporter: [["list"]],
  use: {
    ...devices["Desktop Chrome"],
    // full Chromium in new headless mode (closer to real Chrome WebGL than headless-shell)
    channel: "chromium",
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
  },
  webServer: {
    command: "node tools/static-server.mjs",
    url: `http://127.0.0.1:${PORT}/legacy/harness/index.html`,
    env: { PORT: String(PORT) },
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    { name: "fixture", testMatch: /generate-fixture\.spec\.ts/ },
    { name: "baseline", testMatch: /capture-baseline\.spec\.ts/ },
  ],
});
