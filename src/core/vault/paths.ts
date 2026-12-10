/**
 * Resolves an image `src` written in a note (relative to the note's folder,
 * URL-encoded, as Markdown apps expect) to a vault-relative path. Returns
 * null for web URLs, data URLs, and paths that climb out of the vault.
 */
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/iu;

export function resolveNoteRelative(
  notePath: string,
  src: string
): string | null {
  if (HAS_SCHEME.test(src)) {
    return null;
  }
  let decoded: string;
  try {
    decoded = decodeURI(src);
  } catch {
    return null;
  }
  const parts = src.startsWith("/") ? [] : notePath.split("/").slice(0, -1);
  for (const piece of decoded.split("/")) {
    if (piece === "" || piece === ".") {
      continue;
    }
    if (piece === "..") {
      if (parts.length === 0) {
        return null;
      }
      parts.pop();
    } else {
      parts.push(piece);
    }
  }
  return parts.length > 0 ? parts.join("/") : null;
}

/**
 * The `src` a note at `notePath` uses for the vault file at `vaultPath`:
 * relative to the note's folder and URL-encoded, as Markdown apps expect.
 * The inverse of `resolveNoteRelative`.
 */
export function srcFromNote(notePath: string, vaultPath: string): string {
  const depth = notePath.split("/").length - 1;
  // encodeURI leaves # and ? alone, but in a link they'd end the path.
  const encoded = encodeURI(vaultPath)
    .replaceAll("#", "%23")
    .replaceAll("?", "%3F");
  return `${"../".repeat(depth)}${encoded}`;
}

/** The board a picture belongs to, if `vaultPath` is a board's picture. */
export function boardOfPicture(vaultPath: string): string | null {
  return vaultPath.endsWith(".excalidraw.svg")
    ? vaultPath.slice(0, -".svg".length)
    : null;
}
