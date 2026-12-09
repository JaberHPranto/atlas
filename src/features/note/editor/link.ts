const SAFE_SCHEMES = ["http:", "https:", "mailto:"];
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/iu;

/**
 * Turns what the user typed into a link target, or null if it isn't one.
 * Bare domains get https://; only http(s) and mailto are allowed, so a note can
 * never hold a `javascript:` link.
 */
export function normalizeLink(input: string): string | null {
  const text = input.trim();
  if (!text) {
    return null;
  }
  const withScheme = HAS_SCHEME.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(withScheme);
    return SAFE_SCHEMES.includes(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}
