import { describe, expect, it } from "vitest";
import { extractLinks, linkKey, noteKeys, rewriteLinks } from "./links";

describe("linkKey", () => {
  it("normalizes like the Rust side", () => {
    expect(linkKey("System Design\\Cache.md#TTL")).toBe("system design/cache");
    expect(noteKeys("System Design/Rate limiter.md", "Limits")).toEqual([
      "rate limiter",
      "system design/rate limiter",
      "limits",
    ]);
  });
});

describe("extractLinks", () => {
  it("finds links outside code only", () => {
    const md = "See [[A|label]] `[[B]]` [[C#h]]\n```\n[[D]]\n```\n[[E]]";
    expect(extractLinks(md).map((l) => l.target)).toEqual(["A", "C", "E"]);
  });
});

describe("rewriteLinks", () => {
  it("keeps heading and label", () => {
    const md = "[[old#H|x]] [[Old]] [[other]] `[[old]]`";
    expect(rewriteLinks(md, new Map([["old", "New"]]))).toBe(
      "[[New#H|x]] [[New]] [[other]] `[[old]]`"
    );
  });
});
