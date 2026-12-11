import { describe, expect, it } from "vitest";
import type { Task } from "@/core/platform";
import { sortTasks } from "./sort";

const task = (index: number, extra: Partial<Task> = {}): Task => ({
  index,
  title: `T${index}`,
  done: false,
  due: null,
  priority: null,
  tags: [],
  ...extra,
});

const TASKS = [
  task(0),
  task(1, { priority: "low", due: "2026-12-20" }),
  task(2, { priority: "high" }),
  task(3, { due: "2026-12-11" }),
  task(4, { priority: "high", due: "2026-12-15" }),
];
const order = (tasks: Task[]) => tasks.map((t) => t.index);

describe("sortTasks", () => {
  it("keeps the note's order", () => {
    expect(sortTasks(TASKS, "file")).toBe(TASKS);
  });

  it("puts the soonest due first, then undated tasks by priority", () => {
    expect(order(sortTasks(TASKS, "due"))).toEqual([3, 4, 1, 2, 0]);
  });

  it("puts high priority first, then the soonest due", () => {
    expect(order(sortTasks(TASKS, "priority"))).toEqual([4, 2, 1, 3, 0]);
  });

  it("does not change the list it is given", () => {
    sortTasks(TASKS, "due");
    expect(order(TASKS)).toEqual([0, 1, 2, 3, 4]);
  });
});
