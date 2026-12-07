/**
 * The single owner of GLTF clip playback (the legacy code had four competing controllers).
 * `apply(setting)` is idempotent and cheap: it only acts when the setting differs from the last one.
 * Disabled → freeze the current pose (the action is paused, not stopped).
 */
import {
  AnimationMixer,
  LoopOnce,
  LoopRepeat,
  type AnimationAction,
  type AnimationClip,
  type Object3D,
} from "three";
import type { AnimationSetting } from "../types";

export class AnimationDirector {
  private readonly mixer: AnimationMixer;
  private readonly actions: AnimationAction[];
  private current: AnimationAction | null = null;
  private currentIndex = -1;
  private last: { enabled: boolean; index: number; speed: number; loop: boolean } | null = null;
  private finished = false;

  constructor(
    root: Object3D,
    readonly clips: readonly AnimationClip[],
  ) {
    this.mixer = new AnimationMixer(root);
    this.actions = clips.map((c) => this.mixer.clipAction(c));
    this.mixer.addEventListener("finished", () => {
      this.finished = true;
    });
  }

  get clipNames(): string[] {
    return this.clips.map((c, i) => c.name || `#${i}`);
  }

  get hasClips(): boolean {
    return this.actions.length > 0;
  }

  /** true while the mixer must be advanced every frame */
  get isActive(): boolean {
    const a = this.current;
    return !!a && !a.paused && a.timeScale !== 0 && !this.finished;
  }

  apply(setting: AnimationSetting | null | undefined): void {
    if (!this.hasClips) return;
    const enabled = !!setting?.enabled && setting.index < this.actions.length;
    const l = this.last;
    if (
      l &&
      setting &&
      l.enabled === enabled &&
      l.index === setting.index &&
      l.speed === setting.speed &&
      l.loop === setting.loop
    )
      return;
    if (!setting || !enabled) {
      if (this.current) this.current.paused = true; // freeze pose
      this.last = setting
        ? { enabled: false, index: setting.index, speed: setting.speed, loop: setting.loop }
        : null;
      return;
    }
    const action = this.actions[setting.index] as AnimationAction;
    if (this.currentIndex !== setting.index) {
      for (const a of this.actions) if (a !== action) a.stop();
      action.reset();
      action.time = Math.min(Math.max(0, setting.time), action.getClip().duration);
      action.clampWhenFinished = true;
      action.play();
      this.current = action;
      this.currentIndex = setting.index;
      this.finished = false;
    }
    action.paused = false;
    action.setLoop(setting.loop ? LoopRepeat : LoopOnce, Infinity);
    action.timeScale = setting.speed;
    if (setting.loop) this.finished = false;
    this.last = { enabled: true, index: setting.index, speed: setting.speed, loop: setting.loop };
  }

  /** Advances the mixer; returns true when the pose changed. */
  update(dt: number): boolean {
    if (!this.isActive) return false;
    this.mixer.update(dt);
    return true;
  }

  /** Stop everything (editor CLEAR / model change). */
  stop(): void {
    this.mixer.stopAllAction();
    this.current = null;
    this.currentIndex = -1;
    this.last = null;
  }

  get state(): { index: number; playing: boolean; timeScale: number; loop: boolean; time: number } {
    const a = this.current;
    return {
      index: this.currentIndex,
      playing: this.isActive,
      timeScale: a ? (a.paused ? 0 : a.timeScale) : 0,
      loop: a ? a.loop === LoopRepeat : true,
      time: a ? a.time : 0,
    };
  }

  dispose(): void {
    this.mixer.stopAllAction();
    for (const c of this.clips) this.mixer.uncacheClip(c);
  }
}
