import { useState } from "react";
import type { Priority, Task } from "@/core/platform";
import { isoDate } from "@/core/tasks/due";
import { parseTags } from "@/core/tasks/markdown";
import { cx } from "@/design";

export type TaskPatch = Partial<Pick<Task, "due" | "priority" | "tags">>;

const PRIORITIES: { label: string; value: Priority | null }[] = [
  { label: "None", value: null },
  { label: "Low", value: "low" },
  { label: "Medium", value: "medium" },
  { label: "High", value: "high" },
];

const FIELD =
  "border-line-strong bg-window text-text focus:border-aqua h-8 rounded-lg border px-2.5 text-[13px] outline-none";
const QUICK =
  "text-muted hover:bg-hover hover:text-text h-8 rounded-full px-2.5 text-xs font-medium";

function Labelled({
  children,
  label,
}: {
  children: React.ReactNode;
  label: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-faint w-[52px] text-xs font-semibold tracking-wider uppercase">
        {label}
      </span>
      {children}
    </div>
  );
}

function DueField({
  onChange,
  value,
}: {
  onChange: (due: string | null) => void;
  value: string | null;
}) {
  const day = (offset: number) => {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    return isoDate(date);
  };
  return (
    <Labelled label="Due">
      <input
        aria-label="Due date"
        className={cx(FIELD, "font-mono")}
        onChange={(e) => onChange(e.target.value || null)}
        type="date"
        value={value ?? ""}
      />
      <button className={QUICK} onClick={() => onChange(day(0))} type="button">
        Today
      </button>
      <button className={QUICK} onClick={() => onChange(day(1))} type="button">
        Tomorrow
      </button>
      {value ? (
        <button className={QUICK} onClick={() => onChange(null)} type="button">
          Clear
        </button>
      ) : null}
    </Labelled>
  );
}

function PriorityField({
  onChange,
  value,
}: {
  onChange: (priority: Priority | null) => void;
  value: Priority | null;
}) {
  return (
    <Labelled label="Priority">
      <fieldset
        aria-label="Priority"
        className="bg-window border-line-strong flex rounded-full border p-0.5"
      >
        {PRIORITIES.map((p) => (
          <button
            aria-pressed={p.value === value}
            className={cx(
              "h-7 rounded-full px-3 text-xs font-medium transition-colors duration-(--dur)",
              p.value === value
                ? "bg-raised text-text font-semibold"
                : "text-muted hover:text-text"
            )}
            key={p.label}
            onClick={() => onChange(p.value)}
            type="button"
          >
            {p.label}
          </button>
        ))}
      </fieldset>
    </Labelled>
  );
}

function TagsField({
  onChange,
  tags,
}: {
  onChange: (tags: string[]) => void;
  tags: string[];
}) {
  const [text, setText] = useState(tags.join(" "));
  const commit = () => {
    const next = parseTags(text);
    setText(next.join(" "));
    if (next.join(" ") !== tags.join(" ")) {
      onChange(next);
    }
  };
  return (
    <Labelled label="Tags">
      <input
        aria-label="Tags"
        className={cx(FIELD, "w-[220px]")}
        onBlur={commit}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
        }}
        placeholder="work, ui, docs"
        value={text}
      />
    </Labelled>
  );
}

/** The fields under a task: a due date, a priority and tags. */
export function TaskDetails({
  onChange,
  task,
}: {
  onChange: (patch: TaskPatch) => void;
  task: Task;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-8 gap-y-3 pb-3.5 pl-[34px]">
      <DueField onChange={(due) => onChange({ due })} value={task.due} />
      <PriorityField
        onChange={(priority) => onChange({ priority })}
        value={task.priority}
      />
      <TagsField onChange={(tags) => onChange({ tags })} tags={task.tags} />
    </div>
  );
}
