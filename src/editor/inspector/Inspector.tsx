import { LIGHTING_PRESETS, type LightingPresetName } from "../../types";
import { Hint, Panel, Section } from "../../ui/Panel";
import { ColorField, NumberField, Select, Slider, TextField, Toggle } from "../../ui/Fields";
import type { EditorController } from "../controller";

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
      : [{ name: current.split("/").pop() ?? current, path: current }, ...list]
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
