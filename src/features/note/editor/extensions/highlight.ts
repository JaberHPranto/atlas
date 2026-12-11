import { Highlight } from "@tiptap/extension-highlight";

/** Highlight colours. Butter is the default and is written as plain `==text==`. */
export const HIGHLIGHT_TONES = ["butter", "aqua", "mint", "coral"] as const;
export type HighlightTone = (typeof HIGHLIGHT_TONES)[number];

const TONE_WORDS = HIGHLIGHT_TONES.filter((t) => t !== "butter").join("|");

/**
 * `==text==`, optionally followed by a colour `{aqua}`, a note `{butter: why}`
 * or both `{coral: why}`. A bare `{butter}` is not a colour, so it stays text.
 */
const HIGHLIGHT = new RegExp(
  `^==(?!\\s)(?<text>[^=]*[^=\\s])==(?:\\{(?:(?<tone>${TONE_WORDS})|(?<noteTone>butter|${TONE_WORDS})?:[ ]?(?<note>[^{}\\n]*[^{}\\s]))\\})?`,
  "u"
);

function toneOf(value: unknown): HighlightTone | null {
  return HIGHLIGHT_TONES.find((t) => t === value && t !== "butter") ?? null;
}

/** A note is one short line: no braces (they end it in the file) and no breaks. */
export function cleanNote(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const note = value.replace(/[{}]/gu, "").replace(/\s+/gu, " ").trim();
  return note || null;
}

/** What follows the closing `==` in the file: `{aqua}`, `{butter: note}` or `{coral: note}`. */
function suffix(tone: HighlightTone | null, note: string | null): string {
  if (note) {
    return `{${tone ?? "butter"}: ${note}}`;
  }
  return tone ? `{${tone}}` : "";
}

/**
 * The highlight mark with four colours and an optional note. Markdown stays
 * plain: `==text==` is the default marker, `==text=={coral}` picks another
 * and `==text=={coral: check this}` adds a note, so the file reads fine in
 * any editor that only knows `==`.
 */
export const ToneHighlight = Highlight.extend({
  addAttributes() {
    return {
      tone: {
        default: null,
        parseHTML: (element) => toneOf(element.getAttribute("data-tone")),
        renderHTML: ({ tone }) => {
          const name = toneOf(tone);
          return name ? { "data-tone": name } : {};
        },
      },
      note: {
        default: null,
        parseHTML: (element) => cleanNote(element.getAttribute("data-note")),
        renderHTML: ({ note }) => {
          const text = cleanNote(note);
          return text ? { "data-note": text } : {};
        },
      },
    };
  },
  renderMarkdown: (node, h) =>
    `==${h.renderChildren(node)}==${suffix(toneOf(node.attrs?.tone), cleanNote(node.attrs?.note))}`,
  parseMarkdown: (token, h) => {
    const { tone, note } = token as { tone?: string; note?: string };
    return h.applyMark("highlight", h.parseInline(token.tokens ?? []), {
      tone: toneOf(tone),
      note: cleanNote(note),
    });
  },
  markdownTokenizer: {
    name: "highlight",
    level: "inline",
    start: (src) => src.indexOf("=="),
    tokenize(src, _, h) {
      const match = HIGHLIGHT.exec(src);
      if (!match?.groups) {
        return;
      }
      const { text: inner = "", tone, noteTone, note } = match.groups;
      const text = inner.trim();
      return {
        type: "highlight",
        raw: match[0],
        text,
        tone: tone ?? noteTone ?? null,
        note: note ?? null,
        tokens: h.inlineTokens(text),
      };
    },
  },
});
