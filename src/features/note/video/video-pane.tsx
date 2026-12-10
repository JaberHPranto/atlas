import type { Editor } from "@tiptap/core";
import { useEffect, useState } from "react";
import { prefersDirectVideo } from "@/core/platform";
import { useCaptureFrame, useSaveFrame } from "@/core/vault/queries";
import { formatTime, watchUrl } from "@/core/video/youtube";
import { cx } from "@/design";
import {
  insertIntoNote,
  insertTimestamp,
} from "../editor/extensions/timestamp";
import { DirectPlayer } from "./direct-player";
import type { StudyPlayer } from "./player";
import { YouTubePlayer } from "./player";
import { SnapshotGrid, useSnapshots } from "./snapshots";
import { TranscriptPanel } from "./transcript-panel";
import { VideoPlayer } from "./video-player";

interface VideoPaneProps {
  editor: Editor | null;
  notePath: string;
  videoId: string;
}

type Tab = "transcript" | "snapshots";

/** The study column beside a video note: the player, then Transcript and Snapshots as tabs. */
export function VideoPane({ videoId, notePath, editor }: VideoPaneProps) {
  const [player] = useState<StudyPlayer>(() =>
    prefersDirectVideo()
      ? new DirectPlayer(videoId)
      : new YouTubePlayer(videoId)
  );
  const [tab, setTab] = useState<Tab>("transcript");
  const capture = useCaptureFrame(notePath);
  const saveFrame = useSaveFrame(notePath);
  const snapshots = useSnapshots(editor);

  const capturing = capture.isPending || saveFrame.isPending;
  const failed = capture.error ?? saveFrame.error;

  const captureFrame = () => {
    if (!editor || capturing) {
      return;
    }
    const seconds = player.currentTime();
    const insert = ({ src }: { src: string }) =>
      insertIntoNote(editor, {
        type: "image",
        attrs: { src, alt: formatTime(seconds) },
      });
    // Atlas's own player hands over the exact frame; YouTube's is captured from the screen.
    const png = player.grabFrame?.();
    if (png) {
      saveFrame.mutate({ pngBase64: png, seconds }, { onSuccess: insert });
      return;
    }
    const frame = document
      .querySelector("[data-video-frame]")
      ?.getBoundingClientRect();
    if (!frame) {
      return;
    }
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
      { onSuccess: insert }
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

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: "transcript", label: "Transcript" },
    { id: "snapshots", label: "Snapshots", count: snapshots.length },
  ];

  return (
    <aside
      aria-label="Video"
      className="border-line flex min-h-0 flex-col gap-4 border-r px-6 py-5"
    >
      <div>
        <VideoPlayer
          capturing={capturing}
          onCapture={captureFrame}
          onTimestamp={(seconds) => {
            if (editor) {
              insertTimestamp(editor, seconds);
            }
          }}
          player={player}
        />
        {failed ? (
          <p className="text-coral mt-2 text-xs" role="alert">
            Couldn't capture: {failed.message}
          </p>
        ) : null}
      </div>
      <div
        aria-label="Video panels"
        className="border-line flex gap-1 border-b"
        role="tablist"
      >
        {tabs.map((t) => (
          <button
            aria-controls={`video-tab-${t.id}`}
            aria-selected={tab === t.id}
            className={cx(
              "-mb-px h-9 border-b-2 px-3 text-[13px]",
              tab === t.id
                ? "border-aqua font-semibold text-text"
                : "border-transparent font-medium text-muted hover:text-text"
            )}
            id={`video-tab-button-${t.id}`}
            key={t.id}
            onClick={() => setTab(t.id)}
            role="tab"
            type="button"
          >
            {t.label}
            {t.count ? (
              <span className="text-faint ml-1.5 font-mono text-[11px]">
                {t.count}
              </span>
            ) : null}
          </button>
        ))}
      </div>
      <div
        aria-labelledby={`video-tab-button-${tab}`}
        className="flex min-h-0 flex-1 flex-col"
        id={`video-tab-${tab}`}
        role="tabpanel"
      >
        {tab === "transcript" ? (
          <TranscriptPanel
            editor={editor}
            player={player}
            url={watchUrl(videoId)}
          />
        ) : (
          <SnapshotGrid
            editor={editor}
            notePath={notePath}
            player={player}
            snapshots={snapshots}
          />
        )}
      </div>
    </aside>
  );
}
