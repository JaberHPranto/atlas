import { PlayIcon } from "@hugeicons/core-free-icons";
import type { Editor, JSONContent } from "@tiptap/core";
import { mergeAttributes, Node } from "@tiptap/core";
import type { Transaction } from "@tiptap/pm/state";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import type { NodeViewProps } from "@tiptap/react";
import { NodeViewWrapper, ReactNodeViewRenderer } from "@tiptap/react";
import {
  formatTime,
  parseTime,
  timeParam,
  timestampHref,
  videoId,
} from "@/core/video/youtube";
import { Icon } from "@/design";
import { activePlayer } from "../../video/player";

/** `[12:34](https://www.youtube.com/watch?v=ID&t=754s)`: link text must be a time. */
const TIMESTAMP_START = /\[(?:\d{1,2}:)?\d{1,2}:\d{2}\]\(/u;
const TIMESTAMP_LINK =
  /^\[(?<text>(?:\d{1,2}:)?\d{1,2}:\d{2})\]\((?<href>https?:\/\/[^)\s]+)\)/u;

interface TimestampAttrs {
  seconds: number;
  videoId: string;
}

function TimestampView({ node, selected }: NodeViewProps) {
  const attrs = node.attrs as TimestampAttrs;
  const player = activePlayer(attrs.videoId);
  return (
    <NodeViewWrapper as="span">
      <button
        className={
          selected ? "timestamp-chip timestamp-chip-selected" : "timestamp-chip"
        }
        contentEditable={false}
        onClick={() => activePlayer(attrs.videoId)?.seek(attrs.seconds)}
        title={
          player
            ? `Play from ${formatTime(attrs.seconds)}`
            : "Open this note's video to jump here"
        }
        type="button"
      >
        <Icon icon={PlayIcon} size={11} />
        {formatTime(attrs.seconds)}
      </button>
    </NodeViewWrapper>
  );
}

/**
 * Inserts at the caret if the user has put one in the note; a note that was
 * never clicked into gets additions at its end, not above its first line.
 */
export function insertIntoNote(
  editor: Editor,
  content: JSONContent | JSONContent[]
) {
  const { selection } = editor.state;
  const chain = editor.chain();
  if (selection instanceof NodeSelection) {
    // A selected block (say, the capture just added) stays; add after it.
    chain.focus().insertContentAt(selection.to, content);
  } else if (!editor.isFocused && selection.from <= 1) {
    chain.focus("end").insertContent(content);
  } else {
    chain.focus().insertContent(content);
  }
  // Inserting a block (a capture) leaves it selected, and typing would
  // replace it: put the caret in the paragraph after it instead.
  return chain.command(caretAfterSelectedBlock).run();
}

function caretAfterSelectedBlock({
  tr,
  dispatch,
}: {
  tr: Transaction;
  dispatch?: (tr: Transaction) => void;
}) {
  if (!(tr.selection instanceof NodeSelection && tr.selection.node.isBlock)) {
    return true;
  }
  const after = tr.selection.to;
  const next = tr.doc.nodeAt(after);
  if (dispatch) {
    if (next?.isTextblock) {
      tr.setSelection(TextSelection.create(tr.doc, after + 1));
    } else {
      const paragraph = tr.doc.type.schema.nodes.paragraph?.create();
      if (paragraph) {
        tr.insert(after, paragraph);
        tr.setSelection(TextSelection.create(tr.doc, after + 1));
      }
    }
  }
  return true;
}

/** Inserts a chip for `seconds` into the video that's playing. */
export function insertTimestamp(editor: Editor, seconds: number) {
  const player = activePlayer();
  if (!player) {
    return false;
  }
  return insertIntoNote(editor, [
    {
      type: "timestamp",
      attrs: { videoId: player.videoId, seconds: Math.floor(seconds) },
    },
    { type: "text", text: " " },
  ]);
}

/**
 * A point in the note's video. Click to play from there; Alt+T inserts one at
 * the current time. Saved as a normal Markdown link to the video at that second.
 */
export const Timestamp = Node.create({
  name: "timestamp",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return { videoId: { default: "" }, seconds: { default: 0 } };
  },

  parseHTML() {
    return [
      {
        tag: "span[data-timestamp]",
        getAttrs: (el) => ({
          videoId: el.getAttribute("data-video") ?? "",
          seconds: Number(el.getAttribute("data-seconds") ?? 0),
        }),
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    const attrs = node.attrs as TimestampAttrs;
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        "data-timestamp": "",
        "data-video": attrs.videoId,
        "data-seconds": String(attrs.seconds),
      }),
      formatTime(attrs.seconds),
    ];
  },

  renderText({ node }) {
    return formatTime((node.attrs as TimestampAttrs).seconds);
  },

  addNodeView() {
    return ReactNodeViewRenderer(TimestampView, { as: "span" });
  },

  addKeyboardShortcuts() {
    return {
      "Alt-t": ({ editor }) =>
        insertTimestamp(editor, activePlayer()?.currentTime() ?? 0),
    };
  },

  markdownTokenizer: {
    name: "timestamp",
    level: "inline",
    start: (src: string) => src.search(TIMESTAMP_START),
    tokenize: (src: string) => {
      const match = TIMESTAMP_LINK.exec(src);
      const href = match?.groups?.href ?? "";
      const id = videoId(href);
      const seconds = timeParam(href) ?? parseTime(match?.groups?.text ?? "");
      if (!(match && id) || seconds === null) {
        return;
      }
      return { type: "timestamp", raw: match[0], videoId: id, seconds };
    },
  },

  parseMarkdown: (token, helpers) =>
    helpers.createNode("timestamp", {
      videoId: token.videoId,
      seconds: token.seconds,
    }),

  renderMarkdown: (node) => {
    const { videoId: id, seconds } = node.attrs as TimestampAttrs;
    return `[${formatTime(seconds)}](${timestampHref(id, seconds)})`;
  },
});
