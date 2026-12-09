/**
 * `[[Wiki links]]`, matching the Rust side (`src-tauri/src/vault/links.rs`).
 * A target is a note's file name ("Rate limiter") or vault path
 * ("System Design/Rate limiter"), optionally with `#Heading` and `|label`.
 */

/** A `[[link]]`: target, then optional `#heading` and `|label`. */
const WIKI_LINK =
  /\[\[(?<target>[^[\]|#\n]+)(?:#(?<heading>[^[\]|\n]*))?(?:\|(?<label>[^[\]\n]*))?\]\]/gu;
const FENCE = /^\s*(?<marker>```|~~~)/u;
const INLINE_CODE = /(?<ticks>`+)[^`]*?\k<ticks>/gu;
const BACKSLASH = /\\/gu;
const MD_EXT = /\.md$/u;
const EDGE_SLASHES = /^\/+|\/+$/gu;

/** The lookup key for a target: no heading, no `.md`, `/` separators, lowercase. */
export function linkKey(target: string): string {
  return (target.split("#")[0] ?? "")
    .trim()
    .replace(MD_EXT, "")
    .replace(BACKSLASH, "/")
    .replace(EDGE_SLASHES, "")
    .toLowerCase();
}

/** The keys a note answers to: its file name, its path, its title. */
export function noteKeys(
  path: string,
  title: string
): [stem: string, path: string, title: string] {
  const pathKey = linkKey(path);
  return [pathKey.split("/").at(-1) ?? pathKey, pathKey, linkKey(title)];
}

/**
 * Calls `visit` for every link outside code. When `visit` returns a string, the
 * link is replaced by it; the rewritten text is returned.
 */
export function mapLinks(
  markdown: string,
  visit: (link: {
    target: string;
    heading?: string;
    label?: string;
    line: string;
  }) => string | undefined
): string {
  let fence: string | null = null;
  return markdown
    .split("\n")
    .map((line) => {
      const marker = FENCE.exec(line)?.groups?.marker;
      if (fence) {
        if (marker === fence) {
          fence = null;
        }
        return line;
      }
      if (marker) {
        fence = marker;
        return line;
      }
      // Leave inline code alone: split around it and only scan the rest.
      const parts: string[] = [];
      let last = 0;
      for (const code of line.matchAll(INLINE_CODE)) {
        parts.push(scan(line.slice(last, code.index), line, visit), code[0]);
        last = code.index + code[0].length;
      }
      parts.push(scan(line.slice(last), line, visit));
      return parts.join("");
    })
    .join("\n");
}

function scan(
  text: string,
  line: string,
  visit: Parameters<typeof mapLinks>[1]
): string {
  return text.replace(
    WIKI_LINK,
    (whole, target: string, heading?: string, label?: string) => {
      if (!target.trim()) {
        return whole;
      }
      return visit({ target: target.trim(), heading, label, line }) ?? whole;
    }
  );
}

/** Every link target in `markdown`, in order, with the line it sits on. */
export function extractLinks(
  markdown: string
): { target: string; line: string }[] {
  const found: { target: string; line: string }[] = [];
  mapLinks(markdown, ({ target, line }) => {
    found.push({ target, line: line.trim() });
  });
  return found;
}

/** Points links whose key is in `renames` at the new target, keeping heading and label. */
export function rewriteLinks(
  markdown: string,
  renames: Map<string, string>
): string {
  return mapLinks(markdown, ({ target, heading, label }) => {
    const next = renames.get(linkKey(target));
    if (next === undefined) {
      return;
    }
    return `[[${next}${heading === undefined ? "" : `#${heading}`}${label === undefined ? "" : `|${label}`}]]`;
  });
}
