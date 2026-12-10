import { CodeBlockLowlight } from "@tiptap/extension-code-block-lowlight";
import type { NodeViewProps } from "@tiptap/react";
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditorState,
} from "@tiptap/react";
import { useEffect, useState } from "react";
import { resolvedTheme, useUiPref } from "@/core/ui/prefs";
import { cx } from "@/design";

/** A Mermaid source starter, for `/diagram`. */
export const DIAGRAM_STARTER = `flowchart LR
  Phone --> Gateway[WebSocket gateway]
  Gateway --> Queue
  Queue --> Workers[Fan-out workers]`;

/** Waits this long after typing stops before redrawing a diagram. */
const REDRAW_DELAY = 300;

/** The drawn diagram, or Mermaid's message when the source has a mistake. */
function MermaidPreview({
  source,
  onEdit,
}: {
  source: string;
  onEdit: () => void;
}) {
  useUiPref("theme");
  const dark = resolvedTheme() === "dark";
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!source.trim()) {
      setSvg(null);
      setError(null);
      return;
    }
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const { renderMermaid } = await import("./mermaid-render");
        const drawn = await renderMermaid(source, dark);
        if (current) {
          setSvg(drawn);
          setError(null);
        }
      } catch (err) {
        if (current) {
          setError(err instanceof Error ? err.message : String(err));
        }
      }
    }, REDRAW_DELAY);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [source, dark]);

  if (error) {
    return (
      <p className="note-diagram-error" role="alert">
        {error.split("\n")[0]}
      </p>
    );
  }
  if (!svg) {
    return <p className="note-diagram-empty">Write a Mermaid diagram above.</p>;
  }
  return (
    <button
      aria-label="Edit the diagram"
      className="note-diagram"
      contentEditable={false}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: Mermaid's own SVG, drawn with securityLevel "strict" (sanitised, no scripts or clicks)
      dangerouslySetInnerHTML={{ __html: svg }}
      onClick={onEdit}
      type="button"
    />
  );
}

function CodeBlockView({ node, editor, getPos }: NodeViewProps) {
  const language = (node.attrs.language as string | null) ?? null;
  const isDiagram = language === "mermaid";
  // The source shows while the cursor is inside the block (or there's
  // nothing drawn yet); otherwise a diagram shows only its drawing.
  const editing = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const pos = typeof getPos === "function" ? getPos() : undefined;
      if (!isDiagram || pos === undefined) {
        return false;
      }
      const { from, to } = e.state.selection;
      return from > pos && to < pos + node.nodeSize;
    },
  });
  const source = node.textContent;
  const showSource = !isDiagram || editing || !source.trim();

  const edit = () => {
    const pos = typeof getPos === "function" ? getPos() : undefined;
    if (pos !== undefined) {
      editor
        .chain()
        .focus()
        .setTextSelection(pos + 1 + source.length)
        .run();
    }
  };

  return (
    <NodeViewWrapper
      className={cx("note-code", isDiagram && "note-code-diagram")}
      data-language={language ?? undefined}
    >
      <pre className={cx(!showSource && "note-code-hidden")}>
        {isDiagram ? (
          <span className="note-code-label" contentEditable={false}>
            Mermaid
          </span>
        ) : null}
        <NodeViewContent<"code"> as="code" />
      </pre>
      {isDiagram ? <MermaidPreview onEdit={edit} source={source} /> : null}
    </NodeViewWrapper>
  );
}

/**
 * Code blocks, highlighted. A ```mermaid block also draws its diagram; the
 * Markdown stays a plain fenced block, which GitHub and Obsidian draw too.
 */
export const CodeBlock = CodeBlockLowlight.extend({
  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockView);
  },
});
