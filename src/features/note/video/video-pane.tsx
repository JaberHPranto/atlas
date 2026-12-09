import type { Editor } from "@tiptap/core";
import { insertTimestamp } from "../editor/extensions/timestamp";
import { VideoPlayer } from "./video-player";

interface VideoPaneProps {
  editor: Editor | null;
  videoId: string;
}

/** The study column beside a video note: the player, then (soon) transcript and snapshots. */
export function VideoPane({ videoId, editor }: VideoPaneProps) {
  return (
    <aside
      aria-label="Video"
      className="border-line flex min-h-0 flex-col gap-4 overflow-y-auto border-r p-5"
    >
      <VideoPlayer
        onTimestamp={(seconds) => {
          if (editor) {
            insertTimestamp(editor, seconds);
          }
        }}
        videoId={videoId}
      />
    </aside>
  );
}
