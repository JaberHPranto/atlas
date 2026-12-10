import {
  ArrowExpand01Icon,
  Camera01Icon,
  PauseIcon,
  PlayIcon,
} from "@hugeicons/core-free-icons";
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { Editor } from "@tiptap/core";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { vault } from "@/core/platform";
import { useNoteSketch } from "@/core/vault/queries";
import type { SaveStatus } from "@/core/vault/use-autosave";
import { formatTime } from "@/core/video/youtube";
import { Icon, IconButton, SaveIndicator } from "@/design";
import { captureAlt } from "../editor/extensions/image-layout";
import { insertIntoNote } from "../editor/extensions/timestamp";
import { activePlayer } from "./player";

/** What the sketch panel needs from the board drawn in it. */
export interface SketchBoard {
  exportPng: () => Promise<Blob | null>;
  refresh: () => void;
  saveNow: () => Promise<void>;
}

/**
 * Draws a board (the app passes its board component in, so this feature
 * doesn't import another).
 */
export type RenderBoard = (props: {
  path: string;
  onReady: (board: SketchBoard) => void;
  onStatus: (status: SaveStatus) => void;
}) => ReactNode;

/** A PNG blob as base64, without the `data:` prefix. */
function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * The Board side of a video note: the note's own sketch board, drawn while
 * the video keeps playing. "Snapshot into note" saves the board as it is now,
 * as a picture at the video's current time.
 */
export function SketchPanel({
  notePath,
  editor,
  visible,
  renderBoard,
}: {
  notePath: string;
  editor: Editor | null;
  visible: boolean;
  renderBoard: RenderBoard;
}) {
  const navigate = useNavigate();
  const sketch = useNoteSketch(notePath, true);
  const board = useRef<SketchBoard | null>(null);
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [playing, setPlaying] = useState(false);

  // Shown again after being hidden: the drawing area changed size.
  useEffect(() => {
    if (visible) {
      requestAnimationFrame(() => board.current?.refresh());
      setPlaying(activePlayer()?.snapshot().playing ?? false);
    }
  }, [visible]);

  const snapshot = useMutation({
    mutationFn: async () => {
      const png = await board.current?.exportPng();
      if (!(png && editor)) {
        throw new Error("draw something first");
      }
      const seconds = activePlayer()?.currentTime() ?? 0;
      const saved = await vault.saveFrame(
        notePath,
        await toBase64(png),
        seconds
      );
      insertIntoNote(editor, {
        type: "image",
        attrs: {
          src: saved.src,
          alt: captureAlt(formatTime(seconds), "Sketch"),
          title: "full width",
        },
      });
    },
  });

  const openFull = async () => {
    await board.current?.saveNow();
    if (sketch.data) {
      navigate({ to: "/board/$", params: { _splat: sketch.data } });
    }
  };

  const togglePlay = () => {
    const player = activePlayer();
    player?.toggle();
    setPlaying(!(player?.snapshot().playing ?? true));
  };

  return (
    <section aria-label="Sketch" className="flex min-h-0 flex-1 flex-col">
      <div className="border-line flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <IconButton
          icon={playing ? PauseIcon : PlayIcon}
          label={playing ? "Pause the video" : "Play the video"}
          onClick={togglePlay}
        />
        <span className="text-muted text-[12.5px]">
          The video keeps playing while you sketch
        </span>
        <span className="flex-1" />
        {snapshot.isError ? (
          <span className="text-coral text-xs" role="alert">
            {snapshot.error.message}
          </span>
        ) : null}
        <SaveIndicator status={status} />
        <button
          className="border-line-strong hover:bg-hover flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium disabled:opacity-50"
          disabled={snapshot.isPending || !editor}
          onClick={() => snapshot.mutate()}
          type="button"
        >
          <Icon icon={Camera01Icon} size={14} />
          Snapshot into note
        </button>
        <IconButton
          icon={ArrowExpand01Icon}
          label="Open the board full screen"
          onClick={openFull}
        />
      </div>
      <div className="relative min-h-0 flex-1">
        {sketch.data ? (
          renderBoard({
            path: sketch.data,
            onReady: (ready) => {
              board.current = ready;
            },
            onStatus: setStatus,
          })
        ) : (
          <p className="text-muted p-6 text-sm">
            {sketch.isError
              ? `Couldn't open the sketch: ${sketch.error.message}`
              : "Opening the sketch…"}
          </p>
        )}
      </div>
    </section>
  );
}
