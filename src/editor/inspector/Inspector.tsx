import { useRef } from "preact/hooks";
import { modelDisplayName } from "../../runtime/loaders";
import { LIGHTING_PRESETS, type LightingPresetName } from "../../types";
import { Button } from "../../ui/Button";
import { Hint, Panel, Section } from "../../ui/Panel";
import { ColorField, FieldRow, NumberField, Select, Slider, TextField, Toggle } from "../../ui/Fields";
import { MODEL_FILE_ACCEPT, type EditorController } from "../controller";

/**
 * "Your model": hidden file inputs behind buttons (they live in the editor's shadow root). Files: a .glb,
 * a .gltf / .obj together with its .bin, .mtl and textures, or a .zip. Folder: the model's whole folder.
 */
function ModelUpload(p: { c: EditorController }) {
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const t = p.c.instance.t;
  const onChange = (e: Event) => {
    const el = e.currentTarget as HTMLInputElement;
    const picked = el.files ? [...el.files] : [];
    el.value = ""; // picking the same files again must fire change again
    if (picked.length) void p.c.uploadModel(picked, { folder: el === folder.current });
  };
  return (
    <FieldRow label={t("field.modelUpload")}>
      <input
        ref={files}
        type="file"
        multiple
        accept={MODEL_FILE_ACCEPT}
        class="hidden"
        data-testid="model-file"
        onChange={onChange}
      />
      <input
        ref={folder}
        type="file"
        multiple
        // Preact sets these as DOM properties, so the value must be `true`: "" would turn the folder
        // picker into a plain file picker (non-standard attribute, supported by every current browser)
        {...{ webkitdirectory: true }}
        class="hidden"
        data-testid="model-folder"
        onChange={onChange}
      />
      <div class="flex w-full flex-col gap-1">
        <Button class="w-full" onClick={() => files.current?.click()}>
          {t("model.upload")}
        </Button>
        <Button class="w-full" onClick={() => folder.current?.click()}>
          {t("model.uploadFolder")}
        </Button>
      </div>
    </FieldRow>
  );
}

export function Inspector(p: { c: EditorController | null; emptyLabel: string }) {
  const c = p.c;
  if (!c) {
    return (
      <Panel class="w-72" label={p.emptyLabel}>
        <p class="p-3 text-[12px] text-neutral-500">{p.emptyLabel}</p>
      </Panel>
    );
  }
  const inst = c.instance;
  const t = inst.t;
  const b = inst.box.state;
  const scene = c.mode === "scene";
  const mesh = c.selectedMesh;
  const mat = mesh?.material ?? null;
  const ud = (mesh?.mesh.userData ?? {}) as { link?: string; newTab?: boolean };
  const models = inst.options.models ?? [];
  const hdris = inst.options.hdris ?? [];
  const withCurrent = (list: { name: string; path: string }[], current: string) =>
    (list.some((m) => m.path === current) || !current
      ? list
      : [{ name: modelDisplayName(current), path: current }, ...list]
    ).map((m) => ({ value: m.path, label: m.name }));
  const anim = inst.currentAnimation();
  const clips = inst.director?.clipNames ?? [];

  return (
    <Panel title={t("inspector.title")} class="max-h-full w-72 overflow-y-auto">
      <Section title={t("section.transform")}>
        <NumberField
          label={t("field.x")}
          value={b.x}
          decimals={1}
          onInput={(v) => c.setBoxField("x", v, false)}
          onCommit={(v) => c.setBoxField("x", v, true)}
        />
        <NumberField
          label={t("field.y")}
          value={b.y}
          decimals={1}
          onInput={(v) => c.setBoxField("y", v, false)}
          onCommit={(v) => c.setBoxField("y", v, true)}
        />
        <NumberField
          label={t("field.width")}
          value={b.width}
          min={1}
          decimals={1}
          onInput={(v) => c.setBoxField("width", v, false)}
          onCommit={(v) => c.setBoxField("width", v, true)}
        />
        <NumberField
          label={t("field.height")}
          value={b.height}
          min={1}
          decimals={1}
          onInput={(v) => c.setBoxField("height", v, false)}
          onCommit={(v) => c.setBoxField("height", v, true)}
        />
        <NumberField
          label={t("field.angle")}
          value={b.rotate}
          decimals={1}
          onInput={(v) => c.setBoxField("rotate", v, false)}
          onCommit={(v) => c.setBoxField("rotate", v, true)}
        />
        <NumberField
          label={t("field.opacity")}
          value={b.opacity}
          min={0}
          max={1}
          step={0.01}
          decimals={2}
          onInput={(v) => c.setBoxField("opacity", v, false)}
          onCommit={(v) => c.setBoxField("opacity", v, true)}
        />
        {models.length > 0 && (
          <Select
            label={t("field.model")}
            value={inst.record.model}
            options={withCurrent(models, inst.record.model)}
            onCommit={(v) => void c.setModel(v)}
          />
        )}
        <TextField
          label={t("field.modelUrl")}
          value={inst.record.model.startsWith("data:") ? "" : inst.record.model}
          placeholder={inst.record.model.startsWith("data:") ? c.modelLabel : "https://…/model.glb"}
          onCommit={(v) => void c.setModelUrl(v)}
        />
        {inst.options.allowModelUpload !== false && <ModelUpload c={c} />}
      </Section>

      <Section title={t("section.material")} disabled={!scene || !mat}>
        {!scene ? <Hint>{t("hint.sceneOnly")}</Hint> : !mat ? <Hint>{t("hint.noMesh")}</Hint> : null}
        <Slider
          label={t("field.metalness")}
          value={mat?.metalness ?? 0}
          min={0}
          max={1}
          step={0.01}
          disabled={!scene || !mat}
          onInput={(v) => c.setMaterial("metalness", v, false)}
          onCommit={(v) => c.setMaterial("metalness", v, true)}
        />
        <Slider
          label={t("field.roughness")}
          value={mat?.roughness ?? 1}
          min={0}
          max={1}
          step={0.01}
          disabled={!scene || !mat}
          onInput={(v) => c.setMaterial("roughness", v, false)}
          onCommit={(v) => c.setMaterial("roughness", v, true)}
        />
        <ColorField
          label={t("field.color")}
          value={mat?.color ? `#${mat.color.getHexString()}` : "#ffffff"}
          disabled={!scene || !mat}
          onInput={(v) => c.setMaterial("color", v, false)}
          onCommit={(v) => c.setMaterial("color", v, true)}
        />
      </Section>

      <Section title={t("section.lighting")}>
        {hdris.length > 0 && (
          <Select
            label={t("field.hdri")}
            value={inst.record.hdri}
            options={withCurrent(hdris, inst.record.hdri)}
            onCommit={(v) => void c.setHdri(v)}
          />
        )}
        <Select<LightingPresetName>
          label={t("field.preset")}
          value={inst.lighting.preset ?? "studio"}
          options={LIGHTING_PRESETS.map((n) => ({ value: n, label: t(`preset.${n}`) }))}
          onCommit={(v) => c.setPreset(v)}
        />
        <Toggle
          label={t("field.helpers")}
          checked={inst.lighting.helpersVisible}
          onCommit={(v) => c.setHelpers(v)}
        />
      </Section>

      <Section title={t("section.links")} disabled={!scene || !mesh}>
        {!scene ? <Hint>{t("hint.sceneOnly")}</Hint> : !mesh ? <Hint>{t("hint.noMesh")}</Hint> : null}
        <TextField
          label={t("field.link")}
          value={ud.link ?? ""}
          placeholder="https://"
          disabled={!scene || !mesh}
          onCommit={(v) => c.setLink(v, ud.newTab === true)}
        />
        <Toggle
          label={t("field.newTab")}
          checked={ud.newTab === true}
          disabled={!scene || !mesh}
          onCommit={(v) => c.setLink(ud.link ?? "", v)}
        />
      </Section>

      <Section title={t("section.options")}>
        <Toggle
          label={t("field.rotate")}
          checked={inst.rotateEnabled}
          onCommit={(v) => c.setRotateEnabled(v)}
        />
      </Section>

      <Section title={t("section.animations")} disabled={clips.length === 0}>
        {clips.length === 0 ? (
          <Hint>{t("hint.noAnimations")}</Hint>
        ) : (
          <>
            <Toggle
              label={t("field.animEnabled")}
              checked={anim?.enabled ?? false}
              onCommit={(v) => c.setAnimation({ enabled: v })}
            />
            <Select<number>
              label={t("field.clip")}
              value={anim?.index ?? 0}
              options={clips.map((n, i) => ({ value: i, label: n }))}
              onCommit={(v) => c.setAnimation({ index: v })}
            />
            <Slider
              label={t("field.speed")}
              value={anim?.speed ?? 1}
              min={0.1}
              max={2}
              step={0.05}
              onCommit={(v) => c.setAnimation({ speed: v })}
            />
            <Toggle
              label={t("field.loop")}
              checked={anim?.loop ?? true}
              onCommit={(v) => c.setAnimation({ loop: v })}
            />
          </>
        )}
      </Section>
    </Panel>
  );
}
