import { describe, expect, it } from "vitest";
import { createMockVault } from "./mocks";

describe("mock vault", () => {
  it("creates unique notes and finds them", async () => {
    const vault = createMockVault();
    const a = await vault.create("Concepts", "CAP theorem", "concept");
    const b = await vault.create("Concepts", "CAP theorem", "concept");
    expect(a.path).toBe("Concepts/CAP theorem.md");
    expect(b.path).toBe("Concepts/CAP theorem 2.md");
    await vault.save(a.path, "Pick two of three.");
    const hits = await vault.search("pick two", 10);
    expect(hits.map((h) => h.note.path)).toEqual([a.path]);
  });

  it("rejects unknown notes like the real vault", async () => {
    const vault = createMockVault();
    await expect(vault.read("missing.md")).rejects.toMatchObject({
      kind: "notFound",
    });
  });
});

describe("mock vault file operations", () => {
  it("renames notes and folders, carrying children along", async () => {
    const vault = createMockVault();
    const note = await vault.rename(
      "Concepts/Consistent hashing.md",
      "Hash rings"
    );
    expect(note).toBe("Concepts/Hash rings.md");
    expect((await vault.read(note)).front.title).toBe("Hash rings");
    const folder = await vault.rename("Concepts", "Ideas");
    expect(folder).toBe("Ideas");
    await expect(vault.read("Ideas/Hash rings.md")).resolves.toBeTruthy();
    await expect(vault.rename(folder, "AI Design")).rejects.toMatchObject({
      kind: "alreadyExists",
    });
  });

  it("moves into folders but never into itself", async () => {
    const vault = createMockVault();
    await vault.createFolder("Concepts", "Inner");
    await expect(
      vault.move("Concepts", "Concepts/Inner")
    ).rejects.toMatchObject({
      kind: "invalidPath",
    });
    const moved = await vault.move(
      "AI Design/Eval harness.md",
      "Concepts/Inner"
    );
    expect(moved).toBe("Concepts/Inner/Eval harness.md");
    const tree = await vault.tree();
    const concepts = tree.find((n) => n.path === "Concepts");
    expect(concepts?.type === "folder" && concepts.children[0]?.path).toBe(
      "Concepts/Inner"
    );
  });

  it("trashes a folder and everything in it", async () => {
    const vault = createMockVault();
    await vault.trash("System Design");
    const recent = await vault.recent(20);
    expect(recent.some((n) => n.path.startsWith("System Design/"))).toBe(false);
  });
});

describe("mock links", () => {
  it("finds backlinks and rewrites links on rename", async () => {
    const vault = createMockVault();
    const back = await vault.backlinks("System Design/Rate limiter.md");
    expect(back.map((b) => b.note.title)).toEqual(["URL shortener"]);
    expect((await vault.resolveLink("rate LIMITER"))?.path).toBe(
      "System Design/Rate limiter.md"
    );
    await vault.rename("System Design/Rate limiter.md", "Token bucket");
    const shortener = await vault.read("System Design/URL shortener.md");
    expect(shortener.body).toContain("[[Token bucket]]");
  });
});
