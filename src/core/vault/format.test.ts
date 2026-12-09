import { describe, expect, it } from "vitest";
import { greeting, parseSnippet, shortAgo } from "./format";

describe("shortAgo", () => {
  const now = new Date("2026-12-09T12:00:00Z");
  const secs = now.getTime() / 1000;
  it("formats recent times compactly", () => {
    expect(shortAgo(secs - 10, now)).toBe("just now");
    expect(shortAgo(secs - 240, now)).toBe("4m");
    expect(shortAgo(secs - 7200, now)).toBe("2h");
  });
  it("never goes negative for clock skew", () => {
    expect(shortAgo(secs + 50, now)).toBe("just now");
  });
});

describe("parseSnippet", () => {
  it("splits matches from plain text", () => {
    expect(parseSnippet("a \u0002rate\u0003 limiter \u0002lim\u0003")).toEqual([
      { text: "a ", match: false, start: 0 },
      { text: "rate", match: true, start: 2 },
      { text: " limiter ", match: false, start: 8 },
      { text: "lim", match: true, start: 17 },
    ]);
  });
  it("returns plain text untouched", () => {
    expect(parseSnippet("no matches")).toEqual([
      { text: "no matches", match: false, start: 0 },
    ]);
  });
  it("keeps an unclosed marker as plain text", () => {
    expect(parseSnippet("a \u0002b")).toEqual([
      { text: "a \u0002b", match: false, start: 0 },
    ]);
  });
});

describe("greeting", () => {
  it("follows the hour", () => {
    expect(greeting(new Date(2026, 11, 9, 9))).toBe("Good morning");
    expect(greeting(new Date(2026, 11, 9, 15))).toBe("Good afternoon");
    expect(greeting(new Date(2026, 11, 9, 21))).toBe("Good evening");
  });
});
