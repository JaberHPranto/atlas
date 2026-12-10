import {
  Camera01Icon,
  Clock01Icon,
  Download01Icon,
  PauseIcon,
  PlayIcon,
} from "@hugeicons/core-free-icons";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { VaultError } from "@/core/platform";
import { useInstallYtDlp, useVideoStreams } from "@/core/vault/queries";
import { formatTime, watchUrl } from "@/core/video/youtube";
import { Icon, Kbd } from "@/design";
import { DirectPlayer } from "./direct-player";
import type { StudyPlayer } from "./player";
import { setActivePlayer, YouTubePlayer } from "./player";

interface VideoPlayerProps {
  capturing: boolean;
  /** Captures the frame on screen into the note. */
  onCapture: () => void;
  /** Inserts a timestamp chip for the current time into the note. */
  onTimestamp: (seconds: number) => void;
  player: StudyPlayer;
}

/** YouTube's own player, driven through its postMessage API. */
function YouTubeFrame({ player }: { player: YouTubePlayer }) {
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const el = frame.current;
    return el ? player.attach(el) : undefined;
  }, [player]);
  // The origin lets the embed post back to this page; nocookie keeps tracking down.
  const src = `https://www.youtube-nocookie.com/embed/${player.videoId}?enablejsapi=1&rel=0&playsinline=1&modestbranding=1&origin=${encodeURIComponent(window.location.origin)}`;
  return (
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
  );
}

/** Atlas's own player: the video's direct streams, fetched with yt-dlp. */
function DirectVideo({ player }: { player: DirectPlayer }) {
  const video = useRef<HTMLVideoElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const streams = useVideoStreams(watchUrl(player.videoId), true);
  const install = useInstallYtDlp();
  const retried = useRef<boolean>(false);
  const { data } = streams;

  useEffect(() => {
    const el = video.current;
    if (!(el && data)) {
      return;
    }
    return player.attach(el, data.audio ? audio.current : null);
  }, [player, data]);

  if (streams.isPending) {
    return <Overlay>Loading the video…</Overlay>;
  }
  if (streams.isError) {
    const { error } = streams;
    if (
      error instanceof VaultError &&
      error.kind === "notFound" &&
      error.message === "yt-dlp"
    ) {
      return (
        <Overlay>
          <span>
            Playing videos here needs yt-dlp (about 30 MB, from GitHub).
          </span>
          <button
            className="text-aqua hover:text-text mt-2 flex items-center gap-1.5 font-semibold disabled:opacity-60"
            disabled={install.isPending}
            onClick={() => install.mutate()}
            type="button"
          >
            <Icon icon={Download01Icon} size={14} />
            {install.isPending ? "Downloading…" : "Download yt-dlp"}
          </button>
        </Overlay>
      );
    }
    return (
      <Overlay>
        <span>Couldn't load the video: {error.message}</span>
        <button
          className="text-aqua hover:text-text mt-2 font-semibold"
          onClick={() => streams.refetch()}
          type="button"
        >
          Try again
        </button>
      </Overlay>
    );
  }
  if (!data) {
    return null;
  }
  return (
    <>
      {/* biome-ignore lint/a11y/useMediaCaption: lectures from YouTube; the transcript panel is the text alternative */}
      <video
        className="absolute inset-0 size-full"
        controls
        crossOrigin="anonymous"
        data-video-frame
        onError={() => {
          // Stream links expire after some hours: fetch fresh ones once.
          if (!retried.current) {
            retried.current = true;
            streams.refetch();
          }
        }}
        playsInline
        preload="metadata"
        ref={video}
        src={data.video}
      />
      {data.audio ? (
        // biome-ignore lint/a11y/useMediaCaption: the sound half of the video above
        <audio
          crossOrigin="anonymous"
          preload="auto"
          ref={audio}
          src={data.audio}
        />
      ) : null}
    </>
  );
}

function Overlay({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-muted absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-[13px]">
      {children}
    </div>
  );
}

/** The video, 16:9, with a slim bar: play/pause, time, Capture and Timestamp. */
export function VideoPlayer({
  player,
  onTimestamp,
  onCapture,
  capturing,
}: VideoPlayerProps) {
  const state = useSyncExternalStore(player.subscribe, player.snapshot);

  useEffect(() => {
    setActivePlayer(player);
    return () => setActivePlayer(null);
  }, [player]);

  return (
    <div>
      <div className="border-line relative aspect-video overflow-hidden rounded-[14px] border bg-black">
        {player instanceof DirectPlayer ? (
          <DirectVideo player={player} />
        ) : null}
        {player instanceof YouTubePlayer ? (
          <YouTubeFrame player={player} />
        ) : null}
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
          <span className="font-mono text-[11px] opacity-70">Alt T</span>
        </button>
      </div>
    </div>
  );
}
