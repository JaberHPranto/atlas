import {
  Camera01Icon,
  Clock01Icon,
  PauseIcon,
  PlayIcon,
} from "@hugeicons/core-free-icons";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { formatTime } from "@/core/video/youtube";
import { Icon, Kbd } from "@/design";
import type { YouTubePlayer } from "./player";
import { setActivePlayer } from "./player";

interface VideoPlayerProps {
  capturing: boolean;
  /** Captures the frame on screen into the note. */
  onCapture: () => void;
  /** Inserts a timestamp chip for the current time into the note. */
  onTimestamp: (seconds: number) => void;
  player: YouTubePlayer;
}

/** The video, 16:9, with a slim bar: play/pause, time, and "Timestamp". */
export function VideoPlayer({
  player,
  onTimestamp,
  onCapture,
  capturing,
}: VideoPlayerProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const { videoId } = player;
  const state = useSyncExternalStore(player.subscribe, player.snapshot);

  useEffect(() => {
    const el = frame.current;
    if (!el) {
      return;
    }
    const detach = player.attach(el);
    setActivePlayer(player);
    return () => {
      detach();
      setActivePlayer(null);
    };
  }, [player]);

  // The origin lets the embed post back to this page; nocookie keeps tracking down.
  const src = `https://www.youtube-nocookie.com/embed/${videoId}?enablejsapi=1&rel=0&playsinline=1&modestbranding=1&origin=${encodeURIComponent(window.location.origin)}`;

  return (
    <div>
      <div className="border-line relative aspect-video overflow-hidden rounded-[14px] border bg-black">
        <iframe
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          className="absolute inset-0 size-full"
          data-video-frame
          ref={frame}
          referrerPolicy="strict-origin-when-cross-origin"
          sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
          src={src}
          title="Video"
        />
      </div>
      <div className="mt-2 flex items-center gap-2">
        <button
          aria-label={state.playing ? "Pause" : "Play"}
          className="bg-raised text-text hover:bg-hover grid size-8 place-items-center rounded-full disabled:opacity-40"
          disabled={!state.ready}
          onClick={() => player.toggle()}
          type="button"
        >
          <Icon icon={state.playing ? PauseIcon : PlayIcon} size={15} />
        </button>
        <span className="text-muted font-mono text-xs tabular-nums">
          {formatTime(state.time)}
          {state.duration ? ` / ${formatTime(state.duration)}` : ""}
        </span>
        <span className="flex-1" />
        <button
          className="border-line text-muted hover:border-line-strong hover:text-text flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium disabled:opacity-50"
          disabled={capturing}
          onClick={onCapture}
          title="Save the frame on screen into the note"
          type="button"
        >
          <Icon icon={Camera01Icon} size={14} />
          {capturing ? "Capturing…" : "Capture"}
          <Kbd>Alt S</Kbd>
        </button>
        <button
          className="bg-butter text-ink flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold hover:brightness-105"
          onClick={() => onTimestamp(player.currentTime())}
          title="Insert a timestamp at the current time"
          type="button"
        >
          <Icon icon={Clock01Icon} size={14} />
          Timestamp
          <span className="font-mono text-[11px] whitespace-nowrap opacity-70">
            Alt T
          </span>
        </button>
      </div>
    </div>
  );
}
