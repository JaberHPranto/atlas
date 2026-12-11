import {
  Calendar03Icon,
  Delete02Icon,
  Flag01Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { useState } from "react";
import type { Priority, Task } from "@/core/platform";
import type { DueState } from "@/core/tasks/due";
import { dueLabel, dueState, expandDue } from "@/core/tasks/due";
import { taskText } from "@/core/tasks/markdown";
import {
  useEditTask,
  useRemoveTask,
  useToggleTask,
} from "@/core/vault/queries";
import { cx, Icon } from "@/design";
import type { TaskPatch } from "./task-details";
import { TaskDetails } from "./task-details";

const DUE_TONE: Record<DueState, string> = {
  overdue: "bg-(--soft-coral) text-(--on-soft-coral)",
  today: "bg-(--soft-butter) text-(--on-soft-butter)",
  later: "bg-hover text-muted",
};

function DueChip({ due }: { due: string }) {
  return (
    <span
      className={cx(
        "inline-flex h-[22px] shrink-0 items-center rounded-full px-2 font-mono text-[11.5px] font-medium",
        DUE_TONE[dueState(due)]
      )}
    >
      {dueLabel(due)}
    </span>
  );
}

const PRIORITY_TONE: Record<Priority, string> = {
  high: "bg-(--soft-coral) text-(--on-soft-coral)",
  medium: "bg-(--soft-butter) text-(--on-soft-butter)",
  low: "bg-hover text-muted",
};

function PriorityChip({ priority }: { priority: Priority }) {
  return (
    <span
      className={cx(
        "inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full px-2 text-[11.5px] font-semibold capitalize",
        PRIORITY_TONE[priority]
      )}
    >
      <Icon icon={Flag01Icon} size={11} />
      {priority}
    </span>
  );
}

function TagChip({ tag }: { tag: string }) {
  return (
    <span className="inline-flex h-[22px] shrink-0 items-center rounded-full bg-(--soft-aqua) px-2 font-mono text-[11.5px] font-medium text-(--on-soft-aqua)">
      #{tag}
    </span>
  );
}

function Checkbox({
  done,
  onToggle,
  title,
}: {
  done: boolean;
  onToggle: () => void;
  title: string;
}) {
  return (
    <button
      aria-label={title}
      aria-pressed={done}
      className={cx(
        "grid size-5 shrink-0 place-items-center rounded-full border-[1.5px] transition-colors duration-(--dur)",
        done
          ? "border-mint bg-mint text-ink"
          : "border-faint hover:border-mint text-transparent hover:text-mint/60"
      )}
      onClick={onToggle}
      type="button"
    >
      <Icon icon={Tick02Icon} size={12} />
    </button>
  );
}

function EditField({
  initial,
  onCancel,
  onCommit,
}: {
  initial: string;
  onCancel: () => void;
  onCommit: (text: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <input
      aria-label="Edit task"
      autoFocus
      className="border-aqua bg-window text-text h-8 min-w-0 flex-1 rounded-lg border px-2.5 text-[15px] outline-none"
      onBlur={onCancel}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          onCommit(value);
        } else if (e.key === "Escape") {
          e.preventDefault();
          onCancel();
        }
      }}
      spellCheck={false}
      value={value}
    />
  );
}

/**
 * One task: tick it, click its text to edit (a trailing `@2026-12-18` sets the
 * due date), or remove it. Changes are written into the project note.
 */
export function TaskRow({ path, task }: { path: string; task: Task }) {
  const toggle = useToggleTask();
  const edit = useEditTask();
  const remove = useRemoveTask();
  const [editing, setEditing] = useState(false);
  const [details, setDetails] = useState(false);
  const failure = toggle.error ?? edit.error ?? remove.error;
  const raw = taskText(task);

  const commit = (text: string) => {
    const next = expandDue(text);
    if (next === raw) {
      setEditing(false);
      return;
    }
    edit.mutate(
      { path, task, text: next },
      { onSuccess: () => setEditing(false) }
    );
  };

  const change = (patch: TaskPatch) => {
    const next = taskText({ ...task, ...patch });
    if (next !== raw) {
      edit.mutate({ path, task, text: next });
    }
  };

  return (
    <div className="border-line group border-b">
      <div className="flex h-12 items-center gap-3.5">
        <Checkbox
          done={task.done}
          onToggle={() => toggle.mutate({ path, task })}
          title={task.title}
        />
        {editing ? (
          <EditField
            initial={raw}
            onCancel={() => setEditing(false)}
            onCommit={commit}
          />
        ) : (
          <button
            className={cx(
              "min-w-0 flex-1 truncate text-left text-[15.5px]",
              task.done && "text-muted line-through"
            )}
            onClick={() => setEditing(true)}
            title="Click to edit"
            type="button"
          >
            {task.title}
          </button>
        )}
        {task.tags.map((tag) => (
          <TagChip key={tag} tag={tag} />
        ))}
        {task.priority && !task.done ? (
          <PriorityChip priority={task.priority} />
        ) : null}
        {task.due && !task.done ? <DueChip due={task.due} /> : null}
        <button
          aria-expanded={details}
          aria-label={`Due date, priority and tags for "${task.title}"`}
          className={cx(
            "hover:bg-hover hover:text-text grid size-7 shrink-0 place-items-center rounded-lg transition-opacity group-focus-within:opacity-100 group-hover:opacity-100",
            details ? "bg-hover text-text opacity-100" : "text-faint opacity-0"
          )}
          onClick={() => setDetails(!details)}
          type="button"
        >
          <Icon icon={Calendar03Icon} size={15} />
        </button>
        <button
          aria-label={`Remove "${task.title}"`}
          className="text-faint hover:bg-hover hover:text-coral grid size-7 shrink-0 place-items-center rounded-lg opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
          onClick={() => remove.mutate({ path, task })}
          type="button"
        >
          <Icon icon={Delete02Icon} size={15} />
        </button>
      </div>
      {details ? <TaskDetails onChange={change} task={task} /> : null}
      {failure ? (
        <p className="text-coral pb-2 pl-[34px] text-xs" role="alert">
          {failure.message}
        </p>
      ) : null}
    </div>
  );
}
