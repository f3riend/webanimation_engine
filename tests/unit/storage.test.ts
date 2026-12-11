import { describe, expect, it, vi } from "vitest";
import { HttpAdapter } from "../../src/storage/httpAdapter";
import { JsonAdapter } from "../../src/storage/jsonAdapter";
import { LocalStorageAdapter } from "../../src/storage/localStorageAdapter";
import { fromWire, toWire } from "../../src/storage/wire";
import type { ElementRecord } from "../../src/types";
import { kf, scene } from "./factories";

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

const record = (): ElementRecord => ({
  id: "el1",
  siteNo: "7",
  title: "Hero",
  selected: true,
  model: "./m.glb",
  hdri: "./e.hdr",
  scene: scene([kf(0), kf(1)]),
});

describe("wire format", () => {
  it("round-trips", () => {
    expect(fromWire(toWire(record()))).toEqual(record());
  });
  it("accepts array responses, numeric ids and parsed points", () => {
    const w = { ...toWire(record()), bls_id: 12, points: record().scene, selected: "0" };
    const r = fromWire([w]);
    expect(r?.id).toBe("12");
    expect(r?.selected).toBe(false);
    expect(r?.scene.keyframes).toHaveLength(2);
  });
  it("falls back to an empty scene for legacy/invalid points", () => {
    expect(fromWire({ ...toWire(record()), points: "[]" })?.scene.keyframes).toEqual([]);
    expect(fromWire(null)).toBeNull();
    expect(fromWire({})).toBeNull();
  });
});

describe("LocalStorageAdapter", () => {
  it("saves and loads", async () => {
    const a = new LocalStorageAdapter("t:");
    expect(await a.load("el1")).toBeNull();
    await a.save(record());
    expect(await a.load("el1")).toEqual(record());
  });
  it("rejects when storage is unavailable", async () => {
    const a = new LocalStorageAdapter("t:", null);
    await expect(a.save(record())).rejects.toThrow(/not available/);
    expect(await a.load("x")).toBeNull();
  });
  it("removes a record", async () => {
    const a = new LocalStorageAdapter("t:");
    await a.save(record());
    await a.remove("el1");
    expect(await a.load("el1")).toBeNull();
    expect(localStorage.getItem("t:el1")).toBeNull();
  });
});

describe("HttpAdapter", () => {
  it("posts form-encoded cell/add/update requests", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("", { status: 200 }))
      .mockResolvedValueOnce(ok(toWire(record())))
      .mockResolvedValueOnce(ok([toWire(record())]));
    const a = new HttpAdapter("/database3d.php", { fetch: fetchMock });
    expect(await a.load("el1")).toBeNull();
    await a.save(record());
    await a.save(record());
    const bodies = fetchMock.mock.calls.map((c) => new URLSearchParams(c[1]?.body as string));
    expect(bodies.map((b) => b.get("action"))).toEqual(["cell", "add", "update"]);
    expect(bodies[1]?.get("selected")).toBe("1");
    expect(JSON.parse(bodies[1]?.get("points") ?? "")).toEqual(record().scene);
    const headers = fetchMock.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBe("application/x-www-form-urlencoded");
  });

  it("removes with action=delete", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response("", { status: 200 }));
    await new HttpAdapter("/database3d.php", { fetch: fetchMock }).remove("el1");
    const body = new URLSearchParams(fetchMock.mock.calls[0]?.[1]?.body as string);
    expect(Object.fromEntries(body)).toEqual({ action: "delete", bls_id: "el1" });
    const failing = new HttpAdapter("/x", {
      fetch: () => Promise.resolve(new Response("", { status: 404 })),
    });
    await expect(failing.remove("el1")).rejects.toThrow("HTTP 404");
  });

  it("reports HTTP, network and JSON errors", async () => {
    const a = (r: Response | Error) =>
      new HttpAdapter("/x", { fetch: () => (r instanceof Error ? Promise.reject(r) : Promise.resolve(r)) });
    await expect(a(new Response("", { status: 500 })).load("1")).rejects.toThrow("HTTP 500");
    await expect(a(new Error("offline")).load("1")).rejects.toThrow("network error");
    await expect(a(new Response("<html>", { status: 200 })).load("1")).rejects.toThrow("invalid JSON");
  });
});

describe("JsonAdapter", () => {
  it("reads rows from objects, arrays and maps; refuses writes", async () => {
    expect((await new JsonAdapter(toWire(record())).load("el1"))?.title).toBe("Hero");
    expect(await new JsonAdapter([toWire(record())]).load("nope")).toBeNull();
    expect((await new JsonAdapter({ a: toWire(record()) }).load("el1"))?.id).toBe("el1");
    await expect(new JsonAdapter({}).save()).rejects.toThrow(/read-only/);
  });
  it("fetches a URL once", async () => {
    const f = vi.fn<typeof fetch>().mockResolvedValue(ok([toWire(record())]));
    const a = new JsonAdapter("/data.json", f);
    await a.load("el1");
    await a.load("el1");
    expect(f).toHaveBeenCalledTimes(1);
  });
});
