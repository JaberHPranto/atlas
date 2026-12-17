import { BubbleChatIcon } from "@hugeicons/core-free-icons";
import { Link } from "@tanstack/react-router";
import type { Editor as TiptapEditor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { useEffect, useState } from "react";
import { useUiPref } from "@/core/ui/prefs";
import { requestChat } from "@/core/ui/requests";
import { useNote, useSaveNote } from "@/core/vault/queries";
import { useAutosave } from "@/core/vault/use-autosave";
import { videoId } from "@/core/video/youtube";
import { cx, Icon, PencilLine, SaveIndicator } from "@/design";
import { AiMenu } from "./ai/ai-menu";
import { ReviewBar } from "./ai/review-bar";
import { useAiSession } from "./ai/use-ai-session";
import { Backlinks } from "./backlinks";
import { Editor } from "./editor/editor";
import { NoteMeta } from "./note-meta";
import { NoteTitle } from "./note-title";
import { activePlayer } from "./video/player";
import type { RenderBoard } from "./video/sketch-panel";
import { SketchPanel } from "./video/sketch-panel";
import { VideoPane } from "./video/video-pane";

type Side = "video" | "board" | "note";

/** Video / Board / Note: what the side of a video note shows; Note hides it, to read. */
function SideSwitch({
  side,
  onSide,
}: {
  side: Side;
  onSide: (side: Side) => void;
}) {
  const options: { id: Side; label: string; hint: string }[] = [
    {
      id: "video",
      label: "Video",
      hint: "The video beside the note (Alt B switches to the board)",
    },
    {
      id: "board",
      label: "Board",
      hint: "The sketch board beside the note (Alt B switches to the video)",
    },
    { id: "note", label: "Note", hint: "Just the note, to read (Alt R)" },
  ];
  return (
    <fieldset
      aria-label="Beside the note"
      className="bg-raised flex items-center gap-0.5 rounded-full p-[3px]"
    >
      {options.map((option) => (
        <button
          aria-pressed={side === option.id}
          className={cx(
            "h-7 rounded-full px-3 text-[12.5px]",
            side === option.id
              ? "bg-hover text-text font-semibold"
              : "text-muted hover:text-text font-medium"
          )}
          key={option.id}
          onClick={() => onSide(option.id)}
          title={option.hint}
          type="button"
        >
          {option.label}
        </button>
      ))}
    </fieldset>
  );
}

/** The video and its sketch board beside a video note; hidden, not unmounted, while reading. */
function StudySide({
  editor,
  notePath,
  reading,
  renderBoard,
  side,
  sketched,
  videoId: id,
}: {
  editor: TiptapEditor | null;
  notePath: string;
  reading: boolean;
  renderBoard?: RenderBoard;
  side: Side;
  sketched: boolean;
  videoId: string;
}) {
  return (
    <div
      className={cx(
        "grid min-h-0 grid-rows-[minmax(0,1fr)]",
        reading && "hidden"
      )}
    >
      <div className={cx("grid min-h-0", side !== "video" && "hidden")}>
        <VideoPane editor={editor} notePath={notePath} videoId={id} />
      </div>
      {sketched && renderBoard ? (
        <div
          className={cx(
            "border-line flex min-h-0 flex-col border-r",
            side !== "board" && "hidden"
          )}
        >
          <SketchPanel
            editor={editor}
            notePath={notePath}
            renderBoard={renderBoard}
            visible={side === "board"}
          />
        </div>
      ) : null}
    </div>
  );
}

/** Alt+B switches a video note between video and board, Alt+R to and from reading. */
function useSideKeys(
  active: boolean,
  setSide: (change: (current: Side) => Side) => void,
  setSketched: (value: boolean) => void
) {
  useEffect(() => {
    if (!active) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey) {
        return;
      }
      if (event.code === "KeyB") {
        event.preventDefault();
        setSketched(true);
        setSide((current) => (current === "board" ? "video" : "board"));
      }
      if (event.code === "KeyR") {
        event.preventDefault();
        setSide((current) => (current === "note" ? "video" : "note"));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, setSide, setSketched]);
}

export function NoteView({
  path,
  renderBoard,
}: {
  path: string;
  /** Draws a board; the app passes it in (boards are another feature). */
  renderBoard?: RenderBoard;
}) {
  const note = useNote(path);
  const [side, setSide] = useState<Side>("video");
  // The sketch mounts the first time it's shown, then stays (hidden) so
  // switching back is instant and nothing drawn is reloaded.
  const [sketched, setSketched] = useState(false);
  const isVideo = Boolean(note.data?.summary.source);
  const video = note.data?.summary.source
    ? videoId(note.data.summary.source)
    : null;
  const showSide = (next: Side) => {
    if (next === "board") {
      setSketched(true);
    }
    if (next === "note" && video) {
      // Reading, not watching: the video stops instead of playing unseen.
      activePlayer(video)?.pause();
    }
    setSide(next);
  };

  useSideKeys(isVideo && Boolean(renderBoard), setSide, setSketched);
  const save = useSaveNote(path);
  const zen = useUiPref("zen");
  const [editor, setEditor] = useState<TiptapEditor | null>(null);
  const autosave = useAutosave((markdown: string) =>
    save.mutateAsync(markdown)
  );
  const ai = useAiSession(editor, note.data?.summary.title ?? "");
  const hasSelection =
    useEditorState({
      editor,
      selector: ({ editor: current }) =>
        current ? !current.state.selection.empty : false,
    }) ?? false;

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
  const reading = video !== null && side === "note";
  const folderParts = summary.folder ? summary.folder.split("/") : [];

  return (
    <div className="flex h-full min-h-0 flex-col">
      {zen ? null : (
        <header className="border-line flex h-16 shrink-0 items-center gap-2.5 border-b px-6 text-[13.5px]">
          {folderParts.map((part) => (
            <span className="text-faint shrink-0 whitespace-nowrap" key={part}>
              {part} <span className="px-1">/</span>
            </span>
          ))}
          <span className="min-w-0 truncate font-semibold">
            {summary.title}
          </span>
          <span className="flex-1" />
          <SaveIndicator status={autosave.status} />
          <div className="bg-raised flex items-center gap-0.5 rounded-full p-[3px]">
            <AiMenu selection={hasSelection} session={ai} />
            <button
              aria-label="Chat about this note"
              className="text-muted hover:text-text grid h-7 w-8 place-items-center rounded-full transition-colors duration-(--dur)"
              onClick={() => requestChat()}
              title="Chat about this note (Alt C)"
              type="button"
            >
              <Icon icon={BubbleChatIcon} size={16} />
            </button>
          </div>
          {video && renderBoard ? (
            <SideSwitch onSide={showSide} side={side} />
          ) : null}
        </header>
      )}

      <div
        className={
          video && !reading
            ? "grid min-h-0 flex-1 grid-cols-[minmax(0,3fr)_minmax(360px,2fr)]"
            : "flex min-h-0 flex-1"
        }
      >
        {video ? (
          <StudySide
            editor={editor}
            notePath={summary.path}
            reading={reading}
            renderBoard={renderBoard}
            side={side}
            sketched={sketched}
            videoId={video}
          />
        ) : null}
        <div className="min-h-0 flex-1 overflow-y-auto">
          <article
            className={
              video && !reading
                ? "mx-auto min-h-full max-w-[680px] py-7 pr-8 pl-16"
                : "mx-auto min-h-full max-w-[800px] py-9 pr-12 pl-24"
            }
          >
            <NoteMeta summary={summary} />
            <div className="mt-3.5">
              <NoteTitle
                compact={video !== null && !reading}
                path={summary.path}
                title={summary.title}
              />
            </div>
            <div className="mt-0.5 mb-6">
              <PencilLine width={200} />
            </div>
            <Editor
              markdown={body}
              notePath={summary.path}
              onChange={autosave.queue}
              onReady={setEditor}
            />
            <Backlinks path={summary.path} />
          </article>
          <ReviewBar editor={editor} session={ai} />
        </div>
      </div>
    </div>
  );
}
