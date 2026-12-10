import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { vault } from "@/core/platform";
import type { NoteAction } from "@/core/platform/types";
import type { BlockRange, Change } from "./review";
import {
  blocksFromMarkdown,
  markdownOfBlocks,
  planChanges,
  reviewOf,
  scopeOf,
  startReview,
} from "./review";

export type AiPhase =
  | { kind: "idle" }
  | { kind: "working"; action: NoteAction; selected: boolean }
  | { kind: "message"; text: string; tone: "error" | "info" };

/** Turns the model's answer into changes to review. */
function proposal(
  editor: Editor,
  action: NoteAction,
  range: BlockRange,
  answer: string
): Change[] {
  const { doc } = editor.state;
  if (action === "summarize") {
    const blocks = blocksFromMarkdown(editor, `> **Summary:** ${answer}`);
    return planChanges(doc, { start: range.start, end: range.start }, blocks);
  }
  if (action === "diagram") {
    const blocks = blocksFromMarkdown(
      editor,
      `\`\`\`mermaid\n${answer}\n\`\`\``
    );
    return planChanges(doc, { start: range.end, end: range.end }, blocks);
  }
  return planChanges(doc, range, blocksFromMarkdown(editor, answer));
}

const NOTHING_TO_DO: Record<NoteAction, string> = {
  cleanUp: "Nothing to clean up: the note reads fine as it is.",
  summarize: "The model sent no summary.",
  diagram: "The model sent no diagram.",
};

/**
 * One AI action at a time on the open note: send the note (or the selected
 * blocks), then review the answer in place. The note is read-only while the
 * model works and while changes are being reviewed.
 */
export function useAiSession(editor: Editor | null, title: string) {
  const [phase, setPhase] = useState<AiPhase>({ kind: "idle" });
  // Bumped on cancel or a new run, so a late answer is ignored.
  const ticket = useRef(0);
  const review = useEditorState({
    editor,
    selector: ({ editor: current }) =>
      current ? reviewOf(current.state) : null,
  });

  const locked = phase.kind === "working" || review !== null;
  useEffect(() => {
    if (editor && !editor.isDestroyed && editor.isEditable === locked) {
      editor.setEditable(!locked, false);
    }
  }, [editor, locked]);

  const run = useCallback(
    async (action: NoteAction) => {
      if (!editor || locked) {
        return;
      }
      const scope = scopeOf(editor);
      const markdown = markdownOfBlocks(editor, scope.range);
      if (markdown.trim() === "" && action !== "summarize") {
        setPhase({
          kind: "message",
          text: "Write something first.",
          tone: "info",
        });
        return;
      }
      ticket.current += 1;
      const mine = ticket.current;
      setPhase({ kind: "working", action, selected: scope.selected });
      try {
        const answer = await vault.aiNote(action, title, markdown);
        if (mine !== ticket.current || editor.isDestroyed) {
          return;
        }
        const changes = proposal(editor, action, scope.range, answer);
        if (changes.length === 0) {
          setPhase({
            kind: "message",
            text: NOTHING_TO_DO[action],
            tone: "info",
          });
          return;
        }
        setPhase({ kind: "idle" });
        startReview(editor, action, changes);
      } catch (error) {
        if (mine === ticket.current) {
          setPhase({
            kind: "message",
            text: error instanceof Error ? error.message : String(error),
            tone: "error",
          });
        }
      }
    },
    [editor, locked, title]
  );

  /** Stops waiting for an answer, or closes a message. */
  const dismiss = useCallback(() => {
    ticket.current += 1;
    setPhase({ kind: "idle" });
  }, []);

  return { phase, review, run, dismiss, busy: locked };
}

export type AiSession = ReturnType<typeof useAiSession>;
