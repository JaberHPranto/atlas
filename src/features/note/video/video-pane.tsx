import type { Editor } from "@tiptap/core";
import { useEffect, useState } from "react";
import { useCaptureFrame } from "@/core/vault/queries";
import { formatTime, watchUrl } from "@/core/video/youtube";
import {
  insertIntoNote,
  insertTimestamp,
} from "../editor/extensions/timestamp";
import { YouTubePlayer } from "./player";
import { SnapshotStrip } from "./snapshot-strip";
import { TranscriptPanel } from "./transcript-panel";
import { VideoPlayer } from "./video-player";

interface VideoPaneProps {
  editor: Editor | null;
  notePath: string;
  videoId: string;
}

/** The study column beside a video note: player, snapshots, transcript. */
export function VideoPane({ videoId, notePath, editor }: VideoPaneProps) {
  const [player] = useState(() => new YouTubePlayer(videoId));
  const capture = useCaptureFrame(notePath);

  const captureFrame = () => {
    const frame = document
      .querySelector("[data-video-frame]")
      ?.getBoundingClientRect();
    if (!(frame && editor) || capture.isPending) {
      return;
    }
    const seconds = player.currentTime();
    capture.mutate(
      {
        rect: {
          x: frame.x,
          y: frame.y,
          width: frame.width,
          height: frame.height,
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight,
        },
        seconds,
      },
      {
        onSuccess: ({ src }) =>
          insertIntoNote(editor, {
            type: "image",
            attrs: { src, alt: formatTime(seconds) },
          }),
      }
    );
  };

  // Alt+S captures from anywhere on this note, not only inside the editor.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.altKey &&
        !(event.ctrlKey || event.metaKey) &&
        event.code === "KeyS"
      ) {
        event.preventDefault();
        captureFrame();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <aside
      aria-label="Video"
      className="border-line flex min-h-0 flex-col gap-5 border-r p-5"
    >
      <div>
        <VideoPlayer
          capturing={capture.isPending}
          onCapture={captureFrame}
          onTimestamp={(seconds) => {
            if (editor) {
              insertTimestamp(editor, seconds);
            }
          }}
          player={player}
        />
        {capture.isError ? (
          <p className="text-coral mt-2 text-xs" role="alert">
            Couldn't capture: {capture.error.message}
          </p>
        ) : null}
      </div>
      <SnapshotStrip editor={editor} notePath={notePath} player={player} />
      <TranscriptPanel
        editor={editor}
        player={player}
        url={watchUrl(videoId)}
      />
    </aside>
  );
}
