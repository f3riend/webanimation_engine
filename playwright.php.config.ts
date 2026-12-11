/**
 * PHP integration tests on exactly what goes onto a server: `npm run package:php` builds
 * deploy/allinone3d-php (PHP files + lib/), PHP's built-in server serves it, with SQLite (or MySQL, see
 * A3D_TEST_DSN) and a real browser.   npm run test:php   (needs `php` with pdo_sqlite; PHP_BIN overrides)
 */
import { defineConfig, devices } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = 8090;
const SITE = "deploy/allinone3d-php";
// same value in tests/php/php.spec.ts
const EDITOR_PASSWORD = "test-pass-42";
const php = process.env.PHP_BIN ?? "php";
// SQLite by default; A3D_TEST_DSN (+ A3D_DB_USER / A3D_DB_PASS) runs the same tests on MySQL / MariaDB
const sqliteFile = join(tmpdir(), "allinone3d-php-test", "a3d.sqlite");
const dsn = process.env.A3D_TEST_DSN || `sqlite:${sqliteFile}`;
// small limits on purpose: the tests check the "file too large" message
const limits = "-d upload_max_filesize=2M -d post_max_size=3M";

export default defineConfig({
  testDir: "tests/php",
  outputDir: "test-results/php",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  reporter: [["list"]],
  use: {
    ...devices["Desktop Chrome"],
    channel: "chromium",
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 1280, height: 720 },
    launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
  },
  webServer: {
    command: `npm run package:php && "${php}" tests/php/setup.php && "${php}" ${limits} -S 127.0.0.1:${PORT} -t ${SITE} tests/php/router.php`,
    url: `http://127.0.0.1:${PORT}/index.php`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      A3D_DSN: dsn,
      A3D_DB_USER: process.env.A3D_DB_USER ?? "root",
      A3D_DB_PASS: process.env.A3D_DB_PASS ?? "",
      A3D_SITE_DIR: SITE,
      A3D_EDITOR_PASSWORD: EDITOR_PASSWORD,
      A3D_DEFAULT_MODEL: "/test-assets/models/box-animated/BoxAnimated.glb",
    },
  },
});
