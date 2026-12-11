/**
 * examples/php against PHP's built-in server and SQLite (see playwright.php.config.ts).
 * API: what HttpAdapter and uploadModel rely on, permissions and validation.
 * Browser: editor.php → upload → edit → save → visitor page → remove.
 */
import { expect, request, test, type APIRequestContext } from "@playwright/test";
import { readFileSync } from "node:fs";

const fox = readFileSync("test-assets/models/fox/Fox.glb");
const PASSWORD = "test-pass-42"; // A3D_EDITOR_PASSWORD in playwright.php.config.ts
const scene = (n: number) =>
  JSON.stringify({
    version: 1,
    options: { rotateEnabled: true },
    keyframes: Array.from({ length: n }, () => ({})),
  });
const row = (id: string, extra: Record<string, string> = {}) => ({
  bls_id: id,
  site_no: "1",
  baslik: "",
  selected: "0",
  points: scene(0),
  path: "/m.glb",
  hdriPath: "",
  ...extra,
});

let editor: APIRequestContext;
let visitor: APIRequestContext;

test.beforeAll(async ({ baseURL }) => {
  editor = await request.newContext({ baseURL });
  visitor = await request.newContext({ baseURL });
  // log in on editor.php (the session cookie is kept by this request context)
  const login = await editor.post("/editor.php", { form: { password: PASSWORD } });
  expect(login.ok()).toBe(true);
  expect(await login.text()).toContain('id="out"'); // the editor page, not the login form
});
test.afterAll(async () => {
  await editor.dispose();
  await visitor.dispose();
});

const post = (ctx: APIRequestContext, form: Record<string, string>) => ctx.post("/database3d.php", { form });

test.describe("database3d.php", () => {
  test("a missing record is an empty 200 response (HttpAdapter then sends add)", async () => {
    const res = await post(visitor, { action: "cell", bls_id: "nope" });
    expect(res.status()).toBe(200);
    expect(await res.text()).toBe("");
  });

  test("add, read, update, list, delete", async () => {
    const add = await post(editor, {
      action: "add",
      ...row("a1", { baslik: "Başlık ğüşiöç", selected: "1" }),
    });
    expect(add.status()).toBe(200);
    expect(await add.json()).toEqual(row("a1", { baslik: "Başlık ğüşiöç", selected: "1" }));

    const upd = await post(editor, {
      action: "update",
      ...row("a1", { points: scene(3), path: "/other.glb" }),
    });
    expect(await upd.json()).toMatchObject({ points: scene(3), path: "/other.glb", selected: "0" });
    // "add" on an existing id updates it too (no duplicate-key error)
    expect((await post(editor, { action: "add", ...row("a1") })).status()).toBe(200);

    const cell = await post(visitor, { action: "cell", bls_id: "a1" });
    expect(await cell.json()).toEqual(row("a1"));

    await post(editor, { action: "add", ...row("a2", { site_no: "2" }) });
    const list = (await (await post(editor, { action: "list" })).json()) as Array<{ bls_id: string }>;
    expect(list.map((r) => r.bls_id)).toEqual(expect.arrayContaining(["a1", "a2"]));
    const site2 = (await (await post(editor, { action: "list", site_no: "2" })).json()) as Array<{
      bls_id: string;
    }>;
    expect(site2.map((r) => r.bls_id)).toEqual(["a2"]);

    expect(await (await post(editor, { action: "delete", bls_id: "a1" })).json()).toEqual({ ok: true });
    expect(await (await post(visitor, { action: "cell", bls_id: "a1" })).text()).toBe("");
  });

  test("visitors can read but not change anything", async () => {
    await post(editor, { action: "add", ...row("v1") });
    for (const form of [
      { action: "add", ...row("v2") } as Record<string, string>,
      { action: "update", ...row("v1", { path: "/hacked.glb" }) },
      { action: "delete", bls_id: "v1" },
      { action: "list" },
    ]) {
      const res = await post(visitor, form);
      expect(res.status(), form.action).toBe(403);
    }
    expect(await (await post(visitor, { action: "cell", bls_id: "v1" })).json()).toMatchObject({
      path: "/m.glb",
    });
  });

  test("bad input is rejected with a reason", async () => {
    const bad = async (form: Record<string, string>) => {
      const res = await post(editor, form);
      return [res.status(), ((await res.json()) as { error: string }).error];
    };
    expect(await bad({ action: "add", ...row("b1", { points: "not json" }) })).toEqual([
      400,
      "points must be the scene JSON",
    ]);
    expect(await bad({ action: "add", ...row("x".repeat(65)) })).toEqual([400, "invalid bls_id"]);
    expect(await bad({ action: "nope" })).toEqual([400, "unknown action"]);
    expect((await editor.get("/database3d.php")).status()).toBe(405);
  });

  test("ids and text are stored as data, never as SQL", async () => {
    const id = "x'); DROP TABLE allinone3d_elements; --";
    await post(editor, { action: "add", ...row(id, { baslik: "' OR '1'='1" }) });
    expect(await (await post(visitor, { action: "cell", bls_id: id })).json()).toMatchObject({
      bls_id: id,
      baslik: "' OR '1'='1",
    });
    expect((await post(visitor, { action: "cell", bls_id: "v1" })).status()).toBe(200); // table still there
  });

  test("ids are exact: case and trailing spaces make different elements", async () => {
    await post(editor, { action: "add", ...row("Case", { path: "/upper.glb" }) });
    await post(editor, { action: "add", ...row("case", { path: "/lower.glb" }) });
    const path = async (id: string) => {
      const text = await (await post(visitor, { action: "cell", bls_id: id })).text();
      return text ? (JSON.parse(text) as { path: string }).path : null;
    };
    expect(await path("Case")).toBe("/upper.glb");
    expect(await path("case")).toBe("/lower.glb");
    expect(await path("CASE")).toBeNull();
  });
});

test.describe("editor.php login and check.php", () => {
  test("the editor needs the password; a wrong one is refused", async ({ baseURL }) => {
    const anon = await request.newContext({ baseURL });
    const page = await anon.get("/editor.php");
    expect(page.status()).toBe(401);
    expect(await page.text()).toContain('name="password"');
    const wrong = await anon.post("/editor.php", { form: { password: "nope" } });
    expect([wrong.status(), (await wrong.text()).includes("Şifre yanlış")]).toEqual([401, true]);
    // without a session nothing can be written
    expect((await post(anon, { action: "add", ...row("anon") })).status()).toBe(403);
    // log in, write, log out, writing is refused again
    await anon.post("/editor.php", { form: { password: PASSWORD } });
    expect((await post(anon, { action: "add", ...row("anon") })).status()).toBe(200);
    await anon.get("/editor.php?logout=1");
    expect((await post(anon, { action: "add", ...row("anon") })).status()).toBe(403);
    await anon.dispose();
  });

  test("check.php reports the installation (editors only)", async () => {
    expect((await visitor.get("/check.php")).status()).toBe(403);
    const res = await editor.get("/check.php?format=json");
    const body = (await res.json()) as { ok: boolean; checks: Array<{ name: string; status: string }> };
    const status = Object.fromEntries(body.checks.map((c) => [c.name, c.status]));
    expect(status).toEqual({
      "PHP sürümü": "ok",
      "PDO sürücüsü": "ok",
      "Veritabanı bağlantısı": "ok",
      Tablo: "ok",
      "Yazma / okuma / silme": "ok",
      "Yükleme klasörü": "ok",
      "Yükleme limiti": "warn", // the test server runs with 2M on purpose
      "Kütüphane dosyası": "ok",
      "Editör şifresi": "ok",
      HTTPS: "warn",
    });
    expect(body.ok).toBe(true);
    // the HTML page renders too
    expect(await (await editor.get("/check.php")).text()).toContain("Kurulum hazır");
  });
});

test.describe("upload.php", () => {
  const upload = (ctx: APIRequestContext, name: string, buffer: Buffer) =>
    ctx.post("/upload.php", { multipart: { file: { name, mimeType: "model/gltf-binary", buffer } } });

  test("stores a GLB under a random name and serves it back unchanged", async () => {
    const res = await upload(editor, "../../evil name.php", fox);
    expect(res.status()).toBe(200);
    const { url } = (await res.json()) as { url: string };
    expect(url).toMatch(/^uploads\/models\/[0-9a-f]{32}\.glb$/);
    const back = await editor.get(`/${url}`);
    expect(Buffer.from(await back.body()).equals(fox)).toBe(true);
  });

  test("rejects visitors, non-GLB files and files above the server limit with a clear message", async () => {
    expect((await upload(visitor, "a.glb", fox)).status()).toBe(403);
    const notGlb = await upload(editor, "a.glb", Buffer.from("<?php echo 1;"));
    expect([notGlb.status(), await notGlb.json()]).toEqual([415, { error: "not a GLB file" }]);
    // the test server runs with upload_max_filesize=2M, post_max_size=3M
    for (const size of [2.5e6, 3.5e6]) {
      const big = Buffer.concat([fox, Buffer.alloc(size)]);
      const res = await upload(editor, "big.glb", big);
      expect(res.status(), `${size} bytes`).toBe(413);
      // above post_max_size PHP itself may print an HTML warning first (display_errors=On, as on XAMPP)
      const text = await res.text();
      const json = JSON.parse(text.slice(text.indexOf("{"))) as { error: string };
      expect(json.error).toContain("upload_max_filesize=2M, post_max_size=3M");
    }
  });

  test("the editor shows the server's reason when a model is too large", async ({ page }) => {
    await logIn(page);
    await page.waitForFunction(() => (window as unknown as { editor?: unknown }).editor);
    await page.getByTestId("model-file").setInputFiles({
      name: "huge.glb",
      mimeType: "model/gltf-binary",
      buffer: Buffer.concat([fox, Buffer.alloc(3.5e6)]),
    });
    await expect(page.getByText("upload_max_filesize=2M, post_max_size=3M", { exact: false })).toBeVisible();
    await expect(page.getByText("Unexpected token", { exact: false })).toHaveCount(0);
  });
});

async function logIn(page: import("@playwright/test").Page) {
  await page.goto("/editor.php");
  await page.getByLabel("Şifre").fill(PASSWORD);
  await page.getByRole("button", { name: "Giriş" }).click();
}

test("editor.php → upload → edit → save → visitor page → remove", async ({ page, browser }) => {
  await logIn(page);
  await page.waitForFunction(() => (window as unknown as { editor?: unknown }).editor);
  const api = <T>(fn: string) =>
    page.evaluate((f) => {
      const el = (window as unknown as { editor: Record<string, () => unknown> }).editor;
      return el[f]!();
    }, fn) as Promise<T>;

  // the user's model goes through upload.php; the record stores the URL it returned
  await page.getByTestId("model-file").setInputFiles("test-assets/models/fox/Fox.glb");
  await expect
    .poll(async () => (await api<{ model: string }>("getRecord")).model, { timeout: 20_000 })
    .toMatch(/^uploads\/models\/[0-9a-f]{32}\.glb$/);
  await expect
    .poll(async () =>
      (await api<{ meshes: Array<{ name: string }> }>("inspect")).meshes.map((m) => m.name).join(),
    )
    .toBe("fox");

  // an edit: add a keyframe at 30 % scroll
  await page.evaluate(() => window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * 0.3));
  await page.waitForTimeout(1200);
  await page.getByRole("button", { name: "Nokta ekle" }).click();
  await expect.poll(async () => (await api<{ keyframes: number[] }>("inspect")).keyframes.length).toBe(1);

  // the page received the data: variable, <pre> and hidden form fields
  const fields = await page.evaluate(() => ({
    id: (document.getElementById("f-id") as HTMLInputElement).value,
    points: (document.getElementById("f-points") as HTMLInputElement).value,
    path: (document.getElementById("f-path") as HTMLInputElement).value,
  }));
  expect(fields.id).toBe("hero-3d");
  expect((JSON.parse(fields.points) as { keyframes: unknown[] }).keyframes).toHaveLength(1);

  // saved in the database exactly as the page sees it
  await page.getByRole("button", { name: "Şimdi kaydet" }).click();
  await expect
    .poll(async () => {
      const res = await post(visitor, { action: "cell", bls_id: "hero-3d" });
      const text = await res.text();
      return text ? (JSON.parse(text) as { points: string; path: string }) : null;
    })
    .toMatchObject({ points: fields.points, path: fields.path });

  // a visitor (no session) sees the saved element
  const ctx = await browser.newContext();
  const visit = await ctx.newPage();
  await visit.goto("/index.php");
  await visit.waitForFunction(() => (window as unknown as { viewer?: unknown }).viewer);
  const seen = await visit.evaluate(async () => {
    const v = (
      window as unknown as {
        viewer: { ready: Promise<void>; inspect(): { keyframes: number[]; meshes: Array<{ name: string }> } };
      }
    ).viewer;
    await v.ready;
    const s = v.inspect();
    return { keyframes: s.keyframes.length, meshes: s.meshes.map((m) => m.name).join() };
  });
  expect(seen).toEqual({ keyframes: 1, meshes: "fox" });
  await ctx.close();

  // removing the element in the layers panel deletes the row
  await page.getByTestId("layer-remove").click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Kaldır" }).click();
  await expect.poll(async () => (await post(visitor, { action: "cell", bls_id: "hero-3d" })).text()).toBe("");
});
