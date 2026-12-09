import {
  Add01Icon,
  Download01Icon,
  RefreshIcon,
  Search01Icon,
} from "@hugeicons/core-free-icons";
import type { Editor } from "@tiptap/core";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { Segment } from "@/core/platform";
import { VaultError } from "@/core/platform";
import { useInstallYtDlp, useTranscript } from "@/core/vault/queries";
import { formatTime } from "@/core/video/youtube";
import { Button, cx, Icon } from "@/design";
import { insertIntoNote } from "../editor/extensions/timestamp";
import type { YouTubePlayer } from "./player";

/** After the user scrolls the list, stop following playback for a while. */
const FOLLOW_PAUSE_MS = 5000;

/** Index of the line being spoken at `time` (the last one that has started). */
export function currentLine(segments: Segment[], time: number): number {
  let lo = 0;
  let hi = segments.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    if ((segments[mid]?.start ?? 0) <= time) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

interface TranscriptPanelProps {
  editor: Editor | null;
  player: YouTubePlayer;
  url: string;
}

/**
 * The video's transcript, following playback. Click a line to play from it,
 * or add it to the note as a quote with its timestamp.
 */
export function TranscriptPanel({ url, player, editor }: TranscriptPanelProps) {
  const { query, refresh } = useTranscript(url);
  const install = useInstallYtDlp();
  const state = useSyncExternalStore(player.subscribe, player.snapshot);
  const [filter, setFilter] = useState("");
  const list = useRef<HTMLOListElement>(null);
  const userScrolledAt = useRef(0);

  const segments = query.data?.segments ?? [];
  const active = currentLine(segments, state.time + 0.25);
  const shown = useMemo(() => {
    const words = filter.toLowerCase().split(" ").filter(Boolean);
    return segments
      .map((segment, index) => ({ segment, index }))
      .filter(({ segment }) =>
        words.every((w) => segment.text.toLowerCase().includes(w))
      );
  }, [segments, filter]);

  // Keep the spoken line in view, unless the user is reading elsewhere.
  useEffect(() => {
    if (filter || Date.now() - userScrolledAt.current < FOLLOW_PAUSE_MS) {
      return;
    }
    list.current
      ?.querySelector(`[data-line="${active}"]`)
      ?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [active, filter]);

  const addToNote = (segment: Segment) => {
    if (!editor) {
      return;
    }
    insertIntoNote(editor, {
      type: "blockquote",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "timestamp",
              attrs: {
                videoId: player.videoId,
                seconds: Math.floor(segment.start),
              },
            },
            { type: "text", text: ` ${segment.text}` },
          ],
        },
      ],
    });
  };

  const { error } = query;
  const needsYtDlp =
    error instanceof VaultError &&
    error.kind === "notFound" &&
    error.message === "yt-dlp";

  return (
    <section aria-label="Transcript" className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2">
        <h2 className="text-faint text-xs font-semibold tracking-[0.08em] uppercase">
          Transcript
        </h2>
        {query.data ? (
          <span className="text-faint font-mono text-[11px]">
            {query.data.language}
          </span>
        ) : null}
        <span className="flex-1" />
        {query.data ? (
          <button
            aria-label="Fetch the transcript again"
            className="text-faint hover:bg-raised hover:text-text grid size-7 place-items-center rounded-lg disabled:animate-spin"
            disabled={refresh.isPending}
            onClick={() => refresh.mutate()}
            title="Fetch again"
            type="button"
          >
            <Icon icon={RefreshIcon} size={14} />
          </button>
        ) : null}
      </div>

      {query.isPending ? (
        <p className="text-faint mt-3 text-[13px]">
          Fetching the transcript… the first time takes a few seconds.
        </p>
      ) : null}

      {needsYtDlp ? (
        <div className="border-line bg-raised mt-3 rounded-2xl border p-4">
          <p className="text-[14px] font-medium">Transcripts need yt-dlp</p>
          <p className="text-muted mt-1 text-[13px] leading-relaxed">
            Atlas can download the official release from GitHub (about 30 MB)
            and keep it in its own data folder. If you already use yt-dlp, put
            it on your PATH instead.
          </p>
          <Button
            className="mt-3"
            disabled={install.isPending}
            onClick={() => install.mutate()}
          >
            <Icon icon={Download01Icon} size={15} />
            {install.isPending ? "Downloading…" : "Download yt-dlp"}
          </Button>
          {install.isError ? (
            <p className="text-coral mt-2 text-xs" role="alert">
              {install.error.message}
            </p>
          ) : null}
        </div>
      ) : null}

      {error && !needsYtDlp ? (
        <div className="mt-3 text-[13px]">
          <p className="text-coral" role="alert">
            Couldn't get the transcript: {error.message}
          </p>
          <button
            className="text-aqua mt-1 underline"
            onClick={() => query.refetch()}
            type="button"
          >
            Try again
          </button>
        </div>
      ) : null}

      {query.data ? (
        <>
          <label className="border-line bg-window focus-within:border-aqua mt-2.5 flex h-8 items-center gap-2 rounded-lg border px-2.5">
            <Icon className="text-faint" icon={Search01Icon} size={13} />
            <span className="sr-only">Find in transcript</span>
            <input
              className="placeholder:text-faint flex-1 bg-transparent text-[13px] outline-none"
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Find in transcript"
              value={filter}
            />
          </label>
          <ol
            className="mt-2 min-h-0 flex-1 overflow-y-auto pr-1"
            onWheel={() => {
              userScrolledAt.current = Date.now();
            }}
            ref={list}
          >
            {shown.map(({ segment, index }) => (
              <li
                className="group relative"
                data-line={index}
                key={`${segment.start}-${index}`}
              >
                <button
                  aria-current={index === active ? "true" : undefined}
                  className={cx(
                    "flex w-full gap-3 rounded-lg px-2 py-1.5 pr-8 text-left text-[13.5px] leading-relaxed",
                    index === active
                      ? "bg-raised text-text"
                      : "text-muted hover:bg-raised/60 hover:text-text"
                  )}
                  onClick={() => player.seek(segment.start)}
                  type="button"
                >
                  <span
                    className={cx(
                      "shrink-0 pt-px font-mono text-[11.5px]",
                      index === active ? "text-butter" : "text-faint"
                    )}
                  >
                    {formatTime(segment.start)}
                  </span>
                  <span>{segment.text}</span>
                </button>
                <button
                  aria-label={`Add the line at ${formatTime(segment.start)} to the note`}
                  className="text-faint hover:bg-hover hover:text-text absolute top-1.5 right-1 hidden size-6 place-items-center rounded-md group-hover:grid focus-visible:grid"
                  onClick={() => addToNote(segment)}
                  title="Add to note"
                  type="button"
                >
                  <Icon icon={Add01Icon} size={13} />
                </button>
              </li>
            ))}
            {shown.length === 0 ? (
              <li className="text-faint px-2 py-3 text-[13px]">
                No lines match.
              </li>
            ) : null}
          </ol>
        </>
      ) : null}
    </section>
  );
}
