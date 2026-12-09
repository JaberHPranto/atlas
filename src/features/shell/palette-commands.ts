import type { IconSvgElement } from "@hugeicons/react";

export interface PaletteCommand {
  /** Shortcut shown on the right, e.g. "Ctrl N". */
  hint?: string;
  icon: IconSvgElement;
  id: string;
  keywords?: string[];
  run: () => void;
  title: string;
}

/**
 * Commands whose title or keywords contain every typed word. Titles that
 * start with the query come first; the original order breaks ties.
 */
export function filterCommands(
  query: string,
  commands: PaletteCommand[]
): PaletteCommand[] {
  const words = query.toLowerCase().split(" ").filter(Boolean);
  if (words.length === 0) {
    return commands;
  }
  const q = query.trim().toLowerCase();
  return commands
    .map((cmd, order) => {
      const haystack = [cmd.title, ...(cmd.keywords ?? [])]
        .join(" ")
        .toLowerCase();
      const matches = words.every((w) => haystack.includes(w));
      const rank = cmd.title.toLowerCase().startsWith(q) ? 0 : 1;
      return { cmd, matches, rank, order };
    })
    .filter((c) => c.matches)
    .sort((a, b) => a.rank - b.rank || a.order - b.order)
    .map((c) => c.cmd);
}
