import {
  CanvasIcon,
  Delete02Icon,
  FolderAddIcon,
  MinusSignSquareIcon,
  NoteAddIcon,
  PencilEdit02Icon,
} from "@hugeicons/core-free-icons";
import { useNavigate, useParams } from "@tanstack/react-router";
import type { DragEvent, MouseEvent } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { TreeNode } from "@/core/platform";
import type { NewEntryKind } from "@/core/ui/requests";
import { onNewEntryRequest } from "@/core/ui/requests";
import { flushPendingSaves } from "@/core/vault/pending-saves";
import {
  useCreateBoard,
  useCreateFolder,
  useCreateNote,
  useMoveEntry,
  useRenameEntry,
  useTrashEntry,
  useVaultTree,
} from "@/core/vault/queries";
import { toneFor, topFolders } from "@/core/vault/subjects";
import {
  ancestorsOf,
  canDrop,
  findNode,
  isWithin,
  labelOf,
  remap,
  routeOf,
  targetFolder,
  visibleRows,
} from "@/core/vault/tree";
import type { MenuItem } from "@/design";
import { ConfirmDialog, ContextMenu, IconButton } from "@/design";
import { NameInput } from "./name-input";
import { NewEntryRow, TreeRow } from "./tree-row";
import { useExpanded } from "./use-expanded";

const DRAG_MIME = "application/x-atlas-path";
const AUTO_EXPAND_MS = 650;

type Editing =
  | { kind: "rename"; path: string }
  | { kind: NewEntryKind; parent: string }
  | null;

const NEW_ENTRY_ROWS = {
  "new-note": "note",
  "new-folder": "folder",
  "new-board": "board",
} as const;

const NEW_ENTRY_LABELS: Record<NewEntryKind, string> = {
  "new-note": "New note name",
  "new-folder": "New folder name",
  "new-board": "New board name",
};

/** Keyboard map for the tree, VS Code style. */
const TREE_KEYS: Record<string, TreeAction | undefined> = {
  ArrowDown: "down",
  ArrowUp: "up",
  Home: "first",
  End: "last",
  ArrowRight: "right",
  ArrowLeft: "left",
  Enter: "activate",
  " ": "activate",
  F2: "rename",
  Delete: "trash",
};
type TreeAction =
  | "down"
  | "up"
  | "first"
  | "last"
  | "right"
  | "left"
  | "activate"
  | "rename"
  | "trash";

const rowId = (path: string) => `tree-${encodeURIComponent(path)}`;
const errorText = (err: unknown) =>
  err instanceof Error ? err.message : String(err);

/**
 * The library explorer, modelled on VS Code's: select with the keyboard or
 * mouse, create and rename inline, drag notes and folders between folders,
 * right-click for actions.
 *
 * Shortcuts: Ctrl+N new note, Ctrl+Shift+N new folder, F2 rename,
 * Delete move to trash, arrows to move, Enter to open.
 */
export function Explorer() {
  const navigate = useNavigate();
  const params = useParams({ strict: false }) as { _splat?: string };
  const openPath = params._splat ?? "";

  const tree = useVaultTree();
  const nodes = useMemo(() => tree.data ?? [], [tree.data]);
  const subjects = useMemo(() => topFolders(nodes), [nodes]);
  const { expanded, update: updateExpanded } = useExpanded();
  const rows = useMemo(() => visibleRows(nodes, expanded), [nodes, expanded]);

  const [selected, setSelected] = useState<string>(openPath);
  const [editing, setEditing] = useState<Editing>(null);
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    path: string | null;
  } | null>(null);
  const [confirmTrash, setConfirmTrash] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [notice, setNotice] = useState<string>();
  const treeRef = useRef<HTMLDivElement>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const createNote = useCreateNote();
  const createFolder = useCreateFolder();
  const createBoard = useCreateBoard();
  const renameEntry = useRenameEntry();
  const moveEntry = useMoveEntry();
  const trashEntry = useTrashEntry();

  // Follow the open note: select it and open its folders.
  useEffect(() => {
    if (!openPath) {
      return;
    }
    setSelected(openPath);
    updateExpanded((set) => {
      for (const folder of ancestorsOf(openPath)) {
        set.add(folder);
      }
    });
  }, [openPath, updateExpanded]);

  useEffect(() => {
    if (!notice) {
      return;
    }
    const timer = setTimeout(() => setNotice(undefined), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  const selectedNode = findNode(nodes, selected);

  /** Opens a note or a board, whichever `path` is. */
  const openNote = (path: string) =>
    navigate({ to: routeOf({ path }), params: { _splat: path } });

  /** After a rename or move, keep selection, open folders and the open note pointing at the new path. */
  const followMove = (from: string, to: string) => {
    setSelected((s) => remap(s, from, to));
    updateExpanded((set) => {
      for (const path of [...set]) {
        if (isWithin(path, from)) {
          set.delete(path);
          set.add(remap(path, from, to));
        }
      }
    });
    if (openPath && isWithin(openPath, from)) {
      openNote(remap(openPath, from, to));
    }
  };

  const startNew = (
    kind: NewEntryKind,
    parent = targetFolder(selectedNode)
  ) => {
    if (parent) {
      updateExpanded((set) => {
        set.add(parent);
        for (const folder of ancestorsOf(`${parent}/x`)) {
          set.add(folder);
        }
      });
    }
    setEditing({ kind, parent });
  };

  const commitNew = async (name: string): Promise<string | undefined> => {
    if (
      editing?.kind !== "new-note" &&
      editing?.kind !== "new-folder" &&
      editing?.kind !== "new-board"
    ) {
      return;
    }
    try {
      if (editing.kind === "new-board") {
        const path = await createBoard.mutateAsync({
          folder: editing.parent,
          title: name,
        });
        setSelected(path);
        openNote(path);
      } else if (editing.kind === "new-note") {
        const note = await createNote.mutateAsync({
          folder: editing.parent,
          title: name,
          kind: "note",
        });
        setSelected(note.path);
        openNote(note.path);
      } else {
        const path = await createFolder.mutateAsync({
          parent: editing.parent,
          name,
        });
        setSelected(path);
      }
      setEditing(null);
      treeRef.current?.focus();
    } catch (err) {
      return errorText(err);
    }
  };

  const commitRename = async (name: string): Promise<string | undefined> => {
    if (editing?.kind !== "rename") {
      return;
    }
    const node = findNode(nodes, editing.path);
    if (!node || name === labelOf(node)) {
      setEditing(null);
      return;
    }
    try {
      await flushPendingSaves();
      const to = await renameEntry.mutateAsync({
        path: node.path,
        newName: name,
      });
      followMove(node.path, to);
      setEditing(null);
      treeRef.current?.focus();
    } catch (err) {
      return errorText(err);
    }
  };

  const move = async (path: string, toFolder: string) => {
    if (!canDrop(path, toFolder)) {
      return;
    }
    try {
      await flushPendingSaves();
      const to = await moveEntry.mutateAsync({ path, toFolder });
      if (toFolder) {
        updateExpanded((set) => set.add(toFolder));
      }
      followMove(path, to);
    } catch (err) {
      setNotice(errorText(err));
    }
  };

  const trash = async (path: string) => {
    setConfirmTrash(null);
    try {
      await flushPendingSaves();
      await trashEntry.mutateAsync(path);
      if (openPath && isWithin(openPath, path)) {
        navigate({ to: "/" });
      }
      const index = rows.findIndex((r) => r.node.path === path);
      const next =
        rows.slice(index + 1).find((r) => !isWithin(r.node.path, path)) ??
        rows[index - 1];
      setSelected(next?.node.path ?? "");
      treeRef.current?.focus();
    } catch (err) {
      setNotice(errorText(err));
    }
  };

  const activate = (node: TreeNode) => {
    setSelected(node.path);
    if (node.type === "folder") {
      updateExpanded((set) =>
        set.has(node.path) ? set.delete(node.path) : set.add(node.path)
      );
    } else {
      openNote(node.path);
    }
  };

  // The command palette asks for a new note or folder through a shell event.
  useEffect(() => onNewEntryRequest(startNew));

  // Ctrl+N / Ctrl+Shift+N work anywhere in the app, like VS Code.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.key.toLowerCase() !== "n" ||
        event.altKey
      ) {
        return;
      }
      event.preventDefault();
      startNew(event.shiftKey ? "new-folder" : "new-note");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /** Moves the selection to visible row `i` (clamped) and scrolls it into view. */
  const selectRow = (i: number) => {
    const target = rows[Math.max(0, Math.min(rows.length - 1, i))];
    if (target) {
      setSelected(target.node.path);
      document
        .querySelector(`#${CSS.escape(rowId(target.node.path))}`)
        ?.scrollIntoView({ block: "nearest" });
    }
  };

  const expandOrEnter = (index: number) => {
    const row = rows[index];
    if (row?.node.type !== "folder") {
      return;
    }
    if (expanded.has(row.node.path)) {
      selectRow(index + 1);
    } else {
      updateExpanded((set) => set.add(row.node.path));
    }
  };

  const collapseOrLeave = (index: number) => {
    const row = rows[index];
    if (row?.node.type === "folder" && expanded.has(row.node.path)) {
      updateExpanded((set) => set.delete(row.node.path));
    } else if (row?.parent) {
      setSelected(row.parent);
    }
  };

  const runTreeAction = (action: TreeAction, index: number) => {
    const row = rows[index];
    switch (action) {
      case "down":
        return selectRow(index + 1);
      case "up":
        return selectRow(index === -1 ? rows.length - 1 : index - 1);
      case "first":
        return selectRow(0);
      case "last":
        return selectRow(rows.length - 1);
      case "right":
        return expandOrEnter(index);
      case "left":
        return collapseOrLeave(index);
      case "activate":
        return row && activate(row.node);
      case "rename":
        return row && setEditing({ kind: "rename", path: row.node.path });
      case "trash":
        return row && setConfirmTrash(row.node.path);
      default:
        return;
    }
  };

  const onTreeKeyDown = (event: React.KeyboardEvent) => {
    // Cmd+Backspace deletes on macOS, as in Finder and VS Code.
    const action =
      event.key === "Backspace" && event.metaKey
        ? "trash"
        : TREE_KEYS[event.key];
    if (editing || !action) {
      return;
    }
    event.preventDefault();
    runTreeAction(
      action,
      rows.findIndex((r) => r.node.path === selected)
    );
  };

  // ---- Drag and drop -------------------------------------------------------

  const clearDrag = () => {
    clearTimeout(hoverTimer.current);
    setDragging(null);
    setDropTarget(null);
  };

  const dragOver = (event: DragEvent, folder: string) => {
    if (!(dragging && canDrop(dragging, folder))) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    if (dropTarget !== folder) {
      setDropTarget(folder);
      clearTimeout(hoverTimer.current);
      if (folder && !expanded.has(folder)) {
        hoverTimer.current = setTimeout(
          () => updateExpanded((set) => set.add(folder)),
          AUTO_EXPAND_MS
        );
      }
    }
  };

  const drop = (event: DragEvent, folder: string) => {
    event.preventDefault();
    event.stopPropagation();
    const path = event.dataTransfer.getData(DRAG_MIME) || dragging;
    clearDrag();
    if (path) {
      move(path, folder);
    }
  };

  // ---- Context menu --------------------------------------------------------

  const openMenu = (event: MouseEvent, path: string | null) => {
    event.preventDefault();
    event.stopPropagation();
    if (path) {
      setSelected(path);
    }
    setMenu({ x: event.clientX, y: event.clientY, path });
  };

  const menuItems = (path: string | null): MenuItem[] => {
    const node = path ? findNode(nodes, path) : undefined;
    const parent = node ? targetFolder(node) : "";
    const items: MenuItem[] = [
      {
        label: "New note",
        icon: NoteAddIcon,
        shortcut: "Ctrl N",
        onSelect: () => startNew("new-note", parent),
      },
      {
        label: "New folder",
        icon: FolderAddIcon,
        shortcut: "Ctrl ⇧ N",
        onSelect: () => startNew("new-folder", parent),
      },
      {
        label: "New board",
        icon: CanvasIcon,
        onSelect: () => startNew("new-board", parent),
      },
    ];
    if (node) {
      items.push(
        "separator",
        {
          label: "Rename",
          icon: PencilEdit02Icon,
          shortcut: "F2",
          onSelect: () => setEditing({ kind: "rename", path: node.path }),
        },
        {
          label: "Move to trash",
          icon: Delete02Icon,
          shortcut: "Del",
          danger: true,
          onSelect: () => setConfirmTrash(node.path),
        }
      );
    }
    return items;
  };

  // ---- Render --------------------------------------------------------------

  const newEntry =
    editing?.kind === "new-note" ||
    editing?.kind === "new-folder" ||
    editing?.kind === "new-board"
      ? editing
      : null;
  const newEntryInput = newEntry ? (
    <NewEntryRow
      depth={newEntry.parent ? newEntry.parent.split("/").length : 0}
      kind={NEW_ENTRY_ROWS[newEntry.kind]}
    >
      <NameInput
        initial=""
        label={NEW_ENTRY_LABELS[newEntry.kind]}
        onCancel={() => setEditing(null)}
        onCommit={commitNew}
      />
    </NewEntryRow>
  ) : null;

  const trashNode = confirmTrash ? findNode(nodes, confirmTrash) : undefined;

  return (
    <section aria-label="Library" className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-0.5 pt-4 pr-1 pb-1 pl-2.5">
        <span className="text-faint flex-1 text-xs font-semibold">Library</span>
        <IconButton
          className="size-7"
          icon={NoteAddIcon}
          label="New note (Ctrl+N)"
          onClick={() => startNew("new-note")}
        />
        <IconButton
          className="size-7"
          icon={FolderAddIcon}
          label="New folder (Ctrl+Shift+N)"
          onClick={() => startNew("new-folder")}
        />
        <IconButton
          className="size-7"
          icon={CanvasIcon}
          label="New board"
          onClick={() => startNew("new-board")}
        />
        <IconButton
          className="size-7"
          icon={MinusSignSquareIcon}
          label="Collapse all folders"
          onClick={() => updateExpanded((set) => set.clear())}
        />
      </div>

      <div
        aria-activedescendant={selected ? rowId(selected) : undefined}
        aria-label="Notes and folders"
        className={`focus-visible:ring-aqua/40 -mx-1 flex min-h-0 flex-1 flex-col overflow-y-auto rounded-lg px-1 pb-6 outline-none focus-visible:ring-1 ${dropTarget === "" ? "bg-(--soft-aqua)" : ""}`}
        onContextMenu={(e) => openMenu(e, null)}
        onDragEnd={clearDrag}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
            setDropTarget(null);
          }
        }}
        onDragOver={(e) => dragOver(e, "")}
        onDrop={(e) => drop(e, "")}
        onKeyDown={onTreeKeyDown}
        ref={treeRef}
        role="tree"
        tabIndex={0}
      >
        {newEntry?.parent === "" ? newEntryInput : null}
        {rows.map(({ node, depth, parent }) => {
          const dropFolder = node.type === "folder" ? node.path : parent;
          const renaming =
            editing?.kind === "rename" && editing.path === node.path;
          return (
            <div key={node.path}>
              <TreeRow
                active={node.type !== "folder" && node.path === openPath}
                depth={depth}
                dropTarget={
                  dropTarget !== null &&
                  dropTarget !== "" &&
                  node.path === dropTarget
                }
                editor={
                  renaming ? (
                    <NameInput
                      initial={labelOf(node)}
                      label={`Rename ${labelOf(node)}`}
                      onCancel={() => {
                        setEditing(null);
                        treeRef.current?.focus();
                      }}
                      onCommit={commitRename}
                    />
                  ) : undefined
                }
                expanded={expanded.has(node.path)}
                id={rowId(node.path)}
                label={labelOf(node)}
                node={node}
                onClick={() => {
                  treeRef.current?.focus();
                  activate(node);
                }}
                onContextMenu={(e) => openMenu(e, node.path)}
                onDragOver={(e) => dragOver(e, dropFolder)}
                onDragStart={(e) => {
                  e.dataTransfer.setData(DRAG_MIME, node.path);
                  e.dataTransfer.effectAllowed = "move";
                  setDragging(node.path);
                  setSelected(node.path);
                }}
                onDrop={(e) => drop(e, dropFolder)}
                selected={node.path === selected}
                tone={toneFor(node.path, subjects)}
              />
              {node.type === "folder" &&
              newEntry?.parent === node.path &&
              expanded.has(node.path)
                ? newEntryInput
                : null}
            </div>
          );
        })}
        {rows.length === 0 && !newEntry ? (
          <p className="text-faint px-2.5 py-2 text-xs">
            No notes yet. Press Ctrl+N to start one.
          </p>
        ) : null}
      </div>

      {notice ? (
        <p
          aria-live="polite"
          className="mx-1 mb-1 rounded-lg bg-(--soft-coral) px-2.5 py-1.5 text-xs text-(--on-soft-coral)"
        >
          {notice}
        </p>
      ) : null}

      {menu ? (
        <ContextMenu
          items={menuItems(menu.path)}
          label="Library actions"
          onClose={() => setMenu(null)}
          x={menu.x}
          y={menu.y}
        />
      ) : null}

      <ConfirmDialog
        confirmLabel="Move to trash"
        onCancel={() => {
          setConfirmTrash(null);
          treeRef.current?.focus();
        }}
        onConfirm={() => confirmTrash && trash(confirmTrash)}
        open={confirmTrash !== null}
        title={`Move “${trashNode ? labelOf(trashNode) : ""}” to trash?`}
      >
        {trashNode?.type === "folder"
          ? "The folder and every note inside it go to the vault's trash."
          : "The note goes to the vault's trash."}{" "}
        You can restore it from{" "}
        <code className="font-mono text-xs">.atlas/trash</code> in your vault
        folder.
      </ConfirmDialog>
    </section>
  );
}
