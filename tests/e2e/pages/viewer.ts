import {
  JsonAdapter,
  LocalStorageAdapter,
  fileToModelDataUrl,
  mount,
  type AllInOne3D,
} from "../../../src/index";
import { toWire } from "../../../src/storage/wire";
import type { ElementRecord } from "../../../src/types";

declare global {
  interface Window {
    __s3dNew?: { handles: AllInOne3D[]; ready: Promise<void> };
  }
}

const PATHS: Record<string, { model: string; hdri: string }> = {
  box: {
    model: "/test-assets/models/box-animated/BoxAnimated.glb",
    hdri: "/test-assets/hdri/studio_small_09_1k.hdr",
  },
  fox: { model: "/test-assets/models/fox/Fox.glb", hdri: "/test-assets/hdri/studio_small_09_1k.hdr" },
  obj: {
    model: "/test-assets/models/two-boxes-obj/two-boxes.obj",
    hdri: "/test-assets/hdri/studio_small_09_1k.hdr",
  },
};

const params = new URLSearchParams(location.search);
const record = params.get("record") ?? "box";
const mode = params.get("mode") === "editor" ? "editor" : "viewer";
const paths = PATHS[record] ?? PATHS.box!;

async function start(): Promise<AllInOne3D[]> {
  if (params.get("convert") === "1" || params.get("empty") === "1") {
    const storage = params.get("empty") === "1" ? new LocalStorageAdapter("e2e:") : new JsonAdapter({});
    // upload=dataurl: the explicit "embed the model in the JSON" choice
    const uploadModel = params.get("upload") === "dataurl" ? fileToModelDataUrl : undefined;
    const id = `s3d-${record}`;
    if (params.get("json") === "1") {
      // the site keeps the JSON (here: a localStorage key standing in for its database)
      const key = `e2e-json:${id}`;
      const w = window as unknown as { __saved: unknown[] };
      w.__saved = [];
      const fail = params.get("failSave") === "1";
      return [
        await mount({
          id,
          ...paths,
          mode,
          debug: true,
          data: localStorage.getItem(key),
          onSave: async (json) => {
            await new Promise((r) => setTimeout(r, 50)); // a network round trip
            if (fail) throw new Error("sunucu kapalı");
            w.__saved.push(json);
            localStorage.setItem(key, JSON.stringify(json));
          },
        }),
      ];
    }
    return [await mount({ id, ...paths, storage, mode, debug: true, uploadModel })];
  }
  const res = await fetch("/fixtures/points.new.json");
  const all = (await res.json()) as Record<string, ElementRecord>;
  const multi = params.get("records");
  if (multi) {
    return Promise.all(
      multi.split(",").map((name) => {
        const r = all[name];
        if (!r) throw new Error(`no record ${name}`);
        return mount({ id: r.id, storage: new JsonAdapter(toWire(r)), mode: "viewer" });
      }),
    );
  }
  const rec = all[record];
  if (!rec) throw new Error(`no record ${record}`);
  if (mode === "editor") {
    // editor works on a writable copy in localStorage
    const storage = new LocalStorageAdapter("e2e:");
    if (params.get("fresh") !== "0") await storage.save(rec);
    return [
      await mount({
        id: rec.id,
        storage,
        mode,
        models: Object.entries(PATHS).map(([name, p]) => ({ name, path: p.model })),
      }),
    ];
  }
  return [await mount({ id: rec.id, storage: new JsonAdapter(toWire(rec)), mode })];
}

const state: { handles: AllInOne3D[]; ready: Promise<void> } = { handles: [], ready: Promise.resolve() };
state.ready = start().then(async (handles) => {
  state.handles.push(...handles);
  await Promise.all(handles.map((h) => h.ready));
});
window.__s3dNew = state;
