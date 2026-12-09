import { Home01Icon } from "@hugeicons/core-free-icons";
import { describe, expect, it } from "vitest";
import type { PaletteCommand } from "./palette-commands";
import { filterCommands } from "./palette-commands";

const cmd = (title: string, keywords: string[] = []): PaletteCommand => ({
  id: title,
  title,
  icon: Home01Icon,
  keywords,
  run: () => undefined,
});

const all = [
  cmd("Toggle zen mode", ["focus", "distraction"]),
  cmd("New note"),
  cmd("Open settings", ["preferences"]),
];

describe("filterCommands", () => {
  it("returns everything for an empty query", () => {
    expect(filterCommands("  ", all)).toHaveLength(3);
  });
  it("matches keywords and ranks title prefixes first", () => {
    expect(filterCommands("focus", all).map((c) => c.title)).toEqual([
      "Toggle zen mode",
    ]);
    expect(
      filterCommands("n", [cmd("Open settings"), cmd("New note")]).map(
        (c) => c.title
      )
    ).toEqual(["New note", "Open settings"]);
  });
  it("needs every word", () => {
    expect(filterCommands("new zen", all)).toEqual([]);
  });
});
