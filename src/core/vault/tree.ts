import type { TreeNode } from "@/core/platform";

/** One visible row of the explorer, in display order. */
export interface TreeRow {
  depth: number;
  node: TreeNode;
  /** Path of the containing folder ("" for the vault root). */
  parent: string;
}

/** The rows a user can see: every folder's children appear only when it's expanded. */
export function visibleRows(
  tree: TreeNode[],
  expanded: ReadonlySet<string>
): TreeRow[] {
  const rows: TreeRow[] = [];
  const walk = (nodes: TreeNode[], depth: number, parent: string) => {
    for (const node of nodes) {
      rows.push({ node, depth, parent });
      if (node.type === "folder" && expanded.has(node.path)) {
        walk(node.children, depth + 1, node.path);
      }
    }
  };
  walk(tree, 0, "");
  return rows;
}

const parentOf = (path: string) => path.split("/").slice(0, -1).join("/");

/** True if `path` is `ancestor` itself or lives anywhere inside it. */
export const isWithin = (path: string, ancestor: string) =>
  ancestor !== "" && (path === ancestor || path.startsWith(`${ancestor}/`));

/** Every folder that must be open for `path` to be visible. */
export function ancestorsOf(path: string): string[] {
  const parts = path.split("/").slice(0, -1);
  return parts.map((_, i) => parts.slice(0, i + 1).join("/"));
}

/** Where a new note or folder goes: into a selected folder, or next to a selected note. */
export function targetFolder(selected: TreeNode | undefined): string {
  if (!selected) {
    return "";
  }
  return selected.type === "folder" ? selected.path : parentOf(selected.path);
}

/** A drag can drop into a folder unless that is a no-op or would put a folder inside itself. */
export function canDrop(dragged: string, folder: string): boolean {
  if (dragged === "" || parentOf(dragged) === folder) {
    return false;
  }
  return !isWithin(folder, dragged);
}

/** After `from` became `to`, the matching path for anything at or under `from`. */
export function remap(path: string, from: string, to: string): string {
  if (path === from) {
    return to;
  }
  return path.startsWith(`${from}/`) ? to + path.slice(from.length) : path;
}

/** Display name for a row: note and board titles without extensions, folder names as they are. */
export const labelOf = (node: TreeNode) =>
  node.type === "folder" ? node.name : node.title;

/** The app route that opens a note or board. */
export const routeOf = (node: { path: string }) =>
  node.path.endsWith(".excalidraw") ? "/board/$" : "/note/$";

/** Finds a node by path anywhere in the tree. */
export function findNode(tree: TreeNode[], path: string): TreeNode | undefined {
  for (const node of tree) {
    if (node.path === path) {
      return node;
    }
    if (node.type === "folder" && isWithin(path, node.path)) {
      return findNode(node.children, path);
    }
  }
  return undefined;
}

/** Every note in the tree, depth first, for pickers. */
export function notesIn(nodes: TreeNode[]): { path: string; title: string }[] {
  return nodes.flatMap((node) => {
    if (node.type === "folder") {
      return notesIn(node.children);
    }
    return node.type === "note" ? [{ path: node.path, title: node.title }] : [];
  });
}

const WHITESPACE = /\s+/u;

/**
 * Boards whose name has every word of `query` (any order, any case), for the
 * command palette. Boards aren't in the search index, so names are all it has.
 */
export function boardsMatching(
  nodes: TreeNode[],
  query: string
): { path: string; title: string; folder: string }[] {
  const words = query.toLowerCase().split(WHITESPACE).filter(Boolean);
  if (words.length === 0) {
    return [];
  }
  const found: { path: string; title: string; folder: string }[] = [];
  const walk = (list: TreeNode[], folder: string) => {
    for (const node of list) {
      if (node.type === "folder") {
        walk(node.children, node.path);
      } else if (
        node.type === "board" &&
        words.every((w) => node.title.toLowerCase().includes(w))
      ) {
        found.push({ path: node.path, title: node.title, folder });
      }
    }
  };
  walk(nodes, "");
  return found;
}
