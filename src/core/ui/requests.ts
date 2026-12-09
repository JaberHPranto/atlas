/**
 * App-wide UI requests between pieces that aren't parent and child: the home
 * page opens the command palette, the palette asks the library for an inline
 * "new note" row. Plain DOM events, so no feature imports another.
 */
const NEW_ENTRY = "atlas:new-entry";
const OPEN_PALETTE = "atlas:open-palette";

export type NewEntryKind = "new-note" | "new-folder";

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
