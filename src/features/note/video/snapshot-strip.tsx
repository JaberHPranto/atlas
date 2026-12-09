import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { parseTime } from "@/core/video/youtube";
import { useImageUrl } from "../editor/extensions/note-image";
import type { YouTubePlayer } from "./player";

interface Snapshot {
  label: string;
  pos: number;
  seconds: number;
  src: string;
}

/** Captures in the note (images whose alt text is a time), in note order. */
function snapshotsOf(editor: Editor | null): Snapshot[] {
  const found: Snapshot[] = [];
  editor?.state.doc.descendants((node, pos) => {
    if (node.type.name === "image") {
      const label = String(node.attrs.alt ?? "");
      const seconds = parseTime(label);
      if (seconds !== null) {
        found.push({ pos, src: String(node.attrs.src), label, seconds });
      }
    }
  });
  return found;
}

function Thumb({
  snapshot,
  notePath,
  onPick,
}: {
  snapshot: Snapshot;
  notePath: string;
  onPick: () => void;
}) {
  const url = useImageUrl(notePath, snapshot.src);
  return (
    <button
      className="group border-line hover:border-butter relative shrink-0 overflow-hidden rounded-lg border"
      onClick={onPick}
      title={`Play from ${snapshot.label} and show it in the note`}
      type="button"
    >
      <img
        alt={`Frame at ${snapshot.label}`}
        className="h-16 w-28 object-cover"
        height={64}
        src={url}
        width={112}
      />
      <span className="text-butter absolute bottom-1 left-1 rounded-full bg-black/70 px-1.5 font-mono text-[10.5px]">
        {snapshot.label}
      </span>
    </button>
  );
}

/** A strip of the note's frame captures; picking one plays from it and finds it in the note. */
export function SnapshotStrip({
  editor,
  player,
  notePath,
}: {
  editor: Editor | null;
  player: YouTubePlayer;
  notePath: string;
}) {
  const snapshots =
    useEditorState({ editor, selector: ({ editor: e }) => snapshotsOf(e) }) ??
    [];
  if (snapshots.length === 0) {
    return null;
  }
  return (
    <section aria-label="Snapshots">
      <h2 className="text-faint text-xs font-semibold tracking-[0.08em] uppercase">
        Snapshots · {snapshots.length}
      </h2>
      <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
        {snapshots.map((snapshot) => (
          <Thumb
            key={`${snapshot.pos}-${snapshot.src}`}
            notePath={notePath}
            onPick={() => {
              player.seek(snapshot.seconds);
              editor
                ?.chain()
                .setNodeSelection(snapshot.pos)
                .scrollIntoView()
                .run();
            }}
            snapshot={snapshot}
          />
        ))}
      </div>
    </section>
  );
}
