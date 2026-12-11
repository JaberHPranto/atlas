import type { Project } from "@/core/platform";
import type { TaskOrder } from "@/core/tasks/sort";
import { cx } from "@/design";

const ORDERS: { label: string; value: TaskOrder }[] = [
  { label: "Note order", value: "file" },
  { label: "Due", value: "due" },
  { label: "Priority", value: "priority" },
];

/** How tasks are ordered: as written in the note, by due date or by priority. */
export function OrderSwitch({
  onChange,
  value,
}: {
  onChange: (order: TaskOrder) => void;
  value: TaskOrder;
}) {
  return (
    <fieldset
      aria-label="Order tasks by"
      className="border-line-strong flex shrink-0 rounded-full border p-0.5"
    >
      {ORDERS.map((o) => (
        <button
          aria-pressed={o.value === value}
          className={cx(
            "h-7 rounded-full px-3 text-xs font-medium transition-colors duration-(--dur)",
            o.value === value
              ? "bg-raised text-text font-semibold"
              : "text-muted hover:text-text"
          )}
          key={o.value}
          onClick={() => onChange(o.value)}
          type="button"
        >
          {o.label}
        </button>
      ))}
    </fieldset>
  );
}

/** Every tag used on an open task, sorted. */
export function tagsOf(projects: Project[]): string[] {
  const tags = new Set<string>();
  for (const project of projects) {
    for (const task of project.tasks) {
      if (!task.done) {
        for (const tag of task.tags) {
          tags.add(tag);
        }
      }
    }
  }
  return [...tags].sort((a, b) => a.localeCompare(b));
}

/** `#tag` pills; pick one to show only the tasks that have it. */
export function TagFilter({
  active,
  onPick,
  tags,
}: {
  active: string | null;
  onPick: (tag: string | null) => void;
  tags: string[];
}) {
  if (tags.length === 0) {
    return null;
  }
  return (
    <fieldset
      aria-label="Filter by tag"
      className="mb-4 flex flex-wrap gap-1.5"
    >
      {tags.map((tag) => (
        <button
          aria-pressed={tag === active}
          className={cx(
            "h-7 rounded-full px-3 font-mono text-xs font-medium transition-colors duration-(--dur)",
            tag === active
              ? "bg-(--soft-aqua) text-(--on-soft-aqua)"
              : "border-line-strong text-muted hover:bg-hover hover:text-text border"
          )}
          key={tag}
          onClick={() => onPick(tag === active ? null : tag)}
          type="button"
        >
          #{tag}
        </button>
      ))}
    </fieldset>
  );
}
