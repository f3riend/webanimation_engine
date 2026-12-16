import { describe, expect, it } from "vitest";
import { safeLink } from "../../src/runtime/safeLink";
import { parseScene } from "../../src/schema";
import { kf } from "./factories";

describe("safeLink", () => {
  it("keeps web, mail, phone and relative links", () => {
    for (const ok of [
      "https://example.com/a?b=1#c",
      "http://example.com",
      "HTTPS://EXAMPLE.COM",
      "//cdn.example.com/x",
      "mailto:info@example.com",
      "tel:+905551112233",
      "/products/1",
      "#section",
      "page.html",
      "./page.html",
      "../up.html",
      "?tab=2",
    ])
      expect(safeLink(ok), ok).toBe(ok);
  });

  it("trims surrounding whitespace", () => {
    expect(safeLink("  https://example.com  ")).toBe("https://example.com");
  });

  it("rejects script and other dangerous schemes, also when disguised", () => {
    for (const bad of [
      "javascript:alert(1)",
      "JavaScript:alert(1)",
      " javascript:alert(1)",
      "java\tscript:alert(1)",
      "java\nscript:alert(1)",
      "\u0001javascript:alert(1)",
      "vbscript:msgbox(1)",
      "data:text/html,<script>alert(1)</script>",
      "blob:https://example.com/123",
      "file:///etc/passwd",
    ])
      expect(safeLink(bad), JSON.stringify(bad)).toBeNull();
  });

  it("treats empty and non-string values as no link", () => {
    expect(safeLink("")).toBeNull();
    expect(safeLink("   ")).toBeNull();
    expect(safeLink(undefined)).toBeNull();
    expect(safeLink(42)).toBeNull();
  });
});

describe("parseScene links", () => {
  it("drops unsafe mesh links coming from stored JSON", () => {
    const k = kf(0.1);
    const doc = {
      version: 1,
      options: {},
      keyframes: [
        {
          ...k,
          meshes: {
            a: { ...Object.values(k.meshes)[0], link: "javascript:alert(document.cookie)", newTab: true },
            b: { ...Object.values(k.meshes)[0], link: "https://example.com", newTab: false },
          },
        },
      ],
    };
    const meshes = parseScene(doc)!.keyframes[0]!.meshes;
    expect(meshes.a?.link).toBe("");
    expect(meshes.b?.link).toBe("https://example.com");
  });
});
