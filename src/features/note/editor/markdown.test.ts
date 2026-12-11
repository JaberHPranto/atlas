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

  it("keeps timestamp links as chips", () => {
    const md =
      "At [12:34](https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=754s) the cache appears.";
    expect(roundTrip(md)).toBe(md);
    const short = roundTrip("[1:02:03](https://youtu.be/dQw4w9WgXcQ?t=3723)");
    expect(short).toBe(
      "[1:02:03](https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3723s)"
    );
    const plain = "[12:34](https://example.com/page)";
    expect(roundTrip(plain)).toBe(plain);
  });

  it("keeps images with encoded relative paths", () => {
    const md = "![12:34](../_attachments/Chat/Chat%2012-34.png)";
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

  it("keeps highlight colours, and plain ones stay plain", () => {
    const md = "==plain== and ==cool=={aqua} and ==warm=={coral}";
    const out = roundTrip(md);
    expect(out).toBe(md);
    expect(roundTrip("==a=={butter}")).toBe("==a=={butter}");
  });

  it("keeps a note on a highlight, with or without a colour", () => {
    const md =
      "==plain=={butter: ask about retries} and ==cool=={aqua: see the **docs**} and ==warm=={coral}";
    const out = roundTrip(md);
    expect(out).toBe(md);
    expect(roundTrip(out)).toBe(out);
  });

  it("leaves braces that are not a note as text", () => {
    expect(roundTrip("==a=={butter} and ==b=={nope: x}")).toBe(
      "==a=={butter} and ==b=={nope: x}"
    );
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
