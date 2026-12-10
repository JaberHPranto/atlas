import {
  Alert02Icon,
  ArrowDown01Icon,
  ArrowUp01Icon,
  Loading03Icon,
} from "@hugeicons/core-free-icons";
import type { Editor } from "@tiptap/core";
import { useEffect } from "react";
import type { NoteAction } from "@/core/platform/types";
import { Button, Icon, IconButton } from "@/design";
import type { Review } from "./review";
import { discardChanges, endReview, focusChange, keepChanges } from "./review";
import type { AiPhase, AiSession } from "./use-ai-session";

const NAMES: Record<NoteAction, string> = {
  cleanUp: "Clean-up",
  summarize: "Summary",
  diagram: "Diagram",
};

const WORKING: Record<NoteAction, string> = {
  cleanUp: "Cleaning up",
  summarize: "Summarizing",
  diagram: "Drawing a diagram of",
};

const BAR =
  "pointer-events-auto flex h-13 items-center gap-2.5 rounded-full border border-line-strong bg-raised pr-2 pl-4.5 text-[13px] whitespace-nowrap shadow-[0_16px_36px_rgb(0_0_0/0.45)]";

/** Keys while reviewing: Enter keeps, Backspace undoes, arrows move, Escape discards the rest. */
function useReviewKeys(editor: Editor, review: Review) {
  useEffect(() => {
    const change = review.changes[review.current];
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        !change ||
        event.ctrlKey ||
        event.altKey ||
        target?.closest("input, textarea, button, [role=menu]")
      ) {
        return;
      }
      if (event.key === "Enter") {
        keepChanges(editor, [change.id]);
      } else if (event.key === "Backspace") {
        discardChanges(editor, [change.id]);
      } else if (event.key === "ArrowDown") {
        focusChange(editor, review.current + 1);
      } else if (event.key === "ArrowUp") {
        focusChange(editor, review.current - 1);
      } else if (event.key === "Escape") {
        endReview(editor);
      } else {
        return;
      }
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editor, review]);
}

function ReviewToolbar({ editor, review }: { editor: Editor; review: Review }) {
  useReviewKeys(editor, review);
  const count = review.changes.length;
  return (
    <div aria-label="Review AI changes" className={BAR} role="toolbar">
      <span className="font-semibold">{NAMES[review.action]}</span>
      <span aria-live="polite" className="text-muted">
        {count === 1 ? "1 change" : `${count} changes`} · {review.current + 1}{" "}
        of {count}
      </span>
      <IconButton
        disabled={review.current === 0}
        icon={ArrowUp01Icon}
        label="Previous change"
        onClick={() => focusChange(editor, review.current - 1)}
      />
      <IconButton
        disabled={review.current === count - 1}
        icon={ArrowDown01Icon}
        label="Next change"
        onClick={() => focusChange(editor, review.current + 1)}
      />
      <span className="bg-line-strong h-6 w-px" />
      <Button onClick={() => endReview(editor)} variant="ghost">
        Discard all
      </Button>
      <Button
        onClick={() =>
          keepChanges(
            editor,
            review.changes.map((c) => c.id)
          )
        }
      >
        Keep all
      </Button>
    </div>
  );
}

function PhaseBar({ phase, onClose }: { phase: AiPhase; onClose: () => void }) {
  if (phase.kind === "working") {
    const what = phase.selected ? "the selection" : "the note";
    return (
      <div className={BAR} role="status">
        <Icon
          className="text-aqua animate-spin"
          icon={Loading03Icon}
          size={16}
        />
        <span>
          {WORKING[phase.action]} {what}…
        </span>
        <Button onClick={onClose} variant="ghost">
          Cancel
        </Button>
      </div>
    );
  }
  if (phase.kind === "message") {
    return (
      <div className={BAR} role={phase.tone === "error" ? "alert" : "status"}>
        {phase.tone === "error" ? (
          <Icon className="text-coral" icon={Alert02Icon} size={16} />
        ) : null}
        <span className="max-w-[min(560px,60vw)] truncate" title={phase.text}>
          {phase.text}
        </span>
        <Button onClick={onClose} variant="ghost">
          Close
        </Button>
      </div>
    );
  }
  return null;
}

/**
 * The floating bar at the bottom of the note: progress while the model works,
 * then the review (step through, keep all, discard all).
 */
export function ReviewBar({
  editor,
  session,
}: {
  editor: Editor | null;
  session: AiSession;
}) {
  const { phase, review, dismiss } = session;
  if (!(review && editor) && phase.kind === "idle") {
    return null;
  }
  return (
    <div className="pointer-events-none sticky bottom-5 z-20 flex justify-center">
      {review && editor ? (
        <ReviewToolbar editor={editor} review={review} />
      ) : (
        <PhaseBar onClose={dismiss} phase={phase} />
      )}
    </div>
  );
}
