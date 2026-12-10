import { CanvasIcon } from "@hugeicons/core-free-icons";
import { useEffect, useState } from "react";
import { vault } from "@/core/platform";
import { onBoardSaved, requestBoardEditor } from "@/core/ui/requests";
import { useVaultInfo } from "@/core/vault/queries";
import { Icon } from "@/design";

/**
 * A board shown in a note: its picture (kept in step with the board) and a
 * caption bar with Edit board, which opens it over the note.
 */
export function BoardPicture({
  board,
  title,
}: {
  /** The board's vault path (`…/Message flow.excalidraw`). */
  board: string;
  title: string;
}) {
  const info = useVaultInfo();
  const [version, setVersion] = useState(0);
  const [missing, setMissing] = useState(false);

  useEffect(
    () =>
      onBoardSaved((saved) => {
        if (saved === board) {
          setMissing(false);
          setVersion((v) => v + 1);
        }
      }),
    [board]
  );

  // Looked up on every render, with the save count, so a save shows at once.
  const url = info.data ? vault.fileUrl(`${info.data.root}/${board}.svg`) : "";
  const shown =
    version > 0 && url.startsWith("/api/") ? `${url}&v=${version}` : url;

  return (
    <>
      <div className="note-board-picture">
        {missing || !url ? (
          <span className="note-board-empty">Nothing drawn yet</span>
        ) : (
          // biome-ignore lint/correctness/useImageSize: a board's size isn't known; CSS fits it
          // biome-ignore lint/a11y/noNoninteractiveElementInteractions: load and error events, not interactions
          <img
            alt={title}
            draggable={false}
            loading="lazy"
            onError={() => setMissing(true)}
            onLoad={() => setMissing(false)}
            src={shown}
          />
        )}
      </div>
      <figcaption className="note-image-caption" contentEditable={false}>
        <Icon className="text-aqua shrink-0" icon={CanvasIcon} size={14} />
        <span className="note-board-title">{title}</span>
        <span className="text-faint">· board</span>
        <span className="flex-1" />
        <button
          className="note-board-edit"
          onClick={() => requestBoardEditor(board)}
          type="button"
        >
          Edit board
        </button>
      </figcaption>
    </>
  );
}
