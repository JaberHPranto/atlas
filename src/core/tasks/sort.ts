import type { Priority, Task } from "@/core/platform";

export type TaskOrder = "file" | "due" | "priority";

const RANK: Record<Priority, number> = { high: 0, medium: 1, low: 2 };
const NO_PRIORITY = 3;
const NO_DUE = "9999-99-99";

const rankOf = (task: Task) =>
  task.priority ? RANK[task.priority] : NO_PRIORITY;
const dueOf = (task: Task) => task.due ?? NO_DUE;

/** The tasks in the chosen order. Ties keep the order they have in the note. */
export function sortTasks(tasks: Task[], order: TaskOrder): Task[] {
  if (order === "file") {
    return tasks;
  }
  return [...tasks].sort((a, b) => {
    const first =
      order === "due"
        ? dueOf(a).localeCompare(dueOf(b))
        : rankOf(a) - rankOf(b);
    const second =
      order === "due"
        ? rankOf(a) - rankOf(b)
        : dueOf(a).localeCompare(dueOf(b));
    return first || second || a.index - b.index;
  });
}
