import { describe, expect, it } from "vitest";
import { BLOCK_COMMANDS, filterCommands } from "./block-commands";

describe("filterCommands", () => {
  it("returns everything for an empty query", () => {
    expect(filterCommands("")).toHaveLength(BLOCK_COMMANDS.length);
  });

  it("matches titles, ids and keywords, prefix matches first", () => {
    expect(filterCommands("h2").map((c) => c.id)).toEqual(["h2"]);
    expect(filterCommands("task")[0]?.id).toBe("todo");
    expect(filterCommands("list").map((c) => c.id)).toEqual([
      "bullet",
      "numbered",
      "todo",
    ]);
  });

  it("returns nothing for nonsense", () => {
    expect(filterCommands("zzzz")).toEqual([]);
  });
});
