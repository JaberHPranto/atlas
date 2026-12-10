import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { readCaptureAlt } from "../editor/extensions/image-layout";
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
      const capture = readCaptureAlt((node.attrs.alt as string | null) ?? null);
      if (capture) {
        found.push({
          pos,
          src: String(node.attrs.src),
          label: capture.time,
          seconds: capture.seconds,
        });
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
      className="group border-line hover:border-butter relative overflow-hidden rounded-lg border"
      onClick={onPick}
      title={`Play from ${snapshot.label} and show it in the note`}
      type="button"
    >
      <img
        alt={`Frame at ${snapshot.label}`}
        className="aspect-video w-full object-cover"
        height={90}
        src={url}
        width={160}
      />
      <span className="text-butter absolute bottom-1 left-1 rounded-full bg-black/70 px-1.5 font-mono text-[10.5px]">
        {snapshot.label}
      </span>
    </button>
  );
}

/** The note's captures, kept up to date as the note changes. */
export function useSnapshots(editor: Editor | null): Snapshot[] {
  return (
    useEditorState({ editor, selector: ({ editor: e }) => snapshotsOf(e) }) ??
    []
  );
}

/** The note's captures as a grid; picking one plays from it and finds it in the note. */
export function SnapshotGrid({
  snapshots,
  editor,
  player,
  notePath,
}: {
  snapshots: Snapshot[];
  editor: Editor | null;
  player: YouTubePlayer;
  notePath: string;
}) {
  if (snapshots.length === 0) {
    return (
      <p className="text-faint px-1 text-[13px]">
        No captures yet. Press{" "}
        <span className="text-muted font-mono">Alt S</span> to save the frame on
        screen into your note.
      </p>
    );
  }
  return (
    <div className="grid grid-cols-3 gap-2.5 overflow-y-auto">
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
  );
}
