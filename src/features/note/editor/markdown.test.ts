import { Editor } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import { editorExtensions } from "./extensions";

/** Markdown in, Markdown out, through the real editor setup. */
function roundTrip(markdown: string) {
  const editor = new Editor({
    extensions: editorExtensions(),
    content: markdown,
    contentType: "markdown",
  });
  const out = editor.getMarkdown();
  editor.destroy();
  return out;
}

describe("note Markdown round-trip", () => {
  it("keeps wiki links with headings and labels", () => {
    const md =
      "See [[Rate limiter]], [[Cache#TTL]] and [[System Design/Queues|queues]].";
    expect(roundTrip(md)).toBe(md);
  });

  it("keeps tables", () => {
    const md =
      "| Approach | Cost |\n| --- | --- |\n| Token bucket | Low |\n| Sliding window | Medium |";
    const out = roundTrip(md);
    expect(out).toContain("| Approach");
    expect(out).toContain("Sliding window");
    expect(roundTrip(out)).toBe(out);
  });

  it("keeps highlights, to-dos and code", () => {
    const md =
      "==remember this==\n\n- [x] done\n- [ ] todo\n\n```ts\nconst a = 1;\n```";
    const out = roundTrip(md);
    expect(out).toContain("==remember this==");
    expect(out).toContain("- [x] done");
    expect(out).toContain("```ts");
    expect(roundTrip(out)).toBe(out);
  });
});
