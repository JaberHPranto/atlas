import { CheckmarkCircle01Icon, Clock01Icon } from "@hugeicons/core-free-icons";
import { Link } from "@tanstack/react-router";
import { useUiPref } from "@/core/ui/prefs";
import { KIND_LABEL } from "@/core/vault/format";
import { useNote, useSaveNote } from "@/core/vault/queries";
import { useSubjectTone } from "@/core/vault/subjects";
import { Icon, PencilLine, Pill } from "@/design";
import { Backlinks } from "./backlinks";
import { Editor } from "./editor/editor";
import { NoteTitle } from "./note-title";
import type { SaveStatus } from "./use-autosave";
import { useAutosave } from "./use-autosave";

export function NoteView({ path }: { path: string }) {
  const note = useNote(path);
  const save = useSaveNote(path);
  const subjectTone = useSubjectTone();
  const zen = useUiPref("zen");
  const autosave = useAutosave((markdown: string) =>
    save.mutateAsync(markdown)
  );

  if (note.isPending) {
    return <div className="text-faint p-10">Opening…</div>;
  }
  if (note.isError) {
    return (
      <div className="p-10">
        <h1 className="font-display text-2xl font-semibold">
          Can't open this note
        </h1>
        <p className="text-muted mt-2">{note.error.message}</p>
        <Link className="text-aqua mt-4 inline-block underline" to="/">
          Back home
        </Link>
      </div>
    );
  }

  const { summary, body } = note.data;
  const folderParts = summary.folder ? summary.folder.split("/") : [];

  return (
    <div className="flex h-full min-h-0 flex-col">
      {zen ? null : (
        <header className="border-line flex h-16 shrink-0 items-center gap-2.5 border-b px-6 text-[13.5px]">
          {folderParts.map((part) => (
            <span className="text-faint" key={part}>
              {part} <span className="px-1">/</span>
            </span>
          ))}
          <span className="font-semibold">{summary.title}</span>
          <span className="flex-1" />
          <SaveIndicator status={autosave.status} />
        </header>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        <article className="mx-auto min-h-full max-w-[800px] py-9 pr-12 pl-24">
          <div className="flex gap-2">
            <Pill tone={subjectTone(summary.folder)}>
              {KIND_LABEL[summary.kind]}
            </Pill>
            {summary.tags.map((tag) => (
              <Pill key={tag} tone="mint">
                {tag}
              </Pill>
            ))}
          </div>
          <div className="mt-3.5">
            <NoteTitle path={summary.path} title={summary.title} />
          </div>
          <div className="mt-0.5 mb-6">
            <PencilLine width={200} />
          </div>
          <Editor markdown={body} onChange={autosave.queue} />
          <Backlinks path={summary.path} />
        </article>
      </div>
    </div>
  );
}

function SaveIndicator({ status }: { status: SaveStatus }) {
  if (status === "idle") {
    return null;
  }
  const label = {
    pending: "Editing…",
    saving: "Saving…",
    saved: "Saved",
    error: "Couldn't save. Retrying when you type again.",
  }[status];
  return (
    <span
      aria-live="polite"
      className={
        status === "error"
          ? "text-coral flex items-center gap-1.5 text-xs"
          : "text-faint flex items-center gap-1.5 text-xs"
      }
    >
      <Icon
        icon={status === "saved" ? CheckmarkCircle01Icon : Clock01Icon}
        size={14}
      />
      {label}
    </span>
  );
}
