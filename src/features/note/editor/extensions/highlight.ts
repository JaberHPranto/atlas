import { Highlight } from "@tiptap/extension-highlight";

/** Highlight colours. Butter is the default and is written as plain `==text==`. */
export const HIGHLIGHT_TONES = ["butter", "aqua", "mint", "coral"] as const;
export type HighlightTone = (typeof HIGHLIGHT_TONES)[number];

const TONE_WORDS = HIGHLIGHT_TONES.filter((t) => t !== "butter").join("|");

/** `==text==`, optionally followed by `{aqua}`, `{mint}` or `{coral}`. */
const HIGHLIGHT = new RegExp(
  `^==(?!\\s)(?<text>[^=]*[^=\\s])==(?:\\{(?<tone>${TONE_WORDS})\\})?`,
  "u"
);

function toneOf(value: unknown): HighlightTone | null {
  return HIGHLIGHT_TONES.find((t) => t === value && t !== "butter") ?? null;
}

/**
 * The highlight mark with four colours. Markdown stays plain: `==text==` is
 * the default marker and `==text=={coral}` picks another, so the file reads
 * fine in any editor that only knows `==`.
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
    };
  },
  renderMarkdown: (node, h) => {
    const tone = toneOf(node.attrs?.tone);
    return `==${h.renderChildren(node)}==${tone ? `{${tone}}` : ""}`;
  },
  parseMarkdown: (token, h) =>
    h.applyMark("highlight", h.parseInline(token.tokens ?? []), {
      tone: toneOf((token as { tone?: string }).tone),
    }),
  markdownTokenizer: {
    name: "highlight",
    level: "inline",
    start: (src) => src.indexOf("=="),
    tokenize(src, _, h) {
      const match = HIGHLIGHT.exec(src);
      if (!match?.groups) {
        return;
      }
      const { text: inner = "", tone = null } = match.groups;
      const text = inner.trim();
      return {
        type: "highlight",
        raw: match[0],
        text,
        tone,
        tokens: h.inlineTokens(text),
      };
    },
  },
});
