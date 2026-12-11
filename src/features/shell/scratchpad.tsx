import {
  Cancel01Icon,
  Delete02Icon,
  Edit02Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { Task } from "@/core/platform";
import {
  useAddTask,
  useCreateProject,
  useProjects,
  useRemoveTask,
  useToggleTask,
} from "@/core/vault/queries";
import { cx, Icon, Kbd } from "@/design";

/** The scratchpad is a project note whose lines are quick things to do or look at later. */
export const SCRATCHPAD_PATH = "Projects/Scratchpad.md";
const SCRATCHPAD_NAME = "Scratchpad";

function Entry({ path, task }: { path: string; task: Task }) {
  const toggle = useToggleTask();
  const remove = useRemoveTask();
  return (
    <li className="group flex items-start gap-2.5 py-1.5">
      <button
        aria-label={`Mark "${task.title}" done`}
        aria-pressed={task.done}
        className="border-line-strong hover:border-aqua mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full border"
        onClick={() => toggle.mutate({ path, task })}
        type="button"
      >
        {task.done ? <Icon icon={Tick02Icon} size={12} /> : null}
      </button>
      <span className="text-text min-w-0 flex-1 text-[13.5px] leading-5 break-words">
        {task.title}
      </span>
      <button
        aria-label={`Delete "${task.title}"`}
        className="text-faint hover:text-coral opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
        onClick={() => remove.mutate({ path, task })}
        type="button"
      >
        <Icon icon={Delete02Icon} size={14} />
      </button>
    </li>
  );
}

/**
 * A small floating pad for jotting something down without leaving the page:
 * a thing a lead said to try, a link to check later. Each line is a checkbox
 * in `Projects/Scratchpad.md`, so it also shows in All tasks.
 */
export function Scratchpad({
  onClose,
  open,
}: {
  onClose: () => void;
  open: boolean;
}) {
  const projects = useProjects();
  const create = useCreateProject();
  const add = useAddTask();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    input.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const pad = projects.data?.find((p) => p.path === SCRATCHPAD_PATH);
  const entries = (pad?.tasks ?? []).filter((t) => !t.done).reverse();

  const submit = async () => {
    const line = text.trim();
    if (!line) {
      return;
    }
    setError(null);
    try {
      if (!pad) {
        await create.mutateAsync(SCRATCHPAD_NAME);
      }
      await add.mutateAsync({ path: SCRATCHPAD_PATH, text: line });
      setText("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save that");
    }
  };

  return (
    <section
      aria-label="Scratchpad"
      className="border-line-strong bg-glass shadow-pop fixed right-5 bottom-5 z-40 flex max-h-[min(70vh,520px)] w-[340px] flex-col rounded-2xl border p-3 backdrop-blur-xl"
    >
      <header className="mb-2 flex items-center gap-2 px-1">
        <Icon className="text-muted" icon={Edit02Icon} size={15} />
        <h2 className="font-display text-text flex-1 text-sm font-semibold">
          Scratchpad
        </h2>
        <button
          aria-label="Close scratchpad"
          className="text-muted hover:text-text"
          onClick={onClose}
          type="button"
        >
          <Icon icon={Cancel01Icon} size={15} />
        </button>
      </header>
      <input
        aria-label="Note something for later"
        className={cx(
          "border-line-strong bg-window text-text focus:border-aqua h-10 rounded-xl border px-3 text-[13.5px] outline-none"
        )}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submit();
          }
        }}
        placeholder="Note something for later…"
        ref={input}
        value={text}
      />
      {error ? <p className="text-coral mt-1.5 px-1 text-xs">{error}</p> : null}
      <ul className="mt-2 min-h-0 flex-1 overflow-y-auto px-1">
        {entries.map((task) => (
          <Entry
            key={`${task.index}-${task.title}`}
            path={SCRATCHPAD_PATH}
            task={task}
          />
        ))}
      </ul>
      <footer className="text-faint mt-2 flex items-center justify-between px-1 text-xs">
        <span>
          <Kbd>Enter</Kbd> to add
        </span>
        {pad ? (
          <Link
            className="hover:text-text underline-offset-2 hover:underline"
            onClick={onClose}
            params={{ _splat: SCRATCHPAD_PATH }}
            to="/project/$"
          >
            Open as a list
          </Link>
        ) : null}
      </footer>
    </section>
  );
}
