import {
  BubbleChatIcon,
  CanvasIcon,
  CenterFocusIcon,
  Edit02Icon,
  FolderAddIcon,
  Home01Icon,
  Moon02Icon,
  Note01Icon,
  NoteAddIcon,
  PlayIcon,
  Search01Icon,
  Settings01Icon,
  SidebarLeft01Icon,
  Sun03Icon,
} from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { NoteSummary } from "@/core/platform";
import {
  resolvedTheme,
  setZen,
  toggleSidebar,
  toggleTheme,
  toggleZen,
  useUiPref,
} from "@/core/ui/prefs";
import {
  requestChat,
  requestNewEntry,
  requestScratchpad,
  requestStudyVideo,
} from "@/core/ui/requests";
import { parseSnippet } from "@/core/vault/format";
import { useRecentNotes, useSearch, useVaultTree } from "@/core/vault/queries";
import { boardsMatching } from "@/core/vault/tree";
import { cx, Icon, Kbd } from "@/design";
import type { PaletteCommand } from "./palette-commands";
import { filterCommands } from "./palette-commands";

interface Row {
  detail?: React.ReactNode;
  hint?: string;
  icon: IconSvgElement;
  key: string;
  run: () => void;
  title: string;
}

interface CommandPaletteProps {
  onClose: () => void;
  open: boolean;
}

/**
 * Ctrl+K: jump to any note (full-text, matches highlighted) or run a command.
 * Arrows move, Enter opens, Escape closes.
 */
export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const recent = useRecentNotes(6);
  const search = useSearch(query);
  const tree = useVaultTree();
  const theme = useUiPref("theme");

  useEffect(() => {
    const dialog = ref.current;
    if (open && dialog && !dialog.open) {
      setQuery("");
      setActive(0);
      dialog.showModal();
    } else if (!open && dialog?.open) {
      dialog.close();
    }
  }, [open]);

  const openNote = (note: NoteSummary) =>
    navigate({ to: "/note/$", params: { _splat: note.path } });

  const commands: PaletteCommand[] = [
    {
      id: "new-note",
      title: "New note",
      icon: NoteAddIcon,
      hint: "Ctrl N",
      keywords: ["create", "page"],
      run: () => {
        setZen(false);
        requestAnimationFrame(() => requestNewEntry("new-note"));
      },
    },
    {
      id: "new-folder",
      title: "New folder",
      icon: FolderAddIcon,
      hint: "Ctrl Shift N",
      keywords: ["create", "directory"],
      run: () => {
        setZen(false);
        requestAnimationFrame(() => requestNewEntry("new-folder"));
      },
    },
    {
      id: "new-board",
      title: "New board",
      icon: CanvasIcon,
      keywords: ["whiteboard", "draw", "sketch", "diagram", "excalidraw"],
      run: () => {
        setZen(false);
        requestAnimationFrame(() => requestNewEntry("new-board"));
      },
    },
    {
      id: "study-video",
      title: "Study a video",
      icon: PlayIcon,
      keywords: ["youtube", "watch", "lecture", "talk", "link"],
      run: requestStudyVideo,
    },
    {
      id: "chat",
      title: "Chat with AI",
      icon: BubbleChatIcon,
      keywords: ["ask", "ai", "explain", "question", "claude", "new chat"],
      run: () => {
        setZen(false);
        navigate({ to: "/chat" });
      },
    },
    {
      id: "chat-panel",
      title: "Ask AI beside this page",
      icon: BubbleChatIcon,
      hint: "Alt C",
      keywords: ["chat", "panel", "ask", "ai", "explain", "note", "side"],
      run: () => requestChat(),
    },
    {
      id: "scratchpad",
      title: "Scratchpad",
      icon: Edit02Icon,
      hint: "Ctrl ;",
      keywords: ["quick", "note", "jot", "later", "remember", "todo"],
      run: requestScratchpad,
    },
    {
      id: "sidebar",
      title: "Toggle sidebar",
      icon: SidebarLeft01Icon,
      hint: "Ctrl B",
      keywords: ["collapse", "expand", "library", "hide", "panel"],
      run: toggleSidebar,
    },
    {
      id: "zen",
      title: "Toggle zen mode",
      icon: CenterFocusIcon,
      hint: "Ctrl .",
      keywords: ["focus", "distraction", "fullscreen", "hide sidebar"],
      run: toggleZen,
    },
    {
      id: "theme",
      title:
        resolvedTheme(theme) === "dark"
          ? "Switch to light theme"
          : "Switch to dark theme",
      icon: resolvedTheme(theme) === "dark" ? Sun03Icon : Moon02Icon,
      keywords: ["theme", "appearance", "dark", "light", "colour", "color"],
      run: toggleTheme,
    },
    {
      id: "home",
      title: "Go home",
      icon: Home01Icon,
      keywords: ["recent", "start"],
      run: () => navigate({ to: "/" }),
    },
    {
      id: "settings",
      title: "Open settings",
      icon: Settings01Icon,
      hint: "Ctrl ,",
      keywords: ["preferences", "vault", "folder", "options"],
      run: () => navigate({ to: "/settings" }),
    },
  ];

  const typed = query.trim().length > 0;
  const notes: NoteSummary[] = typed
    ? (search.data ?? []).map((hit) => hit.note)
    : (recent.data ?? []);
  const snippets = new Map(
    (search.data ?? []).map((hit) => [hit.note.path, hit.snippet])
  );

  const noteRows: Row[] = notes.slice(0, 8).map((note) => ({
    key: `note:${note.path}`,
    icon: Note01Icon,
    title: note.title,
    detail: typed ? (
      <Snippet text={snippets.get(note.path) ?? ""} />
    ) : (
      note.folder || "Library"
    ),
    run: () => openNote(note),
  }));
  const boardRows: Row[] = boardsMatching(tree.data ?? [], query)
    .slice(0, 5)
    .map((board) => ({
      key: `board:${board.path}`,
      icon: CanvasIcon,
      title: board.title,
      detail: board.folder || "Library",
      run: () => navigate({ to: "/board/$", params: { _splat: board.path } }),
    }));
  const commandRows: Row[] = filterCommands(query, commands).map((cmd) => ({
    key: `cmd:${cmd.id}`,
    icon: cmd.icon,
    title: cmd.title,
    hint: cmd.hint,
    run: cmd.run,
  }));
  const sections = [
    { label: typed ? "Notes" : "Recent", rows: noteRows },
    { label: "Boards", rows: boardRows },
    { label: "Commands", rows: commandRows },
  ].filter((s) => s.rows.length > 0);
  const rows = sections.flatMap((s) => s.rows);
  const current = Math.min(active, Math.max(0, rows.length - 1));

  const choose = (row: Row | undefined) => {
    if (!row) {
      return;
    }
    onClose();
    row.run();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step !== undefined) {
      event.preventDefault();
      setActive((current + step + rows.length) % Math.max(1, rows.length));
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(rows[current]);
    }
  };

  useEffect(() => {
    ref.current
      ?.querySelector(`[data-row="${current}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [current]);

  let index = -1;
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the click closes on the backdrop; Escape covers the keyboard
    <dialog
      aria-label="Command palette"
      className="border-line-strong bg-panel text-text shadow-pop mx-auto mt-[12vh] w-[600px] max-w-[calc(100vw-32px)] overflow-hidden rounded-[20px] border p-0 backdrop:bg-black/45 backdrop:backdrop-blur-sm"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        // A click on the backdrop lands on the <dialog> itself.
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      ref={ref}
    >
      <label className="border-line flex h-14 items-center gap-3 border-b px-4.5">
        <Icon className="text-muted" icon={Search01Icon} size={18} />
        <span className="sr-only">Search notes, boards and commands</span>
        <input
          aria-activedescendant={
            rows[current] ? `palette-row-${current}` : undefined
          }
          aria-controls="palette-list"
          aria-expanded
          autoFocus
          className="text-text placeholder:text-faint flex-1 bg-transparent text-[15px] outline-none"
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          placeholder="Search notes or type a command…"
          role="combobox"
          value={query}
        />
        <Kbd>Esc</Kbd>
      </label>
      <div
        className="max-h-[52vh] overflow-y-auto p-2"
        id="palette-list"
        role="listbox"
      >
        {rows.length === 0 ? (
          <p className="text-muted px-3 py-6 text-center text-sm">
            {typed && search.isFetching
              ? "Searching…"
              : "Nothing matches. Try fewer words."}
          </p>
        ) : null}
        {sections.map((section) => (
          <div key={section.label}>
            <div className="text-faint px-3 pt-2 pb-1 text-[11px] font-semibold tracking-[0.08em] uppercase">
              {section.label}
            </div>
            {section.rows.map((row) => {
              index += 1;
              const i = index;
              return (
                // biome-ignore lint/a11y/useKeyWithClickEvents: options are chosen from the keyboard through the combobox input
                <div
                  aria-selected={i === current}
                  className={cx(
                    "flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2",
                    i === current ? "bg-raised" : "hover:bg-raised/60"
                  )}
                  data-row={i}
                  id={`palette-row-${i}`}
                  key={row.key}
                  onClick={() => choose(row)}
                  onMouseMove={() => setActive(i)}
                  role="option"
                  tabIndex={-1}
                >
                  <Icon
                    className={i === current ? "text-aqua" : "text-muted"}
                    icon={row.icon}
                    size={17}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium">
                      {row.title}
                    </span>
                    {row.detail ? (
                      <span className="text-faint block truncate text-xs">
                        {row.detail}
                      </span>
                    ) : null}
                  </span>
                  {row.hint ? <Kbd>{row.hint}</Kbd> : null}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </dialog>
  );
}

/** `[[Target|label]]` shown as its label (or target) in snippets. */
const LINK_BRACKETS = /\[\[(?:[^\]|]*\|)?|\]\]/gu;

function Snippet({ text }: { text: string }) {
  return (
    <>
      {parseSnippet(text.replace(LINK_BRACKETS, "")).map((part) =>
        part.match ? (
          <mark
            className="text-text rounded-sm bg-(--marker) px-0.5"
            key={part.start}
          >
            {part.text}
          </mark>
        ) : (
          <span key={part.start}>{part.text}</span>
        )
      )}
    </>
  );
}
