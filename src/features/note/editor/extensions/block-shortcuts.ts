import { Extension } from "@tiptap/core";

/** Notion-style block shortcuts that TipTap doesn't ship: Ctrl+D duplicates the current block. */
export const BlockShortcuts = Extension.create({
  name: "blockShortcuts",

  addKeyboardShortcuts() {
    return {
      "Mod-d": ({ editor }) => {
        const { $from } = editor.state.selection;
        if ($from.depth < 1) {
          return false;
        }
        const start = $from.before(1);
        const node = editor.state.doc.nodeAt(start);
        if (!node) {
          return false;
        }
        return editor
          .chain()
          .insertContentAt(start + node.nodeSize, node.toJSON())
          .run();
      },
    };
  },
});
