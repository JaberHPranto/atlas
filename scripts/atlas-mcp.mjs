#!/usr/bin/env node
// Atlas as an MCP server (stdio), so Claude Code can manage project tasks.
//
//   claude mcp add atlas -- node /path/to/atlas/scripts/atlas-mcp.mjs
//
// It is only a client of the running Atlas app: it reads the session token
// from the private file Atlas writes at start-up, logs in like the window does
// and calls `POST /api/<command>`. Rust still owns the vault, and every path
// is checked there. Open Atlas first; if it isn't running the tools say so.
//
// Writes are limited to project tasks. Notes can be searched and read, never
// changed, and tasks can be added, edited and ticked but not deleted.
//
// No dependencies: MCP over stdio is newline-delimited JSON-RPC.

import { readFileSync } from "node:fs";
import { request } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const APP_ID = "dev.pranto.atlas";
const HOST = "127.0.0.1";
const PORT = 4317;
const PROTOCOL = "2025-06-18";
const HASH = /^#/u;
const NOT_RUNNING = "Atlas isn't running. Open the Atlas app, then try again.";

// -- Talking to Atlas ------------------------------------------------------

/** Where Atlas keeps the session token (same folders as `Dirs::from_os`). */
export function sessionFile(env = process.env, platform = process.platform) {
  if (env.ATLAS_SESSION_FILE) {
    return env.ATLAS_SESSION_FILE;
  }
  const home = homedir();
  if (platform === "win32") {
    return join(
      env.APPDATA ?? join(home, "AppData", "Roaming"),
      APP_ID,
      "session"
    );
  }
  if (platform === "darwin") {
    return join(home, "Library", "Application Support", APP_ID, "session");
  }
  return join(
    env.XDG_DATA_HOME ?? join(home, ".local", "share"),
    APP_ID,
    "session"
  );
}

/** One HTTP call to the local server; resolves with status, headers and text. */
function send(method, path, { cookie, body } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const headers = {};
    if (cookie) {
      headers.cookie = cookie;
    }
    if (payload !== undefined) {
      headers["content-type"] = "application/json";
      headers["content-length"] = Buffer.byteLength(payload);
    }
    const req = request(
      { host: HOST, port: PORT, method, path, headers },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            text: Buffer.concat(chunks).toString("utf8"),
          })
        );
      }
    );
    req.on("error", (error) =>
      reject(error.code === "ECONNREFUSED" ? new Error(NOT_RUNNING) : error)
    );
    req.end(payload);
  });
}

let session = null;

/** Logs in with the session token, the way the launcher's window does. */
async function login() {
  let token;
  try {
    token = readFileSync(sessionFile(), "utf8").trim();
  } catch (error) {
    throw new Error(NOT_RUNNING, { cause: error });
  }
  const res = await send("GET", `/login?token=${encodeURIComponent(token)}`);
  const [set] = [res.headers["set-cookie"] ?? []].flat();
  if (!set) {
    throw new Error(
      "Atlas refused the session token. Restart Atlas, then try again."
    );
  }
  [session] = set.split(";");
}

async function post(command, args) {
  if (!session) {
    await login();
  }
  return send("POST", `/api/${command}`, { cookie: session, body: args });
}

/** Calls an Atlas command; logs in first, and again if Atlas restarted. */
export async function api(command, args = {}) {
  let res = await post(command, args);
  if (res.status === 401) {
    session = null;
    res = await post(command, args);
  }
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`Atlas said ${res.status}: ${res.text || "no details"}`);
  }
  return res.text ? JSON.parse(res.text) : null;
}

// -- Pure helpers ----------------------------------------------------------

/** Finds a project by its note path or its title (case-insensitive). */
export function pickProject(projects, name) {
  const wanted = String(name ?? "")
    .trim()
    .toLowerCase();
  const exact = projects.filter(
    (p) =>
      p.path.toLowerCase() === wanted || p.path.toLowerCase() === `${wanted}.md`
  );
  const byTitle = projects.filter((p) => p.title.toLowerCase() === wanted);
  const found = exact.length > 0 ? exact : byTitle;
  if (found.length === 1) {
    return found[0];
  }
  const names = projects.map((p) => p.title).join(", ") || "none yet";
  throw new Error(
    found.length === 0
      ? `No project called "${name}". Projects: ${names}.`
      : `"${name}" matches more than one project; use its path.`
  );
}

/** Flattens projects into task rows and applies the optional filters. */
export function selectTasks(projects, f = {}) {
  const status = f.status ?? "open";
  const today = f.today ?? new Date().toISOString().slice(0, 10);
  const tag = f.tag?.replace(HASH, "").toLowerCase();
  return projects.flatMap((project) =>
    project.tasks
      .filter((t) => {
        if (status !== "all" && t.done !== (status === "done")) {
          return false;
        }
        if (f.priority && t.priority !== f.priority) {
          return false;
        }
        if (tag && !t.tags.some((x) => x.toLowerCase() === tag)) {
          return false;
        }
        if (f.due_before && !(t.due && t.due <= f.due_before)) {
          return false;
        }
        return !(f.overdue && !(t.due && !t.done && t.due < today));
      })
      .map((t) => ({ project: project.title, path: project.path, ...t }))
  );
}

// -- Tools -----------------------------------------------------------------

const text = { type: "string" };
const READ = { readOnlyHint: true };
const TASK_SYNTAX =
  "Task text may carry `#tag`, `!low|!medium|!high` and `@YYYY-MM-DD` (the due date).";

const projectsNow = () => api("projects_list");

async function find(name) {
  return pickProject(await projectsNow(), name);
}

export const tools = [
  {
    name: "list_projects",
    description:
      "List Atlas projects (notes in the Projects folder) with how many tasks are open and done.",
    inputSchema: { type: "object", properties: {} },
    annotations: READ,
    run: async () =>
      (await projectsNow()).map((p) => ({
        project: p.title,
        path: p.path,
        open: p.tasks.filter((t) => !t.done).length,
        done: p.tasks.filter((t) => t.done).length,
      })),
  },
  {
    name: "list_tasks",
    description:
      "List project tasks across all projects, or one. Each task has an index and title: pass both to edit or tick it. Open tasks by default.",
    inputSchema: {
      type: "object",
      properties: {
        project: {
          ...text,
          description: "Project title or path. Omit for all.",
        },
        status: { type: "string", enum: ["open", "done", "all"] },
        priority: { type: "string", enum: ["low", "medium", "high"] },
        tag: { ...text, description: "Tag, with or without #." },
        due_before: {
          ...text,
          description: "YYYY-MM-DD; tasks due on or before it.",
        },
        overdue: {
          type: "boolean",
          description: "Only open tasks past their due date.",
        },
      },
    },
    annotations: READ,
    run: async (a) => {
      const all = await projectsNow();
      const projects = a.project ? [pickProject(all, a.project)] : all;
      return selectTasks(projects, a);
    },
  },
  {
    name: "add_task",
    description: `Add a task to a project. ${TASK_SYNTAX}`,
    inputSchema: {
      type: "object",
      properties: { project: text, text },
      required: ["project", "text"],
    },
    run: async (a) => {
      const project = await find(a.project);
      const updated = await api("task_add", {
        path: project.path,
        text: a.text,
      });
      return updated.tasks.at(-1);
    },
  },
  {
    name: "set_task_done",
    description:
      "Tick a task done, or reopen it. Name the task by its index and exact title from list_tasks.",
    inputSchema: {
      type: "object",
      properties: {
        project: text,
        index: { type: "integer", minimum: 0 },
        title: text,
        done: { type: "boolean", description: "Default true." },
      },
      required: ["project", "index", "title"],
    },
    run: async (a) => {
      const project = await find(a.project);
      const want = a.done ?? true;
      const task = project.tasks.find(
        (t) => t.index === a.index && t.title === a.title
      );
      if (!task) {
        throw new Error("That task has changed. Run list_tasks again.");
      }
      if (task.done === want) {
        return task;
      }
      const updated = await api("task_toggle", {
        path: project.path,
        index: a.index,
        title: a.title,
      });
      return updated.tasks.find((t) => t.index === a.index);
    },
  },
  {
    name: "edit_task",
    description: `Replace a task's text. Name it by index and exact title from list_tasks. ${TASK_SYNTAX}`,
    inputSchema: {
      type: "object",
      properties: {
        project: text,
        index: { type: "integer", minimum: 0 },
        title: text,
        text,
      },
      required: ["project", "index", "title", "text"],
    },
    run: async (a) => {
      const project = await find(a.project);
      const updated = await api("task_edit", {
        path: project.path,
        index: a.index,
        title: a.title,
        text: a.text,
      });
      return updated.tasks.find((t) => t.index === a.index);
    },
  },
  {
    name: "create_project",
    description: "Create a new project note in Atlas.",
    inputSchema: {
      type: "object",
      properties: { name: text },
      required: ["name"],
    },
    run: async (a) => {
      const project = await api("project_create", { name: a.name });
      return { project: project.title, path: project.path };
    },
  },
  {
    name: "search_notes",
    description: "Full-text search over the vault's notes. Read-only.",
    inputSchema: {
      type: "object",
      properties: {
        query: text,
        limit: { type: "integer", minimum: 1, maximum: 50 },
      },
      required: ["query"],
    },
    annotations: READ,
    run: async (a) =>
      (await api("notes_search", { query: a.query, limit: a.limit ?? 10 })).map(
        (hit) => ({
          path: hit.note.path,
          title: hit.note.title,
          // Matches are wrapped in control characters for the UI; show them as **bold**.
          snippet: hit.snippet
            .replaceAll("\u0002", "**")
            .replaceAll("\u0003", "**"),
        })
      ),
  },
  {
    name: "read_note",
    description: "Read one note's Markdown by its path. Read-only.",
    inputSchema: {
      type: "object",
      properties: { path: text },
      required: ["path"],
    },
    annotations: READ,
    run: async (a) => {
      const note = await api("note_read", { path: a.path });
      return {
        path: note.summary.path,
        title: note.summary.title,
        body: note.body,
      };
    },
  },
];

// -- MCP over stdio --------------------------------------------------------

const reply = (id, result) => ({ jsonrpc: "2.0", id, result });
const fail = (id, code, message) => ({
  jsonrpc: "2.0",
  id,
  error: { code, message },
});

/** Answers one JSON-RPC message; returns nothing for notifications. */
export async function handle(message) {
  const { id, method, params } = message;
  if (id === undefined) {
    return;
  }
  switch (method) {
    case "initialize":
      return reply(id, {
        protocolVersion: params?.protocolVersion ?? PROTOCOL,
        capabilities: { tools: {} },
        serverInfo: { name: "atlas", version: "0.1.0" },
      });
    case "ping":
      return reply(id, {});
    case "tools/list":
      return reply(id, {
        tools: tools.map(({ run: _run, ...tool }) => tool),
      });
    case "tools/call": {
      const tool = tools.find((t) => t.name === params?.name);
      if (!tool) {
        return fail(id, -32_602, `Unknown tool: ${params?.name}`);
      }
      try {
        const out = await tool.run(params.arguments ?? {});
        return reply(id, {
          content: [{ type: "text", text: JSON.stringify(out, null, 2) }],
        });
      } catch (error) {
        return reply(id, {
          isError: true,
          content: [{ type: "text", text: error.message }],
        });
      }
    }
    default:
      return fail(id, -32_601, `Method not found: ${method}`);
  }
}

function serve() {
  const lines = createInterface({ input: process.stdin });
  const pending = new Set();
  lines.on("line", (line) => {
    if (!line.trim()) {
      return;
    }
    const job = (async () => {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        process.stdout.write(
          `${JSON.stringify(fail(null, -32_700, "Parse error"))}\n`
        );
        return;
      }
      const out = await handle(message);
      if (out) {
        process.stdout.write(`${JSON.stringify(out)}\n`);
      }
    })();
    pending.add(job);
    job.finally(() => pending.delete(job));
  });
  // Finish answers in flight before exiting when the client closes stdin.
  lines.on("close", () =>
    Promise.allSettled(pending).then(() => process.exit(0))
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  serve();
}
