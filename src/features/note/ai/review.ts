/**
 * Reviewing an AI proposal inside the note (design A): the note shows what
 * would change, struck-out red for what goes and underlined green for what
 * comes, and nothing changes until a change is kept.
 *
 * A proposal is a list of new blocks for a run of the note's top-level blocks
 * (the whole note, a selection, or an empty spot for a summary or diagram).
 * It is diffed block by block into changes; a paragraph that became one
 * paragraph is diffed word by word. Changes are drawn with decorations, so the
 * document itself is untouched while reviewing; keeping one replaces its
 * blocks in a single undoable step. The editor is read-only meanwhile, and an
 * outside change to the note ends the review.
 */
import type { Editor, JSONContent } from "@tiptap/core";
import { Extension } from "@tiptap/core";
import type { Node as PMNode, Schema } from "@tiptap/pm/model";
import { DOMSerializer, Fragment } from "@tiptap/pm/model";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { NoteAction } from "@/core/platform/types";
import type { WordOp } from "./diff";
import { diffBlocks, diffWords } from "./diff";

export interface Change {
  /** The old blocks' range in the current document (from === to: an insertion). */
  from: number;
  id: number;
  /** What kind of change, for the controls: "spelling", "wording", … */
  label: string;
  /** The blocks to put in [from, to). */
  nodes: PMNode[];
  to: number;
  /** Word changes when one paragraph became one paragraph, else null. */
  words: WordOp[] | null;
}

export interface Review {
  action: NoteAction;
  changes: Change[];
  /** Index into `changes` of the one in focus. */
  current: number;
}

type Meta =
  | { type: "start"; review: Review }
  | { type: "focus"; index: number }
  | { type: "resolve"; ids: number[] }
  | { type: "end" };

const reviewKey = new PluginKey<Review | null>("aiReview");

/** The review in progress, if any. */
export const reviewOf = (state: EditorState) =>
  reviewKey.getState(state) ?? null;

// ------------------------------------------------------------------ planning

/** Top-level block indices [start, end) a proposal replaces. */
export interface BlockRange {
  end: number;
  start: number;
}

/** Where top-level child `index` starts. */
function positionOf(doc: PMNode, index: number) {
  let pos = 0;
  for (let i = 0; i < index; i += 1) {
    pos += doc.child(i).nodeSize;
  }
  return pos;
}

/** True when a block holds only plain text, so a word diff can show it. */
function plainText(node: PMNode) {
  if (!node.isTextblock) {
    return false;
  }
  return node.content.content.every(
    (child) => child.isText && child.marks.length === 0
  );
}

const SPACES = /\s+/u;

function labelFor(oldCount: number, newCount: number, words: WordOp[] | null) {
  if (oldCount === 0) {
    return "added";
  }
  if (newCount === 0) {
    return "removed";
  }
  if (words) {
    const edits = words.filter((w) => w.kind !== "same");
    const small = edits.every((w) => w.text.trim().split(SPACES).length <= 2);
    return small ? "spelling" : "wording";
  }
  return "rewritten";
}

/** Word changes when `before` became `after` and they are alike enough to read as an edit. */
function editOf(before: PMNode, after: PMNode): WordOp[] | null {
  if (!(before.sameMarkup(after) && plainText(before) && plainText(after))) {
    return null;
  }
  const words = diffWords(before.textContent, after.textContent);
  const kept = words
    .filter((w) => w.kind === "same")
    .reduce((sum, w) => sum + w.text.length, 0);
  const longest = Math.max(before.textContent.length, after.textContent.length);
  return longest === 0 || kept / longest >= 0.5 ? words : null;
}

interface Piece {
  newNodes: PMNode[];
  oldNodes: PMNode[];
  words: WordOp[] | null;
}

/**
 * Splits a run of changed blocks so that a paragraph edited in place (at the
 * start or end of the run) is its own word-level change, and the rest stays
 * one block change.
 */
function piecesOf(oldNodes: PMNode[], newNodes: PMNode[]): Piece[] {
  const head: Piece[] = [];
  const tail: Piece[] = [];
  let first = 0;
  let oldLast = oldNodes.length;
  let newLast = newNodes.length;
  while (first < oldLast && first < newLast) {
    const words = editOf(oldNodes[first] as PMNode, newNodes[first] as PMNode);
    if (!words) {
      break;
    }
    head.push({
      oldNodes: [oldNodes[first] as PMNode],
      newNodes: [newNodes[first] as PMNode],
      words,
    });
    first += 1;
  }
  while (oldLast > first && newLast > first) {
    const words = editOf(
      oldNodes[oldLast - 1] as PMNode,
      newNodes[newLast - 1] as PMNode
    );
    if (!words) {
      break;
    }
    tail.unshift({
      oldNodes: [oldNodes[oldLast - 1] as PMNode],
      newNodes: [newNodes[newLast - 1] as PMNode],
      words,
    });
    oldLast -= 1;
    newLast -= 1;
  }
  const middle =
    first < oldLast || first < newLast
      ? [
          {
            oldNodes: oldNodes.slice(first, oldLast),
            newNodes: newNodes.slice(first, newLast),
            words: null,
          },
        ]
      : [];
  return [...head, ...middle, ...tail];
}

/** The changes that turn blocks `range` of `doc` into `blocks`. */
export function planChanges(
  doc: PMNode,
  range: BlockRange,
  blocks: PMNode[]
): Change[] {
  const old: PMNode[] = [];
  for (let i = range.start; i < range.end; i += 1) {
    old.push(doc.child(i));
  }
  const changes: Change[] = [];
  for (const hunk of diffBlocks(old, blocks, (a, b) => a.eq(b))) {
    let from = positionOf(doc, range.start + hunk.oldStart);
    const pieces = piecesOf(
      old.slice(hunk.oldStart, hunk.oldEnd),
      blocks.slice(hunk.newStart, hunk.newEnd)
    );
    for (const piece of pieces) {
      const to =
        from + piece.oldNodes.reduce((size, n) => size + n.nodeSize, 0);
      changes.push({
        id: changes.length,
        label: labelFor(
          piece.oldNodes.length,
          piece.newNodes.length,
          piece.words
        ),
        nodes: piece.newNodes,
        from,
        to,
        words: piece.words,
      });
      from = to;
    }
  }
  return changes;
}

/** Turns Markdown into top-level blocks with the editor's own parser. */
export function blocksFromMarkdown(editor: Editor, markdown: string): PMNode[] {
  const json = editor.markdown?.parse(markdown);
  if (!json) {
    return [];
  }
  const doc = editor.schema.nodeFromJSON(json as JSONContent);
  return [...doc.content.content];
}

/** Markdown for top-level blocks [start, end) of the document. */
export function markdownOfBlocks(editor: Editor, range: BlockRange): string {
  const content: JSONContent[] = [];
  for (let i = range.start; i < range.end; i += 1) {
    content.push(editor.state.doc.child(i).toJSON() as JSONContent);
  }
  return editor.markdown?.serialize({ type: "doc", content }) ?? "";
}

/** The top-level blocks the selection touches, or the whole note. */
export function scopeOf(editor: Editor): {
  range: BlockRange;
  selected: boolean;
} {
  const { doc, selection } = editor.state;
  if (selection.empty) {
    // Empty paragraphs at either end are just room to type, not content.
    const blank = (i: number) => {
      const block = doc.child(i);
      return block.type.name === "paragraph" && block.content.size === 0;
    };
    let start = 0;
    let end = doc.childCount;
    while (end > start && blank(end - 1)) {
      end -= 1;
    }
    while (start < end && blank(start)) {
      start += 1;
    }
    return { range: { start, end }, selected: false };
  }
  return {
    range: {
      start: selection.$from.index(0),
      end: Math.min(selection.$to.index(0) + 1, doc.childCount),
    },
    selected: true,
  };
}

// ------------------------------------------------------------------ commands

export function startReview(
  editor: Editor,
  action: NoteAction,
  changes: Change[]
) {
  editor.view.dispatch(
    editor.state.tr.setMeta(reviewKey, {
      type: "start",
      review: { action, changes, current: 0 },
    } satisfies Meta)
  );
}

export function focusChange(editor: Editor, index: number) {
  editor.view.dispatch(
    editor.state.tr.setMeta(reviewKey, { type: "focus", index } satisfies Meta)
  );
}

/** Applies the given changes to the note (one undo step) and drops them from the review. */
export function keepChanges(editor: Editor, ids: number[]) {
  const review = reviewOf(editor.state);
  if (!review) {
    return;
  }
  const { tr } = editor.state;
  // From the end backwards, so earlier positions stay valid.
  const chosen = review.changes
    .filter((c) => ids.includes(c.id))
    .sort((a, b) => b.from - a.from);
  for (const change of chosen) {
    tr.replaceWith(change.from, change.to, Fragment.fromArray(change.nodes));
  }
  editor.view.dispatch(
    tr.setMeta(reviewKey, { type: "resolve", ids } satisfies Meta)
  );
}

/** Drops changes without touching the note. */
export function discardChanges(editor: Editor, ids: number[]) {
  editor.view.dispatch(
    editor.state.tr.setMeta(reviewKey, { type: "resolve", ids } satisfies Meta)
  );
}

export function endReview(editor: Editor) {
  editor.view.dispatch(
    editor.state.tr.setMeta(reviewKey, { type: "end" } satisfies Meta)
  );
}

// -------------------------------------------------------------------- plugin

function nextReview(review: Review | null, tr: Transaction): Review | null {
  const meta = tr.getMeta(reviewKey) as Meta | undefined;
  if (meta?.type === "start") {
    return meta.review.changes.length > 0 ? meta.review : null;
  }
  if (!review || meta?.type === "end") {
    return null;
  }
  if (tr.docChanged && meta?.type !== "resolve") {
    // Plugins tidying up after a kept change (the trailing paragraph) only
    // move things; any other edit (the note changed on disk) ends the review.
    if (!tr.getMeta("appendedTransaction")) {
      return null;
    }
    return {
      ...review,
      changes: review.changes.map((c) => ({
        ...c,
        from: tr.mapping.map(c.from, -1),
        to: tr.mapping.map(c.to, 1),
      })),
    };
  }
  if (meta?.type === "focus") {
    const index = Math.max(0, Math.min(meta.index, review.changes.length - 1));
    return { ...review, current: index };
  }
  if (meta?.type === "resolve") {
    const focusedId = review.changes[review.current]?.id;
    const changes = review.changes
      .filter((c) => !meta.ids.includes(c.id))
      .map((c) => ({
        ...c,
        from: tr.mapping.map(c.from, -1),
        to: tr.mapping.map(c.to, 1),
      }));
    if (changes.length === 0) {
      return null;
    }
    // Stay near the change that was just handled.
    const after = review.changes.findIndex((c) => c.id === focusedId);
    const current = Math.min(Math.max(after, 0), changes.length - 1);
    return { ...review, changes, current };
  }
  return review;
}

function wordDecorations(change: Change, current: boolean): Decoration[] {
  const decorations: Decoration[] = [];
  let pos = change.from + 1;
  for (const [index, op] of (change.words ?? []).entries()) {
    if (op.kind === "same") {
      pos += op.text.length;
    } else if (op.kind === "removed") {
      decorations.push(
        Decoration.inline(pos, pos + op.text.length, { class: "ai-del" })
      );
      pos += op.text.length;
    } else {
      const { text } = op;
      decorations.push(
        Decoration.widget(
          pos,
          () => {
            const span = document.createElement("span");
            span.className = "ai-ins";
            span.textContent = text;
            return span;
          },
          { key: `ins-${change.id}-${index}-${text}`, side: 1, marks: [] }
        )
      );
    }
  }
  decorations.push(
    Decoration.node(change.from, change.to, {
      class: current ? "ai-change ai-current" : "ai-change",
      "data-ai-change": String(change.id),
    })
  );
  return decorations;
}

function blockDecorations(
  change: Change,
  current: boolean,
  doc: PMNode,
  schema: Schema
): Decoration[] {
  const decorations: Decoration[] = [];
  const attrs = {
    class: current ? "ai-del-block ai-current" : "ai-del-block",
    "data-ai-change": String(change.id),
  };
  let pos = change.from;
  while (pos < change.to) {
    const size = doc.nodeAt(pos)?.nodeSize ?? change.to - pos;
    decorations.push(Decoration.node(pos, pos + size, attrs));
    pos += size;
  }
  if (change.nodes.length > 0) {
    const { nodes } = change;
    decorations.push(
      Decoration.widget(
        change.to,
        () => {
          const box = document.createElement("div");
          box.className = current ? "ai-ins-block ai-current" : "ai-ins-block";
          box.dataset.aiChange = String(change.id);
          box.contentEditable = "false";
          box.append(
            DOMSerializer.fromSchema(schema).serializeFragment(
              Fragment.fromArray(nodes)
            )
          );
          return box;
        },
        { key: `blocks-${change.id}-${current}`, side: -1 }
      )
    );
  }
  return decorations;
}

function decorationsFor(state: EditorState): DecorationSet {
  const review = reviewOf(state);
  if (!review) {
    return DecorationSet.empty;
  }
  const { doc, schema } = state;
  const decorations = review.changes.flatMap((change, index) => {
    const current = index === review.current;
    return change.words
      ? wordDecorations(change, current)
      : blockDecorations(change, current, doc, schema);
  });
  return DecorationSet.create(doc, decorations);
}

/** The review plugin; part of the editor's extensions. */
export const AiReview = Extension.create({
  name: "aiReview",
  addProseMirrorPlugins() {
    return [
      new Plugin<Review | null>({
        key: reviewKey,
        state: {
          init: () => null,
          apply: (tr, review) => nextReview(review, tr),
        },
        props: {
          decorations: decorationsFor,
        },
      }),
    ];
  },
});
