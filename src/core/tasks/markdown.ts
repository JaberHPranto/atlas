import type { Task } from "@/core/platform/bindings";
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
const DUE_TAIL =
  /^(?<title>.*\S) +@(?<due>\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))$/u;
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

/** Splits a trailing ` @YYYY-MM-DD` off a task's text. */
function splitDue(text: string): { title: string; due: string | null } {
  const match = DUE_TAIL.exec(text)?.groups;
  return match?.title && match.due
    ? { title: match.title, due: match.due }
    : { title: text, due: null };
}

/** The tasks of a note body, in order. */
export function tasksOf(body: string): Task[] {
  return scan(linesOf(body)).map((found, index) => {
    const { title, due } = splitDue(found.text);
    return { index, title, done: found.done, due };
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
  if (!found || splitDue(found.text).title !== task.title) {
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
