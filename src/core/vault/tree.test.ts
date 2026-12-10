import { describe, expect, it } from "vitest";
import type { TreeNode } from "@/core/platform";
import {
  ancestorsOf,
  boardsMatching,
  canDrop,
  findNode,
  isWithin,
  remap,
  targetFolder,
  visibleRows,
} from "./tree";

const MD_EXT = /\.md$/u;

const note = (path: string): TreeNode => ({
  type: "note",
  name: path.split("/").at(-1) ?? path,
  path,
  title: (path.split("/").at(-1) ?? path).replace(MD_EXT, ""),
  kind: "note",
});
const folder = (path: string, children: TreeNode[] = []): TreeNode => ({
  type: "folder",
  name: path.split("/").at(-1) ?? path,
  path,
  children,
});

const tree: TreeNode[] = [
  folder("Design", [
    folder("Design/Caching", [note("Design/Caching/LRU.md")]),
    note("Design/URL.md"),
  ]),
  folder("Design Patterns"),
  note("Inbox.md"),
];

describe("visibleRows", () => {
  it("hides children of collapsed folders", () => {
    expect(visibleRows(tree, new Set()).map((r) => r.node.path)).toEqual([
      "Design",
      "Design Patterns",
      "Inbox.md",
    ]);
  });
  it("shows nested children with depth and parent", () => {
    const rows = visibleRows(tree, new Set(["Design", "Design/Caching"]));
    expect(rows.map((r) => [r.node.path, r.depth, r.parent])).toEqual([
      ["Design", 0, ""],
      ["Design/Caching", 1, "Design"],
      ["Design/Caching/LRU.md", 2, "Design/Caching"],
      ["Design/URL.md", 1, "Design"],
      ["Design Patterns", 0, ""],
      ["Inbox.md", 0, ""],
    ]);
  });
});

describe("path helpers", () => {
  it("isWithin matches whole segments only", () => {
    expect(isWithin("Design/URL.md", "Design")).toBe(true);
    expect(isWithin("Design", "Design")).toBe(true);
    expect(isWithin("Design Patterns", "Design")).toBe(false);
    expect(isWithin("anything", "")).toBe(false);
  });
  it("lists ancestors to expand", () => {
    expect(ancestorsOf("Design/Caching/LRU.md")).toEqual([
      "Design",
      "Design/Caching",
    ]);
    expect(ancestorsOf("Inbox.md")).toEqual([]);
  });
  it("remaps moved paths", () => {
    expect(remap("Design/URL.md", "Design", "Arch")).toBe("Arch/URL.md");
    expect(remap("Design", "Design", "Arch")).toBe("Arch");
    expect(remap("Design Patterns", "Design", "Arch")).toBe("Design Patterns");
  });
  it("finds nested nodes", () => {
    expect(findNode(tree, "Design/Caching/LRU.md")?.path).toBe(
      "Design/Caching/LRU.md"
    );
    expect(findNode(tree, "Nope.md")).toBeUndefined();
  });
});

describe("targetFolder and canDrop", () => {
  it("creates inside a selected folder or beside a selected note", () => {
    expect(targetFolder(findNode(tree, "Design/Caching"))).toBe(
      "Design/Caching"
    );
    expect(targetFolder(findNode(tree, "Design/URL.md"))).toBe("Design");
    expect(targetFolder(undefined)).toBe("");
  });
  it("blocks no-op drops and folders into themselves", () => {
    expect(canDrop("Design/URL.md", "Design")).toBe(false);
    expect(canDrop("Design", "Design/Caching")).toBe(false);
    expect(canDrop("Design", "Design")).toBe(false);
    expect(canDrop("Design/URL.md", "")).toBe(true);
    expect(canDrop("Inbox.md", "Design Patterns")).toBe(true);
  });
});

describe("boardsMatching", () => {
  const library: TreeNode[] = [
    {
      type: "folder",
      name: "System Design",
      path: "System Design",
      children: [
        {
          type: "board",
          name: "Message flow.excalidraw",
          path: "System Design/Message flow.excalidraw",
          title: "Message flow",
        },
      ],
    },
    {
      type: "board",
      name: "Flow chart.excalidraw",
      path: "Flow chart.excalidraw",
      title: "Flow chart",
    },
  ];

  it("finds boards with every word, in any folder", () => {
    expect(boardsMatching(library, "FLOW").map((b) => b.title)).toEqual([
      "Message flow",
      "Flow chart",
    ]);
    expect(boardsMatching(library, "flow message")).toEqual([
      {
        path: "System Design/Message flow.excalidraw",
        title: "Message flow",
        folder: "System Design",
      },
    ]);
    expect(boardsMatching(library, "  ")).toEqual([]);
    expect(boardsMatching(library, "queue")).toEqual([]);
  });
});
