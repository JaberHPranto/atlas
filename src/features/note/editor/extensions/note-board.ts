import type { Editor } from "@tiptap/core";
import { vault } from "@/core/platform";
import { requestBoardEditor } from "@/core/ui/requests";

const BOARD_EXT = /\.excalidraw$/u;

/**
 * `/board`: creates a board that belongs to this note (in its `_attachments`
 * folder), puts its picture where the caret is and opens it for drawing.
 * The picture appears once something is drawn and the board saves.
 */
export async function startNoteBoard(editor: Editor): Promise<void> {
  const storage = (
    editor.storage as unknown as Record<string, { path: string } | undefined>
  ).noteContext;
  if (!storage?.path) {
    return;
  }
  const board = await vault.createNoteBoard(storage.path, "Board");
  const title = board.path.split("/").pop()?.replace(BOARD_EXT, "") ?? "Board";
  editor
    .chain()
    .focus()
    .insertContent([
      { type: "image", attrs: { src: board.src, alt: title, title: null } },
      { type: "paragraph" },
    ])
    .run();
  requestBoardEditor(board.path);
}
