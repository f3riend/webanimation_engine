/**
 * The ONLY module that knows GSAP. Per instance: one master timeline tweening a `{ progress }`
 * proxy 0 → 1 (linear) and one ScrollTrigger (`start: 0, end: "max"`, `scrub`) driving it.
 * Consumers only receive a number.
 */
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

export interface ScrollBinding {
  /** current (smoothed) progress 0–1 */
  readonly progress: number;
  /** raw scroll progress (target of the smoothing) */
  readonly scrollProgress: number;
  /** jump to the current scroll position without smoothing */
  snap(): void;
  /** re-measure (page height changed) */
  refresh(): void;
  destroy(): void;
}

export interface ScrollBindingOptions {
  /** `true` = no smoothing, number = seconds to catch up (default 0.8) */
  scrub: number | boolean;
  onUpdate: (progress: number) => void;
}

export function createScrollBinding({ scrub, onUpdate }: ScrollBindingOptions): ScrollBinding {
  const proxy = { progress: 0 };
  const tl = gsap.timeline({
    paused: true,
    defaults: { ease: "none" },
    onUpdate: () => onUpdate(proxy.progress),
  });
  tl.fromTo(proxy, { progress: 0 }, { progress: 1, duration: 1 });

  const st = ScrollTrigger.create({
    trigger: document.documentElement,
    start: 0,
    end: "max",
    scrub,
    animation: tl,
  });

  const snap = (): void => {
    // getTween() is undefined when no scrub tween exists (the typings say otherwise)
    (st.getTween() as gsap.core.Tween | undefined)?.progress(1);
    // From the live page, not from st.start / st.end: ScrollTrigger may measure a new trigger only on a
    // later frame, and until then the span reads 0, which showed the scene at the top for a moment after
    // a reload. The trigger is fixed to "0 → bottom of the page", so this is the same value.
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const p = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
    tl.progress(p);
    onUpdate(proxy.progress);
  };

  // Apply the restored / initial scroll position without animating towards it, until the user
  // interacts (browser scroll restoration and late layout shifts trigger refreshes after load).
  let userInteracted = false;
  const markInteracted = (): void => {
    userInteracted = true;
  };
  const opts = { passive: true, capture: true } as const;
  for (const type of ["wheel", "touchstart", "pointerdown", "keydown"] as const)
    window.addEventListener(type, markInteracted, opts);
  const onRefresh = (): void => {
    if (!userInteracted) snap();
  };
  ScrollTrigger.addEventListener("refresh", onRefresh);
  snap();

  return {
    get progress() {
      return proxy.progress;
    },
    get scrollProgress() {
      return st.progress;
    },
    snap,
    refresh: () => ScrollTrigger.refresh(),
    destroy() {
      ScrollTrigger.removeEventListener("refresh", onRefresh);
      for (const type of ["wheel", "touchstart", "pointerdown", "keydown"] as const)
        window.removeEventListener(type, markInteracted, opts);
      st.kill();
      tl.kill();
    },
  };
}
