import { describe, expect, it } from "vitest";
import type { TreeNode } from "@/core/platform";
import { toneFor, topFolders } from "./subjects";

const folder = (name: string): TreeNode => ({
  type: "folder",
  name,
  path: name,
  children: [],
});

describe("subject tones", () => {
  const subjects = topFolders([
    folder("AI Design"),
    folder("Concepts"),
    folder("System Design"),
    { type: "note", name: "a.md", path: "a.md", title: "A", kind: "note" },
  ]);

  it("lists only folders, in order", () => {
    expect(subjects).toEqual(["AI Design", "Concepts", "System Design"]);
  });

  it("gives the first subjects distinct colours", () => {
    const tones = subjects.map((s) => toneFor(s, subjects));
    expect(new Set(tones).size).toBe(3);
  });

  it("colours subfolders like their subject, and the root aqua", () => {
    expect(toneFor("Concepts/Caching", subjects)).toBe(
      toneFor("Concepts", subjects)
    );
    expect(toneFor("", subjects)).toBe("aqua");
  });
});
