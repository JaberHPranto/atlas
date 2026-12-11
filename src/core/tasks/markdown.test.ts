import { describe, expect, it } from "vitest";
import { addTask, editTask, removeTask, tasksOf, toggleTask } from "./markdown";

const NOTE =
  "Intro text\n\n- [ ] Write intro @2026-12-18\n- [x] Pick a name\n- [ ] Ship it\n\nMore text\n";
const at = (index: number) => {
  const task = tasksOf(NOTE)[index];
  if (!task) {
    throw new Error("no such task");
  }
  return task;
};

describe("tasksOf", () => {
  it("reads checkbox lines and due dates", () => {
    expect(tasksOf(NOTE)).toEqual([
      { index: 0, title: "Write intro", done: false, due: "2026-12-18" },
      { index: 1, title: "Pick a name", done: true, due: null },
      { index: 2, title: "Ship it", done: false, due: null },
    ]);
  });

  it("skips code, sub-lists, empty boxes and impossible dates", () => {
    const body =
      "```\n- [ ] in code\n```\n  - [ ] nested\n- [ ] \n- [y] odd\n- [ ] Real @2026-13-40\n- [ ] @2026-12-18\n";
    expect(tasksOf(body).map((t) => [t.title, t.due])).toEqual([
      ["Real @2026-13-40", null],
      ["@2026-12-18", null],
    ]);
  });
});

describe("addTask", () => {
  it("goes after the last task", () => {
    expect(addTask(NOTE, "  Test it @2026-12-20 ")).toBe(
      "Intro text\n\n- [ ] Write intro @2026-12-18\n- [x] Pick a name\n- [ ] Ship it\n- [ ] Test it @2026-12-20\n\nMore text\n"
    );
  });

  it("starts a list in a note without tasks", () => {
    expect(addTask("", "First")).toBe("- [ ] First\n");
    expect(addTask("Notes", "First")).toBe("Notes\n\n- [ ] First\n");
    expect(addTask("Notes\n\n", "First")).toBe("Notes\n\n- [ ] First\n");
    expect(addTask("- [ ] One", "Two")).toBe("- [ ] One\n- [ ] Two\n");
  });

  it("refuses empty, multi-line and huge text", () => {
    expect(() => addTask("", "  ")).toThrow();
    expect(() => addTask("", "a\nb")).toThrow();
    expect(() => addTask("", "x".repeat(301))).toThrow();
  });
});

describe("changing a task", () => {
  it("toggles one checkbox and nothing else", () => {
    expect(toggleTask(NOTE, at(0))).toBe(
      NOTE.replace("- [ ] Write intro", "- [x] Write intro")
    );
    expect(toggleTask(NOTE, at(1))).toContain("- [ ] Pick a name\n");
  });

  it("refuses a task whose title no longer matches", () => {
    expect(() => toggleTask(NOTE, { ...at(1), title: "Ship it" })).toThrow();
    expect(() => removeTask(NOTE, { ...at(0), index: 9 })).toThrow();
  });

  it("edits text and keeps the checkbox", () => {
    expect(editTask(NOTE, at(1), "Pick a better name")).toContain(
      "- [x] Pick a better name\n"
    );
    expect(() => editTask(NOTE, at(0), "")).toThrow();
  });

  it("removes only that line", () => {
    expect(removeTask(NOTE, at(1))).toBe(
      "Intro text\n\n- [ ] Write intro @2026-12-18\n- [ ] Ship it\n\nMore text\n"
    );
  });

  it("keeps Windows line endings", () => {
    const body = "- [ ] One\r\n- [ ] Two\r\n";
    const [, two] = tasksOf(body);
    if (!two) {
      throw new Error("no second task");
    }
    expect(toggleTask(body, two)).toBe("- [ ] One\r\n- [x] Two\r\n");
  });
});
