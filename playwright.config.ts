import { defineConfig, devices } from "@playwright/test";

const PORT = 5173;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 120_000,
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
    command: `npx vite --port ${PORT} --host 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}/tests/e2e/pages/viewer.html`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
  projects: [
    { name: "setup", testMatch: /convert-fixture\.setup\.ts/ },
    { name: "e2e", testMatch: /\.spec\.ts/, dependencies: ["setup"] },
  ],
});
