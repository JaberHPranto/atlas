import { CodeBlockLowlight } from "@tiptap/extension-code-block-lowlight";
import { Highlight } from "@tiptap/extension-highlight";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Placeholder } from "@tiptap/extensions";
import { Markdown } from "@tiptap/markdown";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { common, createLowlight } from "lowlight";
import { BlockHandle } from "./block-handle";
import { BubbleToolbar } from "./bubble-toolbar";
import { BlockShortcuts } from "./extensions/block-shortcuts";
import { EmojiPicker } from "./extensions/emoji-picker";
import { SlashCommand } from "./extensions/slash-command";

const lowlight = createLowlight(common);

const placeholder = ({
  node,
}: {
  node: { type: { name: string }; attrs: Record<string, unknown> };
}) => {
  if (node.type.name === "heading") {
    return `Heading ${node.attrs.level}`;
  }
  return "Type / for blocks, : for emoji";
};

interface EditorProps {
  /** Markdown body to start from. Later changes to this prop are ignored. */
  initialMarkdown: string;
  onChange: (markdown: string) => void;
}

/**
 * The note editor: Notion-style blocks on top of TipTap, Markdown in and out.
 * Slash menu, block handle (add / drag / turn into), selection toolbar, code
 * highlighting, highlights and emoji. Markdown stays plain and portable.
 */
export function Editor({ initialMarkdown, onChange }: EditorProps) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        codeBlock: false,
        dropcursor: { color: "var(--aqua)", width: 2 },
        link: { openOnClick: false, autolink: true, defaultProtocol: "https" },
      }),
      CodeBlockLowlight.configure({ lowlight, defaultLanguage: null }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Highlight,
      Placeholder.configure({ placeholder, includeChildren: false }),
      Markdown,
      SlashCommand,
      EmojiPicker,
      BlockShortcuts,
    ],
    content: initialMarkdown,
    contentType: "markdown",
    editorProps: {
      attributes: {
        class: "atlas-prose",
        "aria-label": "Note body",
        spellcheck: "true",
      },
    },
    onUpdate: ({ editor: current }) => onChange(current.getMarkdown()),
  });

  if (!editor) {
    return null;
  }

  return (
    <div className="relative">
      <BlockHandle editor={editor} />
      <EditorContent editor={editor} />
      <BubbleToolbar editor={editor} />
    </div>
  );
}
