import { describe, expect, it } from "vitest";
import { currentLine } from "./transcript-panel";

const segs = [0, 10, 20, 30].map((start) => ({ start, text: `at ${start}` }));

describe("currentLine", () => {
  it("finds the line that has started most recently", () => {
    expect(currentLine(segs, -1)).toBe(-1);
    expect(currentLine(segs, 0)).toBe(0);
    expect(currentLine(segs, 19.9)).toBe(1);
    expect(currentLine(segs, 20)).toBe(2);
    expect(currentLine(segs, 999)).toBe(3);
    expect(currentLine([], 5)).toBe(-1);
  });
});
