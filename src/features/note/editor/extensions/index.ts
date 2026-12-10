import type { Extensions } from "@tiptap/core";
import { Highlight } from "@tiptap/extension-highlight";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import { Placeholder } from "@tiptap/extensions";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { common, createLowlight } from "lowlight";
import { AiReview } from "../../ai/review";
import { BlockShortcuts } from "./block-shortcuts";
import { CodeBlock } from "./code-block";
import { EmojiPicker } from "./emoji-picker";
import { NoteContext, NoteImage } from "./note-image";
import { SlashCommand } from "./slash-command";
import { Timestamp } from "./timestamp";
import { WikiLink } from "./wiki-link";

const lowlight = createLowlight(common);

const placeholder = ({
  node,
}: {
  node: { type: { name: string }; attrs: Record<string, unknown> };
}) => {
  if (node.type.name === "heading") {
    return `Heading ${node.attrs.level}`;
  }
  return "Type / for blocks, [[ to link a note, : for emoji";
};

/** Everything the note editor understands. Shared with the Markdown round-trip tests. */
export function editorExtensions(): Extensions {
  return [
    AiReview,
    StarterKit.configure({
      codeBlock: false,
      dropcursor: { color: "var(--aqua)", width: 2 },
      link: { openOnClick: false, autolink: true, defaultProtocol: "https" },
    }),
    CodeBlock.configure({ lowlight, defaultLanguage: null }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Highlight,
    TableKit.configure({ table: { resizable: false } }),
    Placeholder.configure({ placeholder, includeChildren: false }),
    Markdown,
    SlashCommand,
    EmojiPicker,
    BlockShortcuts,
    WikiLink,
    Timestamp,
    NoteImage,
    NoteContext,
  ];
}
