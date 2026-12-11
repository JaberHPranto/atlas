import { describe, expect, it } from "vitest";
import {
  addTask,
  editTask,
  parseTags,
  removeTask,
  tasksOf,
  taskText,
  toggleTask,
} from "./markdown";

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
      {
        index: 0,
        title: "Write intro",
        done: false,
        due: "2026-12-18",
        priority: null,
        tags: [],
      },
      {
        index: 1,
        title: "Pick a name",
        done: true,
        due: null,
        priority: null,
        tags: [],
      },
      {
        index: 2,
        title: "Ship it",
        done: false,
        due: null,
        priority: null,
        tags: [],
      },
    ]);
  });

  it("reads tags, a priority and a date in any order", () => {
    const [task] = tasksOf("- [ ] Ship it #work !High @2026-12-18 #ui\n");
    expect(task).toMatchObject({
      title: "Ship it",
      tags: ["work", "ui"],
      priority: "high",
      due: "2026-12-18",
    });
  });

  it("leaves words that only look like metadata in the title", () => {
    const title = (line: string) => tasksOf(line)[0]?.title;
    expect(title("- [ ] Fix bug #12\n")).toBe("Fix bug #12");
    expect(title("- [ ] Fix #work thing\n")).toBe("Fix #work thing");
    expect(title("- [ ] #work\n")).toBe("#work");
    expect(title("- [ ] Ship !urgent\n")).toBe("Ship !urgent");
    const [two] = tasksOf("- [ ] A !low B !high\n");
    expect(two).toMatchObject({ title: "A !low B", priority: "high" });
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

describe("taskText and parseTags", () => {
  it("writes the line the way it is read", () => {
    const [task] = tasksOf("- [ ] Ship it !high @2026-12-18 #ui #work\n");
    expect(task && taskText(task)).toBe("Ship it #ui #work !high @2026-12-18");
    expect(
      taskText({ title: "Plain", tags: [], priority: null, due: null })
    ).toBe("Plain");
  });

  it("takes tags from a field", () => {
    expect(parseTags("work, #ui  docs work 12 -x")).toEqual([
      "work",
      "ui",
      "docs",
    ]);
    expect(parseTags("")).toEqual([]);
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
