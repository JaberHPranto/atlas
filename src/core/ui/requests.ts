/**
 * App-wide UI requests between pieces that aren't parent and child: the home
 * page opens the command palette, the palette asks the library for an inline
 * "new note" row, a board asks for a note picker. Plain DOM events, so no feature imports another.
 */
const NEW_ENTRY = "atlas:new-entry";
const OPEN_PALETTE = "atlas:open-palette";
const STUDY_VIDEO = "atlas:study-video";
const SCRATCHPAD = "atlas:scratchpad";
const EDIT_BOARD = "atlas:edit-board";
const BOARD_SAVED = "atlas:board-saved";

export type NewEntryKind = "new-note" | "new-folder" | "new-board";

export function requestNewEntry(kind: NewEntryKind) {
  window.dispatchEvent(
    new CustomEvent<NewEntryKind>(NEW_ENTRY, { detail: kind })
  );
}

export function onNewEntryRequest(handler: (kind: NewEntryKind) => void) {
  const listener = (event: Event) =>
    handler((event as CustomEvent<NewEntryKind>).detail);
  window.addEventListener(NEW_ENTRY, listener);
  return () => window.removeEventListener(NEW_ENTRY, listener);
}

export function requestPalette() {
  window.dispatchEvent(new Event(OPEN_PALETTE));
}

export function onPaletteRequest(handler: () => void) {
  window.addEventListener(OPEN_PALETTE, handler);
  return () => window.removeEventListener(OPEN_PALETTE, handler);
}

/** Opens the "Study a video" dialog. */
export function requestStudyVideo() {
  window.dispatchEvent(new Event(STUDY_VIDEO));
}

export function onStudyVideoRequest(handler: () => void) {
  window.addEventListener(STUDY_VIDEO, handler);
  return () => window.removeEventListener(STUDY_VIDEO, handler);
}

/** Opens the board at `path` over the page (a board shown in a note). */
export function requestBoardEditor(path: string) {
  window.dispatchEvent(new CustomEvent<string>(EDIT_BOARD, { detail: path }));
}

export function onBoardEditorRequest(handler: (path: string) => void) {
  const listener = (event: Event) =>
    handler((event as CustomEvent<string>).detail);
  window.addEventListener(EDIT_BOARD, listener);
  return () => window.removeEventListener(EDIT_BOARD, listener);
}

/** Tells pictures of the board at `path` (in notes) to reload. */
export function announceBoardSaved(path: string) {
  window.dispatchEvent(new CustomEvent<string>(BOARD_SAVED, { detail: path }));
}

export function onBoardSaved(handler: (path: string) => void) {
  const listener = (event: Event) =>
    handler((event as CustomEvent<string>).detail);
  window.addEventListener(BOARD_SAVED, listener);
  return () => window.removeEventListener(BOARD_SAVED, listener);
}

/** Opens the quick scratchpad (Ctrl ;). */
export function requestScratchpad() {
  window.dispatchEvent(new Event(SCRATCHPAD));
}

export function onScratchpadRequest(handler: () => void) {
  window.addEventListener(SCRATCHPAD, handler);
  return () => window.removeEventListener(SCRATCHPAD, handler);
}

const CHAT = "atlas:chat";

export interface ChatRequest {
  /** Text to quote in the message box (a selection from a note). */
  quote?: string;
}

/** Opens the chat panel, optionally quoting some text into the message box. */
export function requestChat(request: ChatRequest = {}) {
  window.dispatchEvent(new CustomEvent<ChatRequest>(CHAT, { detail: request }));
}

export function onChatRequest(handler: (request: ChatRequest) => void) {
  const listener = (event: Event) =>
    handler((event as CustomEvent<ChatRequest>).detail ?? {});
  window.addEventListener(CHAT, listener);
  return () => window.removeEventListener(CHAT, listener);
}
