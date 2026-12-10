import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { editorExtensions } from "../editor/extensions";
import {
  blocksFromMarkdown,
  discardChanges,
  endReview,
  keepChanges,
  markdownOfBlocks,
  planChanges,
  reviewOf,
  scopeOf,
  startReview,
} from "./review";

const NOTE = [
  "Each phone keeps one websocket conection to the gateway.",
  "Workers fan out to every member.",
  "Offline ones recieve them later.",
  "tradeoffs: sockets cost memory",
].join("\n\n");

const CLEANED = [
  "Each phone keeps one WebSocket connection to the gateway.",
  "Workers fan out to every member.",
  "Offline ones receive them later.",
  "## Trade-offs",
  "- Sockets cost memory.",
].join("\n\n");

let editor: Editor | null = null;

function open(markdown: string) {
  editor = new Editor({
    extensions: editorExtensions(),
    content: markdown,
    contentType: "markdown",
  });
  return editor;
}

afterEach(() => {
  editor?.destroy();
  editor = null;
});

function plan(current: Editor, proposal: string) {
  const { doc } = current.state;
  return planChanges(
    doc,
    { start: 0, end: doc.childCount },
    blocksFromMarkdown(current, proposal)
  );
}

describe("AI review", () => {
  it("finds word edits in paragraphs and block edits elsewhere", () => {
    const note = open(NOTE);
    const changes = plan(note, CLEANED);
    expect(changes.map((c) => c.label)).toEqual([
      "spelling",
      "spelling",
      "rewritten",
    ]);
    expect(changes[0]?.words).toContainEqual({
      kind: "added",
      text: "WebSocket connection",
    });
    expect(changes[2]?.words).toBeNull();
  });

  it("changes nothing until a change is kept, then only that one", () => {
    const note = open(NOTE);
    const changes = plan(note, CLEANED);
    startReview(note, "cleanUp", changes);
    expect(note.getMarkdown()).toBe(NOTE);

    const [first, second, third] = changes;
    keepChanges(note, [third?.id ?? -1]);
    discardChanges(note, [second?.id ?? -1]);
    expect(reviewOf(note.state)?.changes.map((c) => c.id)).toEqual([first?.id]);
    keepChanges(note, [first?.id ?? -1]);

    expect(reviewOf(note.state)).toBeNull();
    // A list at the end gets the editor's usual empty paragraph after it.
    expect(note.getMarkdown().trimEnd()).toBe(
      [
        "Each phone keeps one WebSocket connection to the gateway.",
        "Workers fan out to every member.",
        "Offline ones recieve them later.",
        "## Trade-offs",
        "- Sockets cost memory.",
      ].join("\n\n")
    );
  });

  it("keeps everything at once, or ends with the note untouched", () => {
    const note = open(NOTE);
    startReview(note, "cleanUp", plan(note, CLEANED));
    keepChanges(
      note,
      (reviewOf(note.state)?.changes ?? []).map((c) => c.id)
    );
    expect(note.getMarkdown().trimEnd()).toBe(CLEANED);

    const other = open(NOTE);
    startReview(other, "cleanUp", plan(other, CLEANED));
    endReview(other);
    expect(reviewOf(other.state)).toBeNull();
    expect(other.getMarkdown()).toBe(NOTE);
    other.destroy();
  });

  it("inserts a summary or a diagram as one added block", () => {
    const note = open(NOTE);
    const { doc } = note.state;
    const summary = planChanges(
      doc,
      { start: 0, end: 0 },
      blocksFromMarkdown(note, "> **Summary:** Phones keep a socket.")
    );
    expect(summary.map((c) => [c.label, c.from, c.to])).toEqual([
      ["added", 0, 0],
    ]);
    startReview(note, "summarize", summary);
    keepChanges(note, [summary[0]?.id ?? -1]);
    expect(
      note.getMarkdown().startsWith("> **Summary:** Phones keep a socket.\n\n")
    ).toBe(true);
    expect(markdownOfBlocks(note, { start: 1, end: 2 })).toBe(
      "Each phone keeps one websocket conection to the gateway."
    );
  });

  it("leaves empty lines at the ends out of a whole-note action", () => {
    const note = open("\n\nOne\n\nTwo\n\n");
    note.commands.setContent(
      {
        type: "doc",
        content: [
          { type: "paragraph" },
          { type: "paragraph", content: [{ type: "text", text: "One" }] },
          { type: "paragraph", content: [{ type: "text", text: "Two" }] },
          { type: "paragraph" },
        ],
      },
      { emitUpdate: false }
    );
    note.commands.setTextSelection(0);
    expect(scopeOf(note)).toEqual({
      range: { start: 1, end: 3 },
      selected: false,
    });
  });

  it("ends the review when the note changes some other way", () => {
    const note = open(NOTE);
    startReview(note, "cleanUp", plan(note, CLEANED));
    note.commands.setContent("Something else", { contentType: "markdown" });
    expect(reviewOf(note.state)).toBeNull();
  });
});
