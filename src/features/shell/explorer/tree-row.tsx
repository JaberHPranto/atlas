import {
  ArrowRight01Icon,
  CanvasIcon,
  Folder01Icon,
  FolderOpenIcon,
  Note01Icon,
} from "@hugeicons/core-free-icons";
import type { DragEvent, MouseEvent, ReactNode } from "react";
import type { TreeNode } from "@/core/platform";
import type { Tone } from "@/design";
import { cx, Icon } from "@/design";

const ROW_HEIGHT = 28;
const INDENT = 14;

interface TreeRowProps {
  active: boolean;
  depth: number;
  dropTarget: boolean;
  /** Replaces the label while renaming. */
  editor?: ReactNode;
  expanded: boolean;
  id: string;
  label: string;
  node: TreeNode;
  onClick: () => void;
  onContextMenu: (event: MouseEvent) => void;
  onDragOver: (event: DragEvent) => void;
  onDragStart: (event: DragEvent) => void;
  onDrop: (event: DragEvent) => void;
  selected: boolean;
  /** Colour of the top-level subject this row belongs to. */
  tone: Tone;
}

export function TreeRow(props: TreeRowProps) {
  const { node, depth, expanded, selected, active, dropTarget, tone, editor } =
    props;
  const isFolder = node.type === "folder";
  let icon = node.type === "board" ? CanvasIcon : Note01Icon;
  if (isFolder) {
    icon = expanded ? FolderOpenIcon : Folder01Icon;
  }

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard is handled by the parent role="tree" (aria-activedescendant pattern)
    <div
      aria-expanded={isFolder ? expanded : undefined}
      aria-level={depth + 1}
      aria-selected={selected}
      className={cx(
        "group flex cursor-default select-none items-center gap-1.5 rounded-md pr-2 text-[13px] outline-none",
        active
          ? "bg-raised font-semibold text-text"
          : "text-muted hover:bg-raised/60 hover:text-text",
        selected && !active && "bg-hover/70 text-text",
        dropTarget && "bg-(--soft-aqua) outline outline-1 outline-aqua/60"
      )}
      draggable={!editor}
      id={props.id}
      onClick={props.onClick}
      onContextMenu={props.onContextMenu}
      onDragOver={props.onDragOver}
      onDragStart={props.onDragStart}
      onDrop={props.onDrop}
      role="treeitem"
      style={{ minHeight: ROW_HEIGHT, paddingLeft: 6 + depth * INDENT }}
      tabIndex={-1}
    >
      <span className="grid w-3.5 shrink-0 place-items-center">
        {isFolder ? (
          <Icon
            className={cx(
              "transition-transform duration-150",
              expanded && "rotate-90"
            )}
            icon={ArrowRight01Icon}
            size={12}
          />
        ) : null}
      </span>
      <span
        className="shrink-0"
        style={isFolder ? { color: `var(--${tone})` } : undefined}
      >
        <Icon icon={icon} size={15} />
      </span>
      {editor ?? <span className="truncate">{props.label}</span>}
    </div>
  );
}

const NEW_ENTRY_ICONS = {
  folder: Folder01Icon,
  note: Note01Icon,
  board: CanvasIcon,
};

/** The inline row shown while creating a note, folder or board. */
export function NewEntryRow({
  depth,
  kind,
  children,
}: {
  depth: number;
  kind: keyof typeof NEW_ENTRY_ICONS;
  children: ReactNode;
}) {
  return (
    <div
      className="flex items-start gap-1.5 py-0.5 pr-2"
      style={{ minHeight: ROW_HEIGHT, paddingLeft: 6 + depth * INDENT }}
    >
      <span className="w-3.5 shrink-0" />
      <span className="text-muted mt-[5px] shrink-0">
        <Icon icon={NEW_ENTRY_ICONS[kind]} size={15} />
      </span>
      {children}
    </div>
  );
}
