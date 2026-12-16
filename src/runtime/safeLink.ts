/**
 * Mesh links come from stored JSON, which the site owner's database hands back to every visitor. A link
 * such as `javascript:…` would run code in the visitor's page when the mesh is clicked, so only web, mail
 * and phone links (and links relative to the page) are ever opened.
 */

const ALLOWED = new Set(["http", "https", "mailto", "tel"]);

/**
 * The link to open, or null when there is none or it is not safe. Browsers ignore tabs, newlines and
 * control characters inside a scheme (`java\tscript:` is `javascript:`), so they are removed before the
 * scheme is read.
 */
export function safeLink(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const link = raw.trim();
  if (!link) return null;
  // eslint-disable-next-line no-control-regex -- control characters are exactly what is being stripped
  const compact = link.replace(/[\u0000- \u007f]/g, "");
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(compact)?.[1]?.toLowerCase();
  if (scheme === undefined) return link; // relative: /page, #id, page.html, //host/path
  return ALLOWED.has(scheme) ? link : null;
}
