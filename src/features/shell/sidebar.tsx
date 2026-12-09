import {
  ArrowRight01Icon,
  Home01Icon,
  Note01Icon,
  PlusSignIcon,
  Search01Icon,
} from "@hugeicons/core-free-icons";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { TreeNode } from "@/core/platform";
import {
  useCreateNote,
  useVaultInfo,
  useVaultTree,
} from "@/core/vault/queries";
import { toneFor, topFolders } from "@/core/vault/subjects";
import { cx, Dot, Icon, IconButton, Kbd } from "@/design";
import { Logo } from "./logo";

const navClass =
  "flex h-[34px] items-center gap-2.5 rounded-[10px] px-2.5 font-medium text-[13.5px] text-muted hover:bg-raised hover:text-text";
const activeNav = { className: "bg-raised font-semibold text-text" };

export function Sidebar() {
  const navigate = useNavigate();
  const createNote = useCreateNote();
  const tree = useVaultTree();
  const info = useVaultInfo();
  const subjects = topFolders(tree.data ?? []);

  const newNote = async () => {
    const note = await createNote.mutateAsync({
      folder: "",
      title: "Untitled",
      kind: "note",
    });
    navigate({ to: "/note/$", params: { _splat: note.path } });
  };

  return (
    <nav
      aria-label="Library"
      className="flex w-[236px] shrink-0 flex-col gap-0.5 px-2.5 py-3.5"
    >
      <div className="flex items-center gap-2.5 px-2 pt-1 pb-3.5">
        <Logo size={28} />
        <span className="font-display flex-1 text-lg font-semibold tracking-[-0.02em]">
          Atlas
        </span>
        <IconButton
          className="size-[30px]"
          disabled={createNote.isPending}
          icon={PlusSignIcon}
          label="New note"
          onClick={newNote}
        />
      </div>

      <Link
        className="border-line bg-panel text-faint hover:border-line-strong mb-2.5 flex h-9 items-center gap-2 rounded-xl border pr-2 pl-3 text-[13px]"
        search={{ q: "" }}
        to="/search"
      >
        <Icon icon={Search01Icon} size={15} />
        <span className="flex-1">Search</span>
        <Kbd>Ctrl K</Kbd>
      </Link>

      <Link
        activeOptions={{ exact: true }}
        activeProps={activeNav}
        className={navClass}
        to="/"
      >
        <Icon icon={Home01Icon} />
        Home
      </Link>

      <div className="text-faint px-2.5 pt-4.5 pb-1.5 text-xs font-semibold">
        Library
      </div>
      <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-1">
        {tree.data?.map((node) => (
          <TreeItem depth={0} key={node.path} node={node} subjects={subjects} />
        ))}
      </div>

      {info.data ? (
        <div
          className="text-faint mt-auto truncate px-2.5 pt-2 text-xs"
          title={info.data.root}
        >
          {info.data.noteCount} notes · {info.data.root}
        </div>
      ) : null}
    </nav>
  );
}

function TreeItem({
  node,
  depth,
  subjects,
}: {
  node: TreeNode;
  depth: number;
  subjects: string[];
}) {
  const [open, setOpen] = useState(depth === 0);
  const pad = { paddingLeft: 10 + depth * 14 };

  if (node.type === "note") {
    return (
      <Link
        activeProps={activeNav}
        className={cx(navClass, "h-8 font-normal")}
        params={{ _splat: node.path }}
        style={pad}
        to="/note/$"
      >
        <Icon className="text-faint shrink-0" icon={Note01Icon} size={15} />
        <span className="truncate">{node.title}</span>
      </Link>
    );
  }

  const noteCount = countNotes(node);
  return (
    <div>
      <button
        aria-expanded={open}
        className={cx(navClass, "w-full")}
        onClick={() => setOpen((o) => !o)}
        style={pad}
        type="button"
      >
        {depth === 0 ? (
          <Dot tone={toneFor(node.path, subjects)} />
        ) : (
          <Icon
            className={cx("shrink-0 transition-transform", open && "rotate-90")}
            icon={ArrowRight01Icon}
            size={13}
          />
        )}
        <span className="flex-1 truncate text-left">{node.name}</span>
        <span className="text-faint text-xs">{noteCount}</span>
      </button>
      {open
        ? node.children.map((child) => (
            <TreeItem
              depth={depth + 1}
              key={child.path}
              node={child}
              subjects={subjects}
            />
          ))
        : null}
    </div>
  );
}

function countNotes(node: TreeNode): number {
  if (node.type === "note") {
    return 1;
  }
  return node.children.reduce((sum, child) => sum + countNotes(child), 0);
}
