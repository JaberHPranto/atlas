import {
  ArrowDown01Icon,
  ArrowRight01Icon,
  Attachment01Icon,
} from "@hugeicons/core-free-icons";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { Project } from "@/core/platform";
import type { TaskOrder } from "@/core/tasks/sort";
import { sortTasks } from "@/core/tasks/sort";
import { useAddTask, useProjects } from "@/core/vault/queries";
import { HandNote, Icon } from "@/design";
import { AddTask } from "./add-task";
import { OrderSwitch, TagFilter, tagsOf } from "./task-filters";
import { TaskRow } from "./task-row";

function DoneList({ project }: { project: Project }) {
  const [open, setOpen] = useState(true);
  const done = project.tasks.filter((t) => t.done);
  if (done.length === 0) {
    return null;
  }
  return (
    <section className="mt-6">
      <button
        aria-expanded={open}
        className="text-muted hover:text-text flex h-8 items-center gap-2 text-[13px] font-semibold"
        onClick={() => setOpen(!open)}
        type="button"
      >
        <Icon icon={open ? ArrowDown01Icon : ArrowRight01Icon} size={14} />
        Done · {done.length}
      </button>
      {open ? (
        <div className="opacity-70">
          {done.map((task) => (
            <TaskRow key={task.index} path={project.path} task={task} />
          ))}
        </div>
      ) : null}
    </section>
  );
}

function ProjectBody({ project }: { project: Project }) {
  const add = useAddTask();
  const [order, setOrder] = useState<TaskOrder>("file");
  const [picked, setPicked] = useState<string | null>(null);
  const open = project.tasks.filter((t) => !t.done);
  const doneCount = project.tasks.length - open.length;
  const tags = tagsOf([project]);
  const tag = picked && tags.includes(picked) ? picked : null;
  const shown = sortTasks(
    open.filter((t) => !tag || t.tags.includes(tag)),
    order
  );

  return (
    <div className="max-w-[720px]">
      <h1 className="font-display text-[32px] leading-10 font-semibold tracking-[-0.03em]">
        {project.title}
      </h1>
      <div className="mt-1 mb-5 flex items-center justify-between gap-4">
        <p className="text-muted text-sm">
          {open.length} open · {doneCount} done
        </p>
        {open.length > 1 ? (
          <OrderSwitch onChange={setOrder} value={order} />
        ) : null}
      </div>
      <AddTask
        label={`Add a task to ${project.title}`}
        onAdd={(text) => add.mutateAsync({ path: project.path, text })}
      />
      <div className="mt-4">
        <TagFilter active={tag} onPick={setPicked} tags={tags} />
      </div>
      <div>
        {shown.map((task) => (
          <TaskRow key={task.index} path={project.path} task={task} />
        ))}
      </div>
      {project.tasks.length === 0 ? (
        <div className="mt-6">
          <HandNote className="text-xl">nothing to do yet</HandNote>
        </div>
      ) : null}
      <DoneList project={project} />
    </div>
  );
}

/** One project: its open tasks on ruled paper, with the done ones folded below. */
export function ProjectView({ path }: { path: string }) {
  const projects = useProjects();
  const project = projects.data?.find((p) => p.path === path);

  return (
    <div className="flex h-full flex-col">
      <header className="border-line flex h-16 shrink-0 items-center gap-3 border-b pr-5 pl-8">
        <span className="text-muted text-sm">Projects /</span>
        <span className="text-sm font-semibold">
          {project?.title ?? "Project"}
        </span>
        <span className="flex-1" />
        {project ? (
          <Link
            className="border-line-strong text-text hover:bg-hover inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-[13px] font-semibold"
            params={{ _splat: project.path }}
            to="/note/$"
          >
            <span className="text-aqua">
              <Icon icon={Attachment01Icon} size={15} />
            </span>
            Open project note
          </Link>
        ) : null}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-24 pt-10 pb-16">
        {project ? (
          <ProjectBody project={project} />
        ) : (
          <p className="text-muted text-sm">
            {projects.isPending
              ? "Loading…"
              : "This project isn't in the Projects folder any more."}
          </p>
        )}
      </div>
    </div>
  );
}
