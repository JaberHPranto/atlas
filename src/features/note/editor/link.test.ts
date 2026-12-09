import { describe, expect, it } from "vitest";
import { normalizeLink } from "./link";

describe("normalizeLink", () => {
  it("adds https to bare domains", () => {
    expect(normalizeLink("youtube.com/watch?v=1")).toBe(
      "https://youtube.com/watch?v=1"
    );
  });
  it("keeps http, https and mailto", () => {
    expect(normalizeLink("http://a.dev")).toBe("http://a.dev/");
    expect(normalizeLink("mailto:me@x.com")).toBe("mailto:me@x.com");
  });
  it("rejects unsafe or empty input", () => {
    expect(normalizeLink("javascript:alert(1)")).toBeNull();
    expect(normalizeLink("   ")).toBeNull();
    expect(normalizeLink("file:///etc/passwd")).toBeNull();
  });
});
