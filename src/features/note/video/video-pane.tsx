import type { Editor } from "@tiptap/core";
import { useState } from "react";
import { watchUrl } from "@/core/video/youtube";
import { insertTimestamp } from "../editor/extensions/timestamp";
import { YouTubePlayer } from "./player";
import { TranscriptPanel } from "./transcript-panel";
import { VideoPlayer } from "./video-player";

interface VideoPaneProps {
  editor: Editor | null;
  videoId: string;
}

/** The study column beside a video note: the player, then the transcript. */
export function VideoPane({ videoId, editor }: VideoPaneProps) {
  const [player] = useState(() => new YouTubePlayer(videoId));
  return (
    <aside
      aria-label="Video"
      className="border-line flex min-h-0 flex-col gap-5 border-r p-5"
    >
      <VideoPlayer
        onTimestamp={(seconds) => {
          if (editor) {
            insertTimestamp(editor, seconds);
          }
        }}
        player={player}
      />
      <TranscriptPanel
        editor={editor}
        player={player}
        url={watchUrl(videoId)}
      />
    </aside>
  );
}
