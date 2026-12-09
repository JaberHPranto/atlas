import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Placeholder } from "@tiptap/extensions";
import { Markdown } from "@tiptap/markdown";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";

interface EditorProps {
  /** Markdown body to start from. Later changes to this prop are ignored. */
  initialMarkdown: string;
  onChange: (markdown: string) => void;
}

/**
 * The note editor: TipTap with Markdown in and out. Custom Atlas nodes
 * (timestamp chips, highlights, Mermaid, boards) are added in later milestones.
 */
export function Editor({ initialMarkdown, onChange }: EditorProps) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: { openOnClick: false, autolink: true } }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({
        placeholder: "Start writing, or type / for blocks soon…",
      }),
      Markdown,
    ],
    content: initialMarkdown,
    contentType: "markdown",
    editorProps: {
      attributes: { class: "atlas-prose", "aria-label": "Note body" },
    },
    onUpdate: ({ editor: current }) => onChange(current.getMarkdown()),
  });

  return <EditorContent editor={editor} />;
}
