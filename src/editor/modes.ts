/**
 * Editor mode state machine (per element).
 *   layout (default): box drag/resize, orbit OFF, transform controls OFF
 *   scene:            orbit ON, mesh list + TransformControls, box locked, page scroll locked
 * Leaving scene mode saves the current state as a keyframe.
 */
export type EditorMode = "layout" | "scene";
export type ModeEvent = "toggle" | "exit";
export type ModeEffect = "enterScene" | "exitScene" | "savePoint";

export function transition(mode: EditorMode, event: ModeEvent): { to: EditorMode; effects: ModeEffect[] } {
  if (mode === "layout")
    return event === "toggle" ? { to: "scene", effects: ["enterScene"] } : { to: "layout", effects: [] };
  return { to: "layout", effects: ["exitScene", "savePoint"] };
}
