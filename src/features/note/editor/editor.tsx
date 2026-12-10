import type { Editor as TiptapEditor } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import { useEffect, useRef } from "react";
import { ReviewControls } from "../ai/review-controls";
import { BlockHandle } from "./block-handle";
import { BubbleToolbar } from "./bubble-toolbar";
import { editorExtensions } from "./extensions";
import { TableToolbar } from "./table-toolbar";

interface EditorProps {
  /**
   * The note's Markdown. When it changes to something this editor didn't
   * write (a rename rewrote a link, or the file changed on disk), the editor
   * loads it; echoes of its own saves are ignored.
   */
  markdown: string;
  /** The note's vault path; image paths in the note are relative to it. */
  notePath: string;
  onChange: (markdown: string) => void;
  /** Gets the editor once it exists, for panes that insert into the note. */
  onReady?: (editor: TiptapEditor | null) => void;
}

/**
 * The note editor: Notion-style blocks on top of TipTap, Markdown in and out.
 * Slash menu, block handle (add / drag / turn into), selection toolbar, code
 * highlighting, highlights and emoji. Markdown stays plain and portable.
 */
export function Editor({ markdown, notePath, onChange, onReady }: EditorProps) {
  // Recent bodies this editor produced, so a save coming back isn't mistaken
  // for an outside change while the user keeps typing.
  const written = useRef<string[]>([markdown]);
  const editor = useEditor({
    extensions: editorExtensions(),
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
    if (!editor) {
      return;
    }
    const storage = (
      editor.storage as unknown as Record<string, { path: string } | undefined>
    ).noteContext;
    if (storage) {
      storage.path = notePath;
    }
  }, [editor, notePath]);

  useEffect(() => {
    onReady?.(editor);
    return () => onReady?.(null);
  }, [editor, onReady]);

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
      <TableToolbar editor={editor} />
      <ReviewControls editor={editor} />
    </div>
  );
}
