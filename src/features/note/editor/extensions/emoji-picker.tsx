import { Extension } from "@tiptap/core";
import { emojis } from "@tiptap/extension-emoji";
import { PluginKey } from "@tiptap/pm/state";
import Suggestion from "@tiptap/suggestion";
import { popupRenderer, SuggestionList } from "../suggestion-popup";

const EmojiKey = new PluginKey("emoji-picker");
const COLUMNS = 8;

interface EmojiChoice {
  emoji: string;
  name: string;
  /** Name and shortcodes: what ":rocket" should hit exactly. */
  names: string[];
  /** Names plus tags, for looser matches. */
  words: string[];
}

/** Unicode emoji with names and tags, from TipTap's dataset (skipping image-only custom ones). */
const CHOICES: EmojiChoice[] = emojis
  .filter((e): e is typeof e & { emoji: string } => typeof e.emoji === "string")
  .map((e) => {
    const names = [e.name, ...e.shortcodes].map((w) => w.toLowerCase());
    return {
      name: e.name,
      emoji: e.emoji,
      names,
      words: [...names, ...e.tags.map((t) => t.toLowerCase())],
    };
  });

/** Exact name or shortcode matches first, then prefix matches, then anything containing the query. */
export function searchEmoji(query: string, limit = COLUMNS * 5): EmojiChoice[] {
  const q = query.toLowerCase();
  const tiers: [EmojiChoice[], EmojiChoice[], EmojiChoice[]] = [[], [], []];
  for (const choice of CHOICES) {
    if (choice.names.includes(q)) {
      tiers[0].push(choice);
    } else if (choice.words.some((w) => w.startsWith(q))) {
      tiers[1].push(choice);
    } else if (choice.words.some((w) => w.includes(q))) {
      tiers[2].push(choice);
    }
  }
  return tiers.flat().slice(0, limit);
}

/**
 * ":" opens an emoji grid. Picking one inserts the emoji character itself, so
 * the Markdown file stays plain text that any editor shows correctly.
 */
export const EmojiPicker = Extension.create({
  name: "emojiPicker",

  addProseMirrorPlugins() {
    return [
      Suggestion<EmojiChoice>({
        editor: this.editor,
        pluginKey: EmojiKey,
        char: ":",
        allowedPrefixes: [" "],
        allow: ({ editor, state, range }) =>
          !editor.isActive("codeBlock") &&
          // "12:30" or "http:" shouldn't open the picker: need a letter right after ":".
          state.doc.textBetween(range.from, range.to).length >= 1,
        items: ({ query }) => (query.length >= 1 ? searchEmoji(query) : []),
        command: ({ editor, range, props }) =>
          editor
            .chain()
            .focus()
            .deleteRange(range)
            .insertContent(props.emoji)
            .run(),
        render: popupRenderer(SuggestionList<EmojiChoice>, (props) => ({
          items: props.items,
          command: props.command,
          columns: COLUMNS,
          renderItem: (choice: EmojiChoice) => (
            <span
              className="grid h-9 place-items-center text-xl"
              title={`:${choice.name}:`}
            >
              {choice.emoji}
            </span>
          ),
          itemKey: (choice: EmojiChoice) => choice.name,
          empty: props.query ? "No emoji found" : "Type to search emoji",
          label: "Insert an emoji",
        })),
      }),
    ];
  },
});
