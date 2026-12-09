import {
  Add01Icon,
  Delete02Icon,
  MinusSignIcon,
} from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import type { ChainedCommands, Editor } from "@tiptap/core";
import { findParentNode } from "@tiptap/core";
import { BubbleMenu } from "@tiptap/react/menus";
import { Icon } from "@/design";

interface Action {
  danger?: boolean;
  icon: IconSvgElement;
  label: string;
  run: (chain: ChainedCommands) => ChainedCommands;
}

const ACTIONS: Action[] = [
  { icon: Add01Icon, label: "Row", run: (c) => c.addRowAfter() },
  { icon: Add01Icon, label: "Col", run: (c) => c.addColumnAfter() },
  { icon: MinusSignIcon, label: "Row", run: (c) => c.deleteRow() },
  { icon: MinusSignIcon, label: "Col", run: (c) => c.deleteColumn() },
  {
    icon: Delete02Icon,
    label: "Table",
    run: (c) => c.deleteTable(),
    danger: true,
  },
];

const NOUN: Record<string, string> = {
  Row: "row",
  Col: "column",
  Table: "table",
};
const titleOf = (action: Action) =>
  `${action.icon === Add01Icon ? "Add" : "Delete"} ${NOUN[action.label] ?? action.label}`;

/** Slim row/column strip beside a table while the caret is inside it. */
export function TableToolbar({ editor }: { editor: Editor }) {
  return (
    <BubbleMenu
      editor={editor}
      getReferencedVirtualElement={() => {
        // Anchor to the whole table, not the caret, so the bar doesn't jump around.
        const table = findParentNode((node) => node.type.name === "table")(
          editor.state.selection
        );
        const dom = table ? editor.view.nodeDOM(table.pos) : null;
        return dom instanceof HTMLElement
          ? { getBoundingClientRect: () => dom.getBoundingClientRect() }
          : null;
      }}
      options={{ placement: "right-start", offset: 10, flip: false }}
      pluginKey="tableToolbar"
      shouldShow={({ editor: e, state }) =>
        state.selection.empty && e.isActive("table")
      }
    >
      <div className="border-line-strong bg-glass shadow-pop flex flex-col items-stretch gap-0.5 rounded-[12px] border p-1 backdrop-blur-xl">
        {ACTIONS.map((action) => (
          <button
            aria-label={titleOf(action)}
            className={
              action.danger
                ? "text-coral hover:bg-hover flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium"
                : "text-muted hover:bg-hover hover:text-text flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium"
            }
            key={titleOf(action)}
            onClick={() => action.run(editor.chain().focus()).run()}
            onMouseDown={(e) => e.preventDefault()}
            title={titleOf(action)}
            type="button"
          >
            <Icon icon={action.icon} size={13} />
            {action.label}
          </button>
        ))}
      </div>
    </BubbleMenu>
  );
}
