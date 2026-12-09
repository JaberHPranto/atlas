import { Extension } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import Suggestion from "@tiptap/suggestion";
import { Icon } from "@/design";
import type { BlockCommand } from "../block-commands";
import { filterCommands, runFromSlash } from "../block-commands";
import { popupRenderer, SuggestionList } from "../suggestion-popup";

const SlashKey = new PluginKey("slash-command");

function renderCommand(cmd: BlockCommand, active: boolean) {
  return (
    <span className="flex items-center gap-3 px-2 py-1.5">
      <span
        className={`border-line grid size-9 shrink-0 place-items-center rounded-lg border ${active ? "bg-panel text-text" : "bg-raised text-muted"}`}
      >
        <Icon icon={cmd.icon} size={17} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="text-text block text-[13.5px] font-medium">
          {cmd.title}
        </span>
        <span className="text-faint block truncate text-xs">
          {cmd.description}
        </span>
      </span>
      {cmd.hint ? (
        <span className="text-faint font-mono text-[11px]">{cmd.hint}</span>
      ) : null}
    </span>
  );
}

/** Notion-style "/" menu: type / then filter by name, arrows to move, Enter to insert. */
export const SlashCommand = Extension.create({
  name: "slashCommand",

  addProseMirrorPlugins() {
    return [
      Suggestion<BlockCommand>({
        editor: this.editor,
        pluginKey: SlashKey,
        char: "/",
        // Only at the start of a line or after a space, so URLs like a/b don't trigger it.
        allowedPrefixes: [" "],
        startOfLine: false,
        items: ({ query }) => filterCommands(query),
        command: ({ editor, range, props }) =>
          runFromSlash(editor, range, props),
        allow: ({ editor }) => !editor.isActive("codeBlock"),
        render: popupRenderer(SuggestionList<BlockCommand>, (props) => ({
          items: props.items,
          command: props.command,
          renderItem: renderCommand,
          itemKey: (cmd: BlockCommand) => cmd.id,
          empty: "No matching blocks",
          label: "Insert a block",
        })),
      }),
    ];
  },
});
