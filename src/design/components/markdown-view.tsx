import { CodeBlockLowlight } from "@tiptap/extension-code-block-lowlight";
import { Highlight } from "@tiptap/extension-highlight";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import { Markdown } from "@tiptap/markdown";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { common, createLowlight } from "lowlight";
import { useEffect } from "react";
import { cx } from "../cx";

const lowlight = createLowlight(common);

/** Plain Markdown, read only. Raw HTML never survives: the schema drops it. */
const EXTENSIONS = [
  StarterKit.configure({
    codeBlock: false,
    link: {
      openOnClick: true,
      autolink: false,
      HTMLAttributes: { target: "_blank", rel: "noopener noreferrer" },
    },
  }),
  CodeBlockLowlight.configure({ lowlight, defaultLanguage: null }),
  TaskList,
  TaskItem.configure({ nested: true }),
  Highlight,
  TableKit.configure({ table: { resizable: false } }),
  Markdown,
];

interface MarkdownViewProps {
  className?: string;
  markdown: string;
}

/**
 * Shows Markdown with the note typography, compact and without the ruled
 * lines: code is highlighted, tables and lists look like they do in notes.
 * New text replaces the content in place, so a streaming answer can update
 * it many times a second.
 */
export function MarkdownView({ markdown, className }: MarkdownViewProps) {
  const editor = useEditor({
    extensions: EXTENSIONS,
    editable: false,
    content: markdown,
    contentType: "markdown",
    editorProps: {
      attributes: { class: cx("atlas-prose is-compact", className) },
    },
  });

  useEffect(() => {
    if (editor && !editor.isDestroyed) {
      editor.commands.setContent(markdown, {
        contentType: "markdown",
        emitUpdate: false,
      });
    }
  }, [editor, markdown]);

  return <EditorContent editor={editor} />;
}
