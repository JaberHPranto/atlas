import {
  ArrowRight01Icon,
  DashboardSquare01Icon,
  Download01Icon,
  PencilEdit01Icon,
  PlayIcon,
  Search01Icon,
} from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import { Link, useNavigate } from "@tanstack/react-router";
import { greeting, KIND_LABEL, shortAgo } from "@/core/vault/format";
import { useCreateNote, useRecentNotes } from "@/core/vault/queries";
import { useSubjectTone } from "@/core/vault/subjects";
import type { Tone } from "@/design";
import { Dot, HandNote, Icon, IndexCard, Kbd, PencilLine } from "@/design";
import { EmptyNotes } from "./empty-notes";

export function HomeView() {
  const navigate = useNavigate();
  const recent = useRecentNotes(6);
  const createNote = useCreateNote();
  const subjectTone = useSubjectTone();
  const today = new Date().toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  const newNote = async () => {
    const note = await createNote.mutateAsync({
      folder: "",
      title: "Untitled",
      kind: "case-study",
    });
    navigate({ to: "/note/$", params: { _splat: note.path } });
  };

  return (
    <div className="h-full overflow-y-auto px-12 py-10">
      <div className="font-display text-muted text-[28px] leading-[34px] font-light">
        {greeting()}
      </div>
      <h1 className="font-display mt-0.5 text-[46px] leading-[54px] font-semibold tracking-[-0.03em]">
        Your study desk
      </h1>
      <div className="mt-0.5">
        <PencilLine width={250} />
      </div>
      <div className="text-faint mt-2 text-sm">{today}</div>

      <Link
        className="border-line-strong bg-window text-faint hover:border-aqua/50 mt-6 flex h-[54px] max-w-[640px] items-center gap-3 rounded-full border pr-3 pl-4.5 text-[14.5px]"
        search={{ q: "" }}
        to="/search"
      >
        <Icon icon={Search01Icon} size={17} />
        <span className="flex-1">Search your notes…</span>
        <Kbd>Ctrl K</Kbd>
      </Link>

      <div className="mt-7 grid grid-cols-4 gap-3.5">
        <QuickAction
          disabled={createNote.isPending}
          icon={PencilEdit01Icon}
          label="New note"
          onClick={newNote}
          sub="Case study template"
          tone="coral"
        />
        <QuickAction
          icon={PlayIcon}
          label="Study a video"
          soon="M2"
          sub="Paste a YouTube link"
          tone="aqua"
        />
        <QuickAction
          icon={DashboardSquare01Icon}
          label="New board"
          soon="M3"
          sub="Sketch a design"
          tone="mint"
        />
        <QuickAction
          icon={Download01Icon}
          label="Import"
          soon="M5"
          sub="Markdown, Obsidian"
          tone="butter"
        />
      </div>

      <section className="mt-10 max-w-[760px]">
        <div className="mb-3 flex items-baseline gap-2.5">
          <h2 className="text-base font-semibold">Recent notes</h2>
          <HandNote className="text-lg">pick up where you left off</HandNote>
        </div>
        {recent.data && recent.data.length === 0 ? (
          <EmptyNotes onCreate={newNote} />
        ) : (
          <div className="paper-ruled bg-raised relative rounded-2xl px-4.5 py-2">
            <span
              aria-hidden="true"
              className="absolute inset-y-0 left-0 w-[3px] rounded-l-2xl bg-[var(--margin-line)]"
            />
            {recent.data?.map((note) => (
              <Link
                className="border-line hover:text-aqua flex h-11 items-center gap-3 border-b px-1 last:border-b-0"
                key={note.path}
                params={{ _splat: note.path }}
                to="/note/$"
              >
                <Dot tone={subjectTone(note.folder)} />
                <span className="text-sm font-semibold">{note.title}</span>
                <span className="text-faint flex-1 truncate text-[12.5px]">
                  {note.folder || KIND_LABEL[note.kind]}
                </span>
                <span className="text-faint text-xs">
                  {shortAgo(note.updatedAt)}
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

interface QuickActionProps {
  disabled?: boolean;
  icon: IconSvgElement;
  label: string;
  onClick?: () => void;
  /** Milestone that ships this action; shown as a note while it's not built yet. */
  soon?: string;
  sub: string;
  tone: Tone;
}

function QuickAction({
  icon,
  label,
  sub,
  tone,
  onClick,
  disabled,
  soon,
}: QuickActionProps) {
  const inactive = Boolean(soon) || disabled;
  return (
    <button
      aria-disabled={inactive}
      className={
        inactive
          ? "cursor-default text-left"
          : "text-left transition-transform hover:-translate-y-0.5"
      }
      onClick={inactive ? undefined : onClick}
      type="button"
    >
      <IndexCard
        className={
          inactive ? "px-4.5 pt-4 pb-4.5 opacity-70" : "px-4.5 pt-4 pb-4.5"
        }
        tone={tone}
      >
        <div className="flex items-center justify-between">
          <span
            className="grid size-[34px] place-items-center rounded-[10px]"
            style={{ background: `var(--${tone})` }}
          >
            <Icon icon={icon} size={17} />
          </span>
          {soon ? (
            <span className="font-hand text-ink/60 text-lg font-bold">
              soon
            </span>
          ) : (
            <Icon className="text-ink/50" icon={ArrowRight01Icon} />
          )}
        </div>
        <div className="font-display mt-5.5 text-base font-semibold">
          {label}
        </div>
        <div className="mt-0.5 text-[12.5px] font-medium text-[#5b606c]">
          {sub}
        </div>
      </IndexCard>
    </button>
  );
}
