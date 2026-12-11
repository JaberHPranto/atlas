import { Add01Icon, CheckListIcon } from "@hugeicons/core-free-icons";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { projectTone } from "@/core/tasks/due";
import { useCreateProject, useProjects } from "@/core/vault/queries";
import { Dot, Icon } from "@/design";
import { NameInput } from "./explorer/name-input";

const ROW =
  "text-muted hover:bg-raised hover:text-text flex h-[34px] items-center gap-2.5 rounded-[10px] px-2.5 text-[13.5px] font-medium";
const ACTIVE = { className: "bg-raised font-semibold text-text" };

/** The sidebar's task section: All tasks, one row per project, and a new-project field. */
export function ProjectsNav() {
  const navigate = useNavigate();
  const projects = useProjects();
  const create = useCreateProject();
  const [naming, setNaming] = useState(false);
  const list = projects.data ?? [];
  const paths = list.map((p) => p.path);
  const openTotal = list.reduce(
    (n, p) => n + p.tasks.filter((t) => !t.done).length,
    0
  );

  const makeProject = async (name: string) => {
    try {
      const project = await create.mutateAsync(name);
      setNaming(false);
      navigate({ to: "/project/$", params: { _splat: project.path } });
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
  };

  return (
    <div className="flex max-h-[240px] shrink-0 flex-col overflow-y-auto pb-1">
      <Link
        activeOptions={{ exact: true }}
        activeProps={ACTIVE}
        className={ROW}
        to="/tasks"
      >
        <Icon icon={CheckListIcon} />
        <span className="flex-1">Tasks</span>
        {openTotal > 0 ? (
          <span className="text-faint font-mono text-xs">{openTotal}</span>
        ) : null}
      </Link>
      {list.map((project) => {
        const open = project.tasks.filter((t) => !t.done).length;
        return (
          <Link
            activeProps={ACTIVE}
            className={`${ROW} pl-5`}
            key={project.path}
            params={{ _splat: project.path }}
            to="/project/$"
          >
            <Dot tone={projectTone(project.path, paths)} />
            <span className="min-w-0 flex-1 truncate">{project.title}</span>
            {open > 0 ? (
              <span className="text-faint font-mono text-xs">{open}</span>
            ) : null}
          </Link>
        );
      })}
      {naming ? (
        <div className="flex h-[34px] items-center pr-1 pl-5">
          <NameInput
            initial=""
            label="New project name"
            onCancel={() => setNaming(false)}
            onCommit={makeProject}
          />
        </div>
      ) : (
        <button
          className={`${ROW} text-faint pl-5`}
          onClick={() => setNaming(true)}
          type="button"
        >
          <Icon icon={Add01Icon} size={14} />
          New project
        </button>
      )}
    </div>
  );
}
