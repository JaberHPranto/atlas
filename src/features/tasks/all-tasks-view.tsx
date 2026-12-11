import { ArrowDown01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { Project, Task } from "@/core/platform";
import { projectTone } from "@/core/tasks/due";
import type { TaskOrder } from "@/core/tasks/sort";
import { sortTasks } from "@/core/tasks/sort";
import {
  useAddTask,
  useCreateProject,
  useProjects,
} from "@/core/vault/queries";
import type { Tone } from "@/design";
import { Button, cx, Dot, HandNote, Icon } from "@/design";
import { AddTask } from "./add-task";
import { OrderSwitch, TagFilter, tagsOf } from "./task-filters";
import { TaskRow } from "./task-row";

const openTasks = (project: Project) => project.tasks.filter((t) => !t.done);

function FilterPill({
  active,
  children,
  onClick,
}: {
  active: boolean;
  children: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      aria-pressed={active}
      className={cx(
        "inline-flex h-8 items-center gap-2 rounded-full px-3.5 text-[13px] transition-colors duration-(--dur)",
        active
          ? "bg-text text-ink font-semibold"
          : "border-line-strong text-muted hover:bg-hover hover:text-text border font-medium"
      )}
      onClick={onClick}
      type="button"
    >
      {children}
    </button>
  );
}

function ProjectGroup({
  folded,
  onToggle,
  open,
  project,
  tone,
}: {
  folded: boolean;
  onToggle: () => void;
  open: Task[];
  project: Project;
  tone: Tone;
}) {
  return (
    <section className="mt-3.5">
      <div className="flex h-10 items-center gap-2">
        <button
          aria-expanded={!folded}
          className="flex h-10 min-w-0 flex-1 items-center gap-2.5 text-left text-sm font-semibold"
          onClick={onToggle}
          type="button"
        >
          <span className="text-muted">
            <Icon
              icon={folded ? ArrowRight01Icon : ArrowDown01Icon}
              size={14}
            />
          </span>
          <Dot tone={tone} />
          <span className="truncate">{project.title}</span>
          <span className="text-muted font-mono text-xs font-medium">
            {open.length}
          </span>
        </button>
        <Link
          className="text-faint hover:text-aqua text-xs"
          params={{ _splat: project.path }}
          to="/project/$"
        >
          Open
        </Link>
      </div>
      {folded ? null : (
        <div>
          {open.map((task) => (
            <TaskRow key={task.index} path={project.path} task={task} />
          ))}
          {open.length === 0 ? (
            <p className="text-faint border-line border-b py-3 text-[13px]">
              Nothing open.
            </p>
          ) : null}
        </div>
      )}
    </section>
  );
}

/** Pick which project a new task goes to: "in Atlas". */
function ProjectPicker({
  onChange,
  projects,
  value,
}: {
  onChange: (path: string) => void;
  projects: Project[];
  value: string;
}) {
  return (
    <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-(--soft-aqua) pr-1.5 pl-3 text-[13px] font-semibold text-(--on-soft-aqua)">
      in
      <select
        aria-label="Project for the new task"
        className="max-w-[140px] cursor-pointer truncate bg-transparent py-1 outline-none"
        onChange={(e) => onChange(e.target.value)}
        value={value}
      >
        {projects.map((p) => (
          <option className="bg-raised text-text" key={p.path} value={p.path}>
            {p.title}
          </option>
        ))}
      </select>
    </span>
  );
}

function FirstProject() {
  const create = useCreateProject();
  const [name, setName] = useState("");
  return (
    <div className="bg-raised border-line max-w-[520px] rounded-2xl border p-5">
      <p className="text-[15px] font-semibold">Start with a project</p>
      <p className="text-muted mt-1 text-sm">
        A project is a note in the Projects folder, and its tasks are the
        checkbox lines you write in it.
      </p>
      <form
        className="mt-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) {
            create.mutate(name.trim());
          }
        }}
      >
        <input
          aria-label="Project name"
          className="border-line-strong bg-window focus:border-aqua h-9 min-w-0 flex-1 rounded-full border px-4 text-sm outline-none"
          onChange={(e) => setName(e.target.value)}
          placeholder="Project name"
          value={name}
        />
        <Button disabled={create.isPending} type="submit">
          Create
        </Button>
      </form>
      {create.error ? (
        <p className="text-coral mt-2 text-xs" role="alert">
          {create.error.message}
        </p>
      ) : null}
    </div>
  );
}

/** Every project's open tasks in one list, grouped by project. */
export function AllTasksView() {
  const projects = useProjects();
  const add = useAddTask();
  const list = projects.data ?? [];
  const paths = list.map((p) => p.path);
  const [filter, setFilter] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string>();
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [order, setOrder] = useState<TaskOrder>("file");
  const [pickedTag, setPickedTag] = useState<string | null>(null);

  // A filter for a project that is gone (deleted or renamed) shows everything.
  const active = list.find((p) => p.path === filter);
  const shown = active ? [active] : list;
  const addTo =
    active?.path ??
    list.find((p) => p.path === chosen)?.path ??
    list[0]?.path ??
    "";
  const tags = tagsOf(list);
  const tag = pickedTag && tags.includes(pickedTag) ? pickedTag : null;
  const openIn = (p: Project) =>
    sortTasks(
      openTasks(p).filter((t) => !tag || t.tags.includes(tag)),
      order
    );
  const openCount = shown.reduce((n, p) => n + openIn(p).length, 0);

  const toggleFold = (path: string) =>
    setFolded((old) => {
      const next = new Set(old);
      if (!next.delete(path)) {
        next.add(path);
      }
      return next;
    });

  return (
    <div className="flex h-full flex-col">
      <header className="border-line flex h-16 shrink-0 items-center border-b pr-5 pl-8">
        <span className="text-sm font-semibold">Tasks</span>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-24 pt-9 pb-16">
        <div className="max-w-[760px]">
          <h1 className="font-display text-[32px] leading-10 font-semibold tracking-[-0.03em]">
            All tasks
          </h1>
          <div className="mt-1 mb-4 flex items-center justify-between gap-4">
            <p className="text-muted text-sm">
              {openCount} open across {shown.length}{" "}
              {shown.length === 1 ? "project" : "projects"}
            </p>
            <OrderSwitch onChange={setOrder} value={order} />
          </div>
          {list.length === 0 && !projects.isPending ? (
            <FirstProject />
          ) : (
            <>
              <div className="mb-4 flex flex-wrap gap-2">
                <FilterPill
                  active={active === undefined}
                  onClick={() => setFilter(null)}
                >
                  All
                </FilterPill>
                {list.map((p) => (
                  <FilterPill
                    active={active?.path === p.path}
                    key={p.path}
                    onClick={() => setFilter(p.path)}
                  >
                    <Dot size={7} tone={projectTone(p.path, paths)} />
                    {p.title}
                  </FilterPill>
                ))}
              </div>
              <TagFilter active={tag} onPick={setPickedTag} tags={tags} />
              <AddTask
                label="Add a task"
                onAdd={(text) => add.mutateAsync({ path: addTo, text })}
                picker={
                  <ProjectPicker
                    onChange={setChosen}
                    projects={list}
                    value={addTo}
                  />
                }
              />
              {shown.map((project) => (
                <ProjectGroup
                  folded={folded.has(project.path)}
                  key={project.path}
                  onToggle={() => toggleFold(project.path)}
                  open={openIn(project)}
                  project={project}
                  tone={projectTone(project.path, paths)}
                />
              ))}
              {openCount === 0 && shown.length > 0 ? (
                <div className="mt-6">
                  <HandNote className="text-xl">all clear</HandNote>
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
