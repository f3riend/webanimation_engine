/**
 * Demo app: several elements on one page, stored in localStorage. Editor by default, `?mode=viewer` shows
 * what visitors see. On the first visit the elements are seeded from the converted test fixture.
 */
import {
  HttpAdapter,
  LocalStorageAdapter,
  mount,
  type AllInOne3D,
  type ElementRecord,
  type StorageAdapter,
} from "../src/index";

const params = new URLSearchParams(location.search);
const mode = params.get("mode") === "viewer" ? "viewer" : "editor";
const endpoint = import.meta.env.VITE_S3D_ENDPOINT;
const storage: StorageAdapter = endpoint
  ? new HttpAdapter(endpoint)
  : new LocalStorageAdapter("allinone3d-demo:");
const LIST_KEY = "allinone3d-demo:elements";
const base = import.meta.env.BASE_URL;
const asset = (p: string) => `${base}test-assets/${p}`;

const models = [
  { name: "Fox (GLB, 3 klip)", path: asset("models/fox/Fox.glb") },
  { name: "BoxAnimated (GLB)", path: asset("models/box-animated/BoxAnimated.glb") },
  { name: "İki küp (OBJ + MTL)", path: asset("models/two-boxes-obj/two-boxes.obj") },
];
const hdris = [{ name: "Studio Small 09 (1k)", path: asset("hdri/studio_small_09_1k.hdr") }];

const modeLink = document.getElementById("mode-link") as HTMLAnchorElement;
modeLink.href = mode === "viewer" ? "?" : "?mode=viewer";
modeLink.textContent = mode === "viewer" ? "Editör" : "Ziyaretçi görünümü";
document.getElementById("reset")?.addEventListener("click", () => {
  for (const k of Object.keys(localStorage)) if (k.startsWith("allinone3d-demo:")) localStorage.removeItem(k);
  location.reload();
});

function readList(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(LIST_KEY) ?? "null") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
function writeList(ids: string[]): void {
  try {
    localStorage.setItem(LIST_KEY, JSON.stringify(ids));
  } catch {
    // private mode: the demo still works for this page view
  }
}

async function seed(): Promise<string[]> {
  const res = await fetch(`${base}fixtures/points.new.json`);
  const records = (await res.json()) as Record<string, ElementRecord>;
  const ids: string[] = [];
  for (const [name, rec] of Object.entries(records)) {
    if (name === "box") continue; // keep the page calm: fox + OBJ
    const fixPath = (p: string) => `${base}${p.replace(/^\//, "")}`;
    // both fixtures share one choreography: mirror the second one horizontally so they do not overlap
    const mirror = ids.length > 0;
    const keyframes = rec.scene.keyframes.map((k) =>
      mirror
        ? {
            ...k,
            box: { ...k.box, x: Math.max(16, innerWidth - k.box.x - k.box.width), rotate: -k.box.rotate },
          }
        : k,
    );
    await storage.save({
      ...rec,
      id: `demo-${name}`,
      model: fixPath(rec.model),
      hdri: fixPath(rec.hdri),
      scene: { ...rec.scene, keyframes },
    });
    ids.push(`demo-${name}`);
  }
  writeList(ids);
  return ids;
}

const handles: AllInOne3D[] = [];

async function add(id: string): Promise<void> {
  handles.push(
    await mount({
      id,
      storage,
      mode,
      model: models[0]?.path,
      hdri: hdris[0]?.path,
      models,
      hdris,
      onAddElement: () => {
        const ids = readList();
        const next = `el-${Date.now().toString(36)}`;
        writeList([...ids, next]);
        void add(next);
      },
      onRemoveElement: (removed) => {
        writeList(readList().filter((x) => x !== removed));
        const i = handles.findIndex((h) => h.id === removed);
        if (i >= 0) handles.splice(i, 1);
      },
    }),
  );
}

const ids = readList();
for (const id of ids.length ? ids : await seed()) await add(id);
