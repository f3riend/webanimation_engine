/**
 * Tailwind inside Shadow DOM. `@property` rules do not work inside shadow roots, so they are moved to one
 * document-level <style> (they only register --tw-* custom properties). Everything else becomes one
 * constructed stylesheet shared by every editor shadow root. See docs/decisions.md.
 */
import css from "./styles.css?inline";

let sheet: CSSStyleSheet | null = null;

/** Splits the compiled CSS into `@property` blocks and the rest. Exported for tests. */
export function splitPropertyRules(source: string): { properties: string; rest: string } {
  const props: string[] = [];
  let rest = "";
  let i = 0;
  while (i < source.length) {
    const at = source.indexOf("@property", i);
    if (at < 0) {
      rest += source.slice(i);
      break;
    }
    rest += source.slice(i, at);
    const open = source.indexOf("{", at);
    const close = source.indexOf("}", open);
    if (open < 0 || close < 0) {
      rest += source.slice(at);
      break;
    }
    props.push(source.slice(at, close + 1));
    i = close + 1;
  }
  return { properties: props.join("\n"), rest };
}

export function adoptEditorStyles(root: ShadowRoot): void {
  const doc = root.ownerDocument;
  if (!sheet) {
    const { properties, rest } = splitPropertyRules(css);
    if (properties && !doc.querySelector("style[data-s3d-properties]")) {
      const style = doc.createElement("style");
      style.dataset.s3dProperties = "";
      style.textContent = properties;
      doc.head.appendChild(style);
    }
    sheet = new CSSStyleSheet();
    sheet.replaceSync(rest);
  }
  root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
}
