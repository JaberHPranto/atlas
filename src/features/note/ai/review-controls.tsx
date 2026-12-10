import { Cancel01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { useLayoutEffect, useState } from "react";
import { cx, Icon } from "@/design";
import { discardChanges, keepChanges, reviewOf } from "./review";

/** Width the pill needs to sit in the margin beside a change. */
const PILL_ROOM = 160;

/**
 * Keep and undo buttons pinned to the top-right corner of the change in
 * focus. Lives inside the editor's wrapper, which is `relative`.
 */
export function ReviewControls({ editor }: { editor: Editor }) {
  const review = useEditorState({
    editor,
    selector: ({ editor: current }) => reviewOf(current.state),
  });
  const change = review?.changes[review.current];
  const [spot, setSpot] = useState<{ top: number; beside: boolean } | null>(
    null
  );

  useLayoutEffect(() => {
    if (!change) {
      setSpot(null);
      return;
    }
    const place = () => {
      const anchor = editor.view.dom.querySelector<HTMLElement>(
        `[data-ai-change="${change.id}"]`
      );
      const wrapper = editor.view.dom.parentElement?.parentElement;
      if (!(anchor && wrapper)) {
        setSpot(null);
        return;
      }
      const box = wrapper.getBoundingClientRect();
      const offset = anchor.getBoundingClientRect().top - box.top;
      // In the margin beside the change when the window leaves room for it,
      // else just above it.
      const pane = wrapper.closest("article")?.parentElement;
      const room = pane ? pane.getBoundingClientRect().right - box.right : 0;
      setSpot(
        room >= PILL_ROOM
          ? { top: offset, beside: true }
          : { top: offset - 40, beside: false }
      );
      anchor.scrollIntoView({ block: "nearest", behavior: "smooth" });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(editor.view.dom);
    return () => observer.disconnect();
  }, [editor, change]);

  if (!(change && spot)) {
    return null;
  }
  return (
    <div
      aria-label="This change"
      className={cx(
        "border-line-strong bg-raised absolute z-20 flex h-8 items-center gap-0.5 rounded-full border px-1 shadow-[0_8px_20px_rgb(0_0_0/0.35)]",
        spot.beside ? "left-[calc(100%+14px)]" : "right-0"
      )}
      role="toolbar"
      style={{ top: spot.top }}
    >
      <button
        aria-label="Keep this change"
        className="bg-mint/16 text-mint hover:bg-mint/26 grid size-6.5 place-items-center rounded-full"
        onClick={() => keepChanges(editor, [change.id])}
        onMouseDown={(e) => e.preventDefault()}
        title="Keep (Enter)"
        type="button"
      >
        <Icon icon={Tick02Icon} size={14} />
      </button>
      <button
        aria-label="Undo this change"
        className="text-muted hover:bg-hover hover:text-text grid size-6.5 place-items-center rounded-full"
        onClick={() => discardChanges(editor, [change.id])}
        onMouseDown={(e) => e.preventDefault()}
        title="Undo (Backspace)"
        type="button"
      >
        <Icon icon={Cancel01Icon} size={14} />
      </button>
      <span className="text-muted pr-2 pl-1 text-[11.5px]">{change.label}</span>
    </div>
  );
}
