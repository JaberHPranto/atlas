import { useEffect, useRef, useState } from "react";
import { onBoardEditorRequest } from "@/core/ui/requests";
import type { SaveStatus } from "@/core/vault/use-autosave";
import { SaveIndicator } from "@/design";
import type { BoardActions } from "./board-canvas";
import { BoardSurface } from "./board-view";

const BOARD_EXT = /\.excalidraw$/u;

/**
 * A board shown in a note, opened over the note full size ("Edit board").
 * Escape belongs to the board (it clears the selection), so Done closes it.
 */
export function BoardEditorDialog() {
  const ref = useRef<HTMLDialogElement>(null);
  const [path, setPath] = useState<string | null>(null);
  const [status, setStatus] = useState<SaveStatus>("idle");
  const actions = useRef<BoardActions | null>(null);

  useEffect(
    () =>
      onBoardEditorRequest((next) => {
        actions.current = null;
        setPath(next);
      }),
    []
  );

  useEffect(() => {
    const dialog = ref.current;
    if (path && dialog && !dialog.open) {
      dialog.showModal();
    } else if (!path && dialog?.open) {
      dialog.close();
    }
  }, [path]);

  const done = async () => {
    await actions.current?.saveNow();
    setPath(null);
  };

  const title = path?.split("/").pop()?.replace(BOARD_EXT, "") ?? "";

  return (
    <dialog
      aria-label={`Board: ${title}`}
      className="bg-window text-text m-0 h-dvh max-h-none w-dvw max-w-none p-0 backdrop:bg-black/55"
      onCancel={(e) => e.preventDefault()}
      ref={ref}
    >
      {path ? (
        <div className="flex size-full flex-col">
          <header className="border-line flex h-14 shrink-0 items-center gap-3 border-b px-5 text-[13.5px]">
            <span className="font-semibold">{title}</span>
            <span className="text-faint">board</span>
            <span className="flex-1" />
            <SaveIndicator status={status} />
            <button
              className="bg-butter text-ink h-9 rounded-full px-4 text-[13px] font-semibold"
              onClick={done}
              type="button"
            >
              Done
            </button>
          </header>
          <div className="relative min-h-0 flex-1">
            <BoardSurface
              key={path}
              onReady={(ready) => {
                actions.current = ready;
              }}
              onStatus={setStatus}
              path={path}
            />
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
