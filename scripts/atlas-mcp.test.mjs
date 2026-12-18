import { describe, expect, it } from "vitest";
import {
  handle,
  pickProject,
  selectTasks,
  sessionFile,
  tools,
} from "./atlas-mcp.mjs";

const TWO_NAMES = /Atlas, Other/u;
const AMBIGUOUS = /more than one/u;
const WINDOWS_PATH = /dev\.pranto\.atlas.session$/u;

const task = (over) => ({
  index: 0,
  title: "T",
  done: false,
  due: null,
  priority: null,
  tags: [],
  ...over,
});
const projects = [
  {
    path: "Projects/Atlas.md",
    title: "Atlas",
    tasks: [
      task({
        title: "Ship",
        due: "2026-01-01",
        priority: "high",
        tags: ["dev"],
      }),
      task({ index: 1, title: "Docs", tags: ["Docs"] }),
      task({ index: 2, title: "Done one", done: true, due: "2026-01-01" }),
    ],
  },
  { path: "Projects/Other.md", title: "Other", tasks: [] },
];

describe("pickProject", () => {
  it("matches by title or path, ignoring case", () => {
    expect(pickProject(projects, "atlas").path).toBe("Projects/Atlas.md");
    expect(pickProject(projects, "projects/other").title).toBe("Other");
  });

  it("names the projects when nothing matches", () => {
    expect(() => pickProject(projects, "nope")).toThrow(TWO_NAMES);
  });

  it("refuses an ambiguous title", () => {
    const twins = [
      { path: "Projects/A.md", title: "Same", tasks: [] },
      { path: "Projects/B.md", title: "Same", tasks: [] },
    ];
    expect(() => pickProject(twins, "same")).toThrow(AMBIGUOUS);
  });
});

describe("selectTasks", () => {
  it("lists open tasks by default, and can ask for done or all", () => {
    expect(selectTasks(projects).map((t) => t.title)).toEqual(["Ship", "Docs"]);
    expect(selectTasks(projects, { status: "done" })).toHaveLength(1);
    expect(selectTasks(projects, { status: "all" })).toHaveLength(3);
  });

  it("filters by priority, tag and due date", () => {
    expect(selectTasks(projects, { priority: "high" })).toHaveLength(1);
    expect(selectTasks(projects, { tag: "#docs" }).map((t) => t.title)).toEqual(
      ["Docs"]
    );
    expect(selectTasks(projects, { due_before: "2026-01-01" })).toHaveLength(1);
  });

  it("finds overdue open tasks only", () => {
    const list = selectTasks(projects, { overdue: true, today: "2026-06-01" });
    expect(list.map((t) => t.title)).toEqual(["Ship"]);
  });
});

describe("the server", () => {
  it("lists tools and never offers a delete", async () => {
    const out = await handle({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const names = out.result.tools.map((t) => t.name);
    expect(names).toEqual(tools.map((t) => t.name));
    expect(
      names.some((n) => n.includes("delete") || n.includes("remove"))
    ).toBe(false);
    expect(out.result.tools.every((t) => t.run === undefined)).toBe(true);
  });

  it("stays silent for notifications and errors for unknown methods", async () => {
    expect(
      await handle({ jsonrpc: "2.0", method: "notifications/initialized" })
    ).toBeUndefined();
    const out = await handle({ jsonrpc: "2.0", id: 2, method: "nope" });
    expect(out.error.code).toBe(-32_601);
  });

  it("finds the session file per platform", () => {
    expect(sessionFile({ ATLAS_SESSION_FILE: "/x" }, "linux")).toBe("/x");
    expect(sessionFile({ XDG_DATA_HOME: "/d" }, "linux")).toBe(
      "/d/dev.pranto.atlas/session"
    );
    expect(sessionFile({ APPDATA: "/a" }, "win32")).toMatch(WINDOWS_PATH);
  });
});
