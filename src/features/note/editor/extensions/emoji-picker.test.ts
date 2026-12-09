import { describe, expect, it } from "vitest";
import { searchEmoji } from "./emoji-picker";

describe("searchEmoji", () => {
  it("finds emoji by name and shortcode, prefix matches first", () => {
    const results = searchEmoji("rocket");
    expect(results[0]?.emoji).toBe("🚀");
  });

  it("caps results", () => {
    expect(searchEmoji("a", 10)).toHaveLength(10);
  });

  it("returns nothing for nonsense", () => {
    expect(searchEmoji("qqqqzz")).toEqual([]);
  });
});
