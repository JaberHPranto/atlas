import { describe, expect, it } from "vitest";
import { diffBlocks, diffWords } from "./diff";

const same = (a: string, b: string) => a === b;

describe("diffBlocks", () => {
  it("finds nothing when the blocks match", () => {
    expect(diffBlocks(["a", "b"], ["a", "b"], same)).toEqual([]);
  });

  it("groups changed, added and removed runs", () => {
    expect(
      diffBlocks(["a", "b", "c", "d"], ["a", "B", "c", "d", "e"], same)
    ).toEqual([
      { oldStart: 1, oldEnd: 2, newStart: 1, newEnd: 2 },
      { oldStart: 4, oldEnd: 4, newStart: 4, newEnd: 5 },
    ]);
    expect(diffBlocks(["a", "b", "c"], ["c"], same)).toEqual([
      { oldStart: 0, oldEnd: 2, newStart: 0, newEnd: 0 },
    ]);
    expect(diffBlocks([], ["x"], same)).toEqual([
      { oldStart: 0, oldEnd: 0, newStart: 0, newEnd: 1 },
    ]);
  });
});

describe("diffWords", () => {
  const oldSide = (ops: ReturnType<typeof diffWords>) =>
    ops
      .filter((o) => o.kind !== "added")
      .map((o) => o.text)
      .join("");
  const newSide = (ops: ReturnType<typeof diffWords>) =>
    ops
      .filter((o) => o.kind !== "removed")
      .map((o) => o.text)
      .join("");

  it("marks the changed words and rebuilds both sides", () => {
    const a = "Offline ones recieve them later.";
    const b = "Offline ones receive them later.";
    const ops = diffWords(a, b);
    expect(ops).toEqual([
      { kind: "same", text: "Offline ones " },
      { kind: "removed", text: "recieve" },
      { kind: "added", text: "receive" },
      { kind: "same", text: " them later." },
    ]);
    expect(oldSide(ops)).toBe(a);
    expect(newSide(ops)).toBe(b);
  });

  it("joins neighbouring edits into one change", () => {
    const a = "keeps one websocket conection to it";
    const b = "keeps one WebSocket connection to it";
    const ops = diffWords(a, b);
    expect(ops).toEqual([
      { kind: "same", text: "keeps one " },
      { kind: "removed", text: "websocket conection" },
      { kind: "added", text: "WebSocket connection" },
      { kind: "same", text: " to it" },
    ]);
    expect(oldSide(ops)).toBe(a);
    expect(newSide(ops)).toBe(b);
  });
});
