import type { Priority, Task } from "@/core/platform/bindings";
import { VaultError } from "@/core/platform/errors";

/**
 * Task lines in a project note, as text. This mirrors `native/src/tasks.rs`
 * (the real implementation) for the browser mock and the UI's tests; keep the
 * two in step. A task is a top-level `- [ ] text` line, with an optional
 * trailing `@YYYY-MM-DD` due date.
 */

const MAX_TASK_CHARS = 300;
const AFTER_NEWLINE = /(?<=\n)/u;
const LINE_END = /[\r\n]+$/u;
const TASK_LINE = /^- \[(?<mark>[ xX])\] (?<text>.*)$/u;
const DATE_WORD =
  /^@(?<date>\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))$/u;
const PRIORITY_WORD = /^!(?<name>high|medium|low)$/iu;
const TAG_WORD = /^#(?<tag>[A-Za-z][A-Za-z0-9_-]{0,29})$/u;
const SEPARATORS = /[\s,]+/u;
const NEWLINES = /[\r\n]/u;

interface Found {
  done: boolean;
  line: number;
  text: string;
}

const linesOf = (body: string) =>
  body === "" ? [] : body.split(AFTER_NEWLINE);
const contentOf = (line: string) => line.replace(LINE_END, "");

function scan(lines: string[]): Found[] {
  const found: Found[] = [];
  let inFence = false;
  for (const [line, raw] of lines.entries()) {
    const text = contentOf(raw);
    const trimmed = text.trimStart();
    if (trimmed.startsWith("```") || trimmed.startsWith("~~~")) {
      inFence = !inFence;
      continue;
    }
    const match = inFence ? undefined : TASK_LINE.exec(text)?.groups;
    const after = match?.text?.trim();
    if (match && after) {
      found.push({ line, done: match.mark !== " ", text: after });
    }
  }
  return found;
}

const PRIORITIES: Record<string, Priority> = {
  high: "high",
  medium: "medium",
  low: "low",
};

interface Meta {
  due: string | null;
  priority: Priority | null;
  tags: string[];
  title: string;
}

/** Takes one `@date`, `!priority` or `#tag` word off the end of the title. */
function peel(meta: Meta): boolean {
  const cut = meta.title.lastIndexOf(" ");
  const rest = meta.title.slice(0, cut).trim();
  if (cut < 0 || !rest) {
    return false;
  }
  const word = meta.title.slice(cut + 1);
  const date = DATE_WORD.exec(word)?.groups?.date;
  const name = PRIORITY_WORD.exec(word)?.groups?.name?.toLowerCase();
  const tag = TAG_WORD.exec(word)?.groups?.tag;
  if (date && !meta.due) {
    meta.due = date;
  } else if (name && !meta.priority) {
    meta.priority = PRIORITIES[name] ?? null;
  } else if (tag) {
    meta.tags.unshift(tag);
  } else {
    return false;
  }
  meta.title = rest;
  return true;
}

/** Splits trailing `#tags`, a `!priority` and an `@date` (any order) off a task's text. */
function splitMeta(text: string): Meta {
  const meta: Meta = {
    title: text.trim(),
    due: null,
    priority: null,
    tags: [],
  };
  while (peel(meta)) {
    // keep peeling
  }
  return meta;
}

/** The tasks of a note body, in order. */
export function tasksOf(body: string): Task[] {
  return scan(linesOf(body)).map((found, index) => {
    const { title, due, priority, tags } = splitMeta(found.text);
    return { index, title, done: found.done, due, priority, tags };
  });
}

function checkedText(text: string): string {
  const clean = text.trim();
  if (!clean) {
    throw new VaultError({
      kind: "invalidNote",
      message: "a task needs some text",
    });
  }
  if (NEWLINES.test(clean)) {
    throw new VaultError({
      kind: "invalidNote",
      message: "a task is a single line",
    });
  }
  if ([...clean].length > MAX_TASK_CHARS) {
    throw new VaultError({
      kind: "invalidNote",
      message: `a task is at most ${MAX_TASK_CHARS} characters`,
    });
  }
  return clean;
}

function locate(lines: string[], task: Pick<Task, "index" | "title">): Found {
  const found = scan(lines)[task.index];
  if (!found || splitMeta(found.text).title !== task.title) {
    throw new VaultError({
      kind: "invalidNote",
      message: "that task changed; reload the project",
    });
  }
  return found;
}

/** Adds `- [ ] text` after the last task, or at the end if there is none. */
export function addTask(body: string, text: string): string {
  const clean = checkedText(text);
  const lines = linesOf(body);
  const newLine = `- [ ] ${clean}\n`;
  const last = scan(lines).at(-1);
  if (last) {
    const at = last.line;
    lines[at] = lines[at]?.endsWith("\n")
      ? (lines[at] ?? "")
      : `${lines[at]}\n`;
    lines.splice(at + 1, 0, newLine);
    return lines.join("");
  }
  const end = lines.length - 1;
  if (end >= 0) {
    const tail = lines[end] ?? "";
    lines[end] = tail.endsWith("\n") ? tail : `${tail}\n`;
    if (contentOf(tail) !== "") {
      lines.push("\n");
    }
  }
  lines.push(newLine);
  return lines.join("");
}

function rewrite(
  body: string,
  task: Pick<Task, "index" | "title">,
  change: (found: Found, ending: string) => string | null
): string {
  const lines = linesOf(body);
  const found = locate(lines, task);
  const raw = lines[found.line] ?? "";
  const replacement = change(found, raw.slice(contentOf(raw).length));
  const next = [...lines];
  if (replacement === null) {
    next.splice(found.line, 1);
  } else {
    next[found.line] = replacement;
  }
  return next.join("");
}

export const toggleTask = (body: string, task: Task) =>
  rewrite(
    body,
    task,
    (found, ending) => `- [${found.done ? " " : "x"}] ${found.text}${ending}`
  );

export function editTask(body: string, task: Task, text: string): string {
  const clean = checkedText(text);
  return rewrite(
    body,
    task,
    (found, ending) => `- [${found.done ? "x" : " "}] ${clean}${ending}`
  );
}

export const removeTask = (body: string, task: Task) =>
  rewrite(body, task, () => null);

/** A task as one line of text, the way it is saved: `title #tag !high @date`. */
export function taskText(
  task: Pick<Task, "due" | "priority" | "tags" | "title">
): string {
  return [
    task.title,
    ...task.tags.map((tag) => `#${tag}`),
    task.priority ? `!${task.priority}` : "",
    task.due ? `@${task.due}` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** Tags typed in a field ("work, ui #docs"): valid ones, without `#`, no repeats. */
export function parseTags(input: string): string[] {
  const tags = input
    .split(SEPARATORS)
    .map(
      (word) =>
        TAG_WORD.exec(word.startsWith("#") ? word : `#${word}`)?.groups?.tag
    )
    .filter((tag): tag is string => Boolean(tag));
  return [...new Set(tags)];
}
