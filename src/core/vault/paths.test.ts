import { describe, expect, it } from "vitest";
import { boardOfPicture, resolveNoteRelative, srcFromNote } from "./paths";

describe("resolveNoteRelative", () => {
  it("resolves against the note's folder and decodes", () => {
    expect(
      resolveNoteRelative(
        "System Design/Chat.md",
        "../_attachments/Chat/Chat%2012-34.png"
      )
    ).toBe("_attachments/Chat/Chat 12-34.png");
    expect(resolveNoteRelative("Top.md", "img/a.png")).toBe("img/a.png");
    expect(resolveNoteRelative("A/B/n.md", "./c.png")).toBe("A/B/c.png");
  });
  it("refuses web URLs and paths leaving the vault", () => {
    expect(resolveNoteRelative("n.md", "https://example.com/a.png")).toBeNull();
    expect(resolveNoteRelative("n.md", "data:image/png;base64,xx")).toBeNull();
    expect(resolveNoteRelative("n.md", "../../etc/passwd")).toBeNull();
    expect(resolveNoteRelative("n.md", "%E0%A4%A")).toBeNull();
  });
});

describe("srcFromNote", () => {
  it("links from the note's folder, encoded, and round-trips", () => {
    const src = srcFromNote(
      "System Design/Chat app.md",
      "Boards/Message flow.excalidraw.svg"
    );
    expect(src).toBe("../Boards/Message%20flow.excalidraw.svg");
    expect(resolveNoteRelative("System Design/Chat app.md", src)).toBe(
      "Boards/Message flow.excalidraw.svg"
    );
    expect(srcFromNote("Top.md", "a b.svg")).toBe("a%20b.svg");
  });
});

describe("boardOfPicture", () => {
  it("finds the board behind its picture", () => {
    expect(boardOfPicture("x/Flow.excalidraw.svg")).toBe("x/Flow.excalidraw");
    expect(boardOfPicture("x/photo.svg")).toBeNull();
  });
});
