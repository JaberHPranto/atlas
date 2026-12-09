import {
  Copy01Icon,
  Delete02Icon,
  DragDropVerticalIcon,
  PlusSignIcon,
} from "@hugeicons/core-free-icons";
import type { Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import type { DragEvent } from "react";
import { useEffect, useRef, useState } from "react";
import type { MenuItem } from "@/design";
import { ContextMenu, Icon } from "@/design";
import { BLOCK_COMMANDS } from "./block-commands";

interface HoveredBlock {
  /** Document position right before the top-level block. */
  pos: number;
  /** Offset from the top of the handle's container, in px. */
  top: number;
}

/** The top-level block element under `target`, and its document position. */
function blockAt(
  view: EditorView,
  target: EventTarget | null
): { el: HTMLElement; pos: number } | null {
  let el = target instanceof HTMLElement ? target : null;
  while (el && el.parentElement !== view.dom) {
    el = el.parentElement;
  }
  if (!el) {
    return null;
  }
  let found: number | null = null;
  view.state.doc.forEach((_node, offset) => {
    if (found === null && view.nodeDOM(offset) === el) {
      found = offset;
    }
  });
  return found === null ? null : { el, pos: found };
}

/**
 * Notion-style block handle: hover a block to get "+" (add a block below and
 * open the slash menu) and a grip (drag to reorder, click for block actions).
 */
export function BlockHandle({ editor }: { editor: Editor }) {
  const [block, setBlock] = useState<HoveredBlock | null>(null);
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    pos: number;
  } | null>(null);
  const handleRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const { view } = editor;
    const container = view.dom.parentElement;
    if (!container) {
      return;
    }
    const onMove = (event: MouseEvent) => {
      if (handleRef.current?.contains(event.target as Node)) {
        return;
      }
      const hit = blockAt(view, event.target);
      if (!hit) {
        return;
      }
      const lineHeight =
        Number.parseFloat(getComputedStyle(hit.el).lineHeight) || 32;
      const top =
        hit.el.getBoundingClientRect().top -
        container.getBoundingClientRect().top +
        (lineHeight - 28) / 2;
      setBlock((prev) =>
        prev?.pos === hit.pos && prev.top === top ? prev : { pos: hit.pos, top }
      );
    };
    const onLeave = (event: MouseEvent) => {
      if (!container.contains(event.relatedTarget as Node)) {
        setBlock(null);
      }
    };
    // Typing hides the handle, like Notion; moving the mouse brings it back.
    const onKey = () => setBlock(null);
    container.addEventListener("mousemove", onMove);
    container.addEventListener("mouseleave", onLeave);
    view.dom.addEventListener("keydown", onKey);
    return () => {
      container.removeEventListener("mousemove", onMove);
      container.removeEventListener("mouseleave", onLeave);
      view.dom.removeEventListener("keydown", onKey);
    };
  }, [editor]);

  if (!block) {
    return null;
  }

  const nodeAt = (pos: number) => editor.state.doc.nodeAt(pos);

  const addBelow = () => {
    const node = nodeAt(block.pos);
    if (!node) {
      return;
    }
    const end = block.pos + node.nodeSize;
    editor
      .chain()
      .insertContentAt(end, { type: "paragraph" })
      .setTextSelection(end + 1)
      .insertContent("/")
      .focus()
      .run();
  };

  const onDragStart = (event: DragEvent) => {
    const { view } = editor;
    const dom = view.nodeDOM(block.pos);
    const selection = NodeSelection.create(view.state.doc, block.pos);
    view.dispatch(view.state.tr.setSelection(selection));
    // Hand the block to ProseMirror's own drop handling, which moves it.
    view.dragging = {
      slice: selection.content(),
      move: true,
    } as EditorView["dragging"];
    event.dataTransfer.clearData();
    event.dataTransfer.setData("text/html", "");
    event.dataTransfer.effectAllowed = "move";
    if (dom instanceof HTMLElement) {
      event.dataTransfer.setDragImage(dom, 0, 0);
    }
  };

  const blockMenu = (pos: number): MenuItem[] => {
    const node = nodeAt(pos);
    if (!node) {
      return [];
    }
    const end = pos + node.nodeSize;
    const turnInto: MenuItem[] = BLOCK_COMMANDS.filter(
      (cmd) => !cmd.insertOnly
    ).map((cmd) => ({
      label: `Turn into ${cmd.title.toLowerCase()}`,
      icon: cmd.icon,
      disabled:
        !node.isTextblock &&
        node.type.name !== "bulletList" &&
        node.type.name !== "orderedList" &&
        node.type.name !== "taskList" &&
        node.type.name !== "blockquote",
      onSelect: () =>
        cmd
          .apply(
            editor
              .chain()
              .focus()
              .setTextSelection(pos + 1)
          )
          .run(),
    }));
    return [
      ...turnInto,
      "separator",
      {
        label: "Duplicate",
        icon: Copy01Icon,
        shortcut: "Ctrl D",
        onSelect: () =>
          editor.chain().focus().insertContentAt(end, node.toJSON()).run(),
      },
      {
        label: "Delete",
        icon: Delete02Icon,
        danger: true,
        onSelect: () =>
          editor.chain().focus().deleteRange({ from: pos, to: end }).run(),
      },
    ];
  };

  return (
    <>
      <div
        className="text-faint absolute left-[-58px] z-10 flex items-center gap-0.5"
        ref={handleRef}
        style={{ top: block.top }}
      >
        <button
          aria-label="Add a block below"
          className="hover:bg-hover hover:text-text grid size-7 place-items-center rounded-md"
          onClick={addBelow}
          title="Add a block below"
          type="button"
        >
          <Icon icon={PlusSignIcon} size={16} />
        </button>
        <button
          aria-label="Drag to move, click for options"
          className="hover:bg-hover hover:text-text grid h-7 w-5 cursor-grab place-items-center rounded-md active:cursor-grabbing"
          draggable
          onClick={(e) =>
            setMenu({ x: e.clientX, y: e.clientY, pos: block.pos })
          }
          onDragStart={onDragStart}
          title="Drag to move, click for options"
          type="button"
        >
          <Icon icon={DragDropVerticalIcon} size={16} />
        </button>
      </div>
      {menu ? (
        <ContextMenu
          items={blockMenu(menu.pos)}
          label="Block actions"
          onClose={() => setMenu(null)}
          x={menu.x}
          y={menu.y}
        />
      ) : null}
    </>
  );
}
