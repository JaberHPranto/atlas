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
