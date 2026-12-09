import type { NoteKind } from "@/core/platform";

export const KIND_LABEL: Record<NoteKind, string> = {
  note: "Note",
  concept: "Concept",
  "case-study": "Case study",
  clip: "Clip",
  video: "Video",
};

/** "just now", "4m", "2h", "Mon", "3 Dec" — short enough for a list row. */
export function shortAgo(
  updatedAtSecs: number,
  now: Date = new Date()
): string {
  const diff = Math.max(0, now.getTime() / 1000 - updatedAtSecs);
  if (diff < 60) {
    return "just now";
  }
  if (diff < 3600) {
    return `${Math.floor(diff / 60)}m`;
  }
  if (diff < 86_400) {
    return `${Math.floor(diff / 3600)}h`;
  }
  const date = new Date(updatedAtSecs * 1000);
  if (diff < 6 * 86_400) {
    return date.toLocaleDateString("en-GB", { weekday: "short" });
  }
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export interface SnippetPart {
  match: boolean;
  /** Offset in the snippet, a stable React key. */
  start: number;
  text: string;
}

const OPEN = "\u0002";
const CLOSE = "\u0003";

/** Splits an FTS snippet (matches wrapped in \u0002…\u0003) into renderable parts. */
export function parseSnippet(snippet: string): SnippetPart[] {
  const parts: SnippetPart[] = [];
  let cursor = 0;
  while (cursor < snippet.length) {
    const open = snippet.indexOf(OPEN, cursor);
    const close = open === -1 ? -1 : snippet.indexOf(CLOSE, open + 1);
    if (open === -1 || close === -1) {
      parts.push({ text: snippet.slice(cursor), match: false, start: cursor });
      break;
    }
    if (open > cursor) {
      parts.push({
        text: snippet.slice(cursor, open),
        match: false,
        start: cursor,
      });
    }
    parts.push({
      text: snippet.slice(open + 1, close),
      match: true,
      start: open,
    });
    cursor = close + 1;
  }
  return parts;
}

/** Greeting by local hour. */
export function greeting(date: Date = new Date()): string {
  const hour = date.getHours();
  if (hour < 5) {
    return "Burning the midnight oil";
  }
  if (hour < 12) {
    return "Good morning";
  }
  if (hour < 17) {
    return "Good afternoon";
  }
  return "Good evening";
}
