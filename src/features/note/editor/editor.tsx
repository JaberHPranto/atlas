import { CodeBlockLowlight } from "@tiptap/extension-code-block-lowlight";
import { Highlight } from "@tiptap/extension-highlight";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Placeholder } from "@tiptap/extensions";
import { Markdown } from "@tiptap/markdown";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { common, createLowlight } from "lowlight";
import { useEffect, useRef } from "react";
import { BlockHandle } from "./block-handle";
import { BubbleToolbar } from "./bubble-toolbar";
import { BlockShortcuts } from "./extensions/block-shortcuts";
import { EmojiPicker } from "./extensions/emoji-picker";
import { SlashCommand } from "./extensions/slash-command";
import { WikiLink } from "./extensions/wiki-link";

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

interface EditorProps {
  /**
   * The note's Markdown. When it changes to something this editor didn't
   * write (a rename rewrote a link, or the file changed on disk), the editor
   * loads it; echoes of its own saves are ignored.
   */
  markdown: string;
  onChange: (markdown: string) => void;
}

/**
 * The note editor: Notion-style blocks on top of TipTap, Markdown in and out.
 * Slash menu, block handle (add / drag / turn into), selection toolbar, code
 * highlighting, highlights and emoji. Markdown stays plain and portable.
 */
export function Editor({ markdown, onChange }: EditorProps) {
  // Recent bodies this editor produced, so a save coming back isn't mistaken
  // for an outside change while the user keeps typing.
  const written = useRef<string[]>([markdown]);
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
      WikiLink,
    ],
    content: markdown,
    contentType: "markdown",
    editorProps: {
      attributes: {
        class: "atlas-prose",
        "aria-label": "Note body",
        spellcheck: "true",
      },
    },
    onUpdate: ({ editor: current }) => {
      const next = current.getMarkdown();
      written.current = [next, ...written.current].slice(0, 20);
      onChange(next);
    },
  });

  useEffect(() => {
    if (!editor || written.current.includes(markdown)) {
      return;
    }
    written.current = [markdown];
    editor.commands.setContent(markdown, {
      contentType: "markdown",
      emitUpdate: false,
    });
  }, [editor, markdown]);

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
