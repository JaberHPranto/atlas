import { PlayIcon } from "@hugeicons/core-free-icons";
import { Extension } from "@tiptap/core";
import { Image } from "@tiptap/extension-image";
import type { NodeViewProps } from "@tiptap/react";
import { NodeViewWrapper, ReactNodeViewRenderer } from "@tiptap/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { vault } from "@/core/platform";
import { boardOfPicture, resolveNoteRelative } from "@/core/vault/paths";
import { useVaultInfo } from "@/core/vault/queries";
import { cx, Icon } from "@/design";
import { activePlayer } from "../../video/player";
import { BoardPicture } from "./board-picture";
import type { CaptureAlt } from "./image-layout";
import { captureAlt, imageLayout, readCaptureAlt } from "./image-layout";

/** Which note the editor shows, so relative image paths can be resolved. */
export const NoteContext = Extension.create<object, { path: string }>({
  name: "noteContext",
  addStorage() {
    return { path: "" };
  },
});

/** The URL to show for an image `src` in the note at `notePath`. */
export function useImageUrl(notePath: string, src: string): string {
  const info = useVaultInfo();
  const inVault = resolveNoteRelative(notePath, src);
  if (inVault === null || !info.data) {
    return src;
  }
  return vault.fileUrl(`${info.data.root}/${inVault}`);
}

/** Asks the image node view at `dom` to open its full-size view (from the block menu). */
export const OPEN_IMAGE_EVENT = "atlas:open-image";

/** Note lines are this tall; blocks keep to whole lines (prose.css). */
const LINE = 32;

/** A paperclip, for small captures "clipped" to the page. Decorative. */
function Paperclip() {
  return (
    <svg
      aria-hidden="true"
      className="note-image-clip"
      fill="none"
      height="30"
      stroke="currentColor"
      strokeLinecap="round"
      strokeWidth="1.6"
      viewBox="0 0 14 30"
      width="14"
    >
      <path d="M10 9 V23 a3 3 0 0 1 -6 0 V6 a5 5 0 0 1 10 0 V22" />
    </svg>
  );
}

/** The caption under a capture: its time (plays from there) and a caption. */
function CaptureCaption({
  capture,
  onPlay,
  onCaption,
}: {
  capture: CaptureAlt;
  onPlay: () => void;
  onCaption: (caption: string) => void;
}) {
  const [draft, setDraft] = useState(capture.caption);
  useEffect(() => setDraft(capture.caption), [capture.caption]);
  const commit = () => {
    if (draft.trim() !== capture.caption) {
      onCaption(draft);
    }
  };
  return (
    <figcaption className="note-image-caption" contentEditable={false}>
      <button
        className="note-image-play"
        onClick={onPlay}
        title="Play the video from this frame"
        type="button"
      >
        <Icon icon={PlayIcon} size={11} />
        {capture.time}
      </button>
      <input
        aria-label={`Caption for the capture at ${capture.time}`}
        className="note-image-caption-input"
        maxLength={200}
        onBlur={commit}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.currentTarget.blur();
          } else if (event.key === "Escape") {
            setDraft(capture.caption);
            event.currentTarget.blur();
          }
        }}
        placeholder="Add a caption"
        value={draft}
      />
    </figcaption>
  );
}

function NoteImageView({
  node,
  editor,
  selected,
  updateAttributes,
}: NodeViewProps) {
  const { src, alt, title } = node.attrs as {
    src: string;
    alt: string | null;
    title: string | null;
  };
  const storage = (
    editor.storage as unknown as Record<string, { path: string } | undefined>
  ).noteContext;
  const url = useImageUrl(storage?.path ?? "", src);
  const layout = imageLayout(alt, title);
  // A board's picture (`….excalidraw.svg`) shows as a board block.
  const inVault = resolveNoteRelative(storage?.path ?? "", src);
  const board = inVault ? boardOfPicture(inVault) : null;
  // A capture's alt text starts with its time: the play button seeks there.
  const capture = board ? null : readCaptureAlt(alt);
  const wrapper = useRef<HTMLDivElement>(null);
  const viewer = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = wrapper.current;
    const open = () => viewer.current?.showModal();
    el?.addEventListener(OPEN_IMAGE_EVENT, open);
    return () => el?.removeEventListener(OPEN_IMAGE_EVENT, open);
  }, []);

  // Pad a full-width picture to whole lines, so the text after it stays on
  // the rules. (A small one has a fixed height of five lines.)
  useLayoutEffect(() => {
    const el = wrapper.current;
    if (!el || layout === "small") {
      return;
    }
    const snap = () => {
      el.style.paddingBottom = "0px";
      const rest = el.getBoundingClientRect().height % LINE;
      el.style.paddingBottom = rest > 0.5 ? `${LINE - rest}px` : "0px";
    };
    const observer = new ResizeObserver(snap);
    observer.observe(el.firstElementChild ?? el);
    return () => {
      observer.disconnect();
      el.style.paddingBottom = "";
    };
  }, [layout]);

  const play = () => {
    if (capture) {
      activePlayer()?.seek(capture.seconds);
    }
  };

  const picture = (
    // biome-ignore lint/correctness/useImageSize: sizes of pictures in notes aren't known; CSS sets the width
    <img alt={alt ?? ""} draggable={false} loading="lazy" src={url} />
  );

  // A small picture opens full size on click; a full-width one is just shown.
  const media =
    layout === "small" ? (
      <button
        aria-label={`Open ${capture ? `the capture at ${capture.time}` : "the picture"} full size`}
        className="note-image-open"
        contentEditable={false}
        onClick={() => viewer.current?.showModal()}
        type="button"
      >
        {picture}
      </button>
    ) : (
      <div className="note-image-frame">{picture}</div>
    );

  return (
    <NodeViewWrapper
      className="note-image"
      data-drag-handle=""
      data-layout={layout}
      ref={wrapper}
    >
      <figure
        className={cx(
          "note-image-card",
          selected && "note-image-selected",
          !(capture || board) && "note-image-plain"
        )}
      >
        {capture && layout === "small" ? <Paperclip /> : null}
        {board ? <BoardPicture board={board} title={alt ?? "Board"} /> : null}
        {board === null ? media : null}
        {capture ? (
          <CaptureCaption
            capture={capture}
            onCaption={(caption) =>
              updateAttributes({ alt: captureAlt(capture.time, caption) })
            }
            onPlay={play}
          />
        ) : null}
      </figure>
      <dialog
        aria-label={capture ? `Capture at ${capture.time}` : "Picture"}
        className="m-auto max-h-[92vh] max-w-[92vw] bg-transparent p-0 backdrop:bg-black/80"
        contentEditable={false}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            viewer.current?.close();
          }
        }}
        onKeyDown={(event) => event.stopPropagation()}
        ref={viewer}
      >
        <div className="flex flex-col items-center gap-3">
          {/* biome-ignore lint/correctness/useImageSize: shown at its natural size, capped to the window */}
          <img
            alt={alt ?? ""}
            className="border-line-strong max-h-[80vh] max-w-[90vw] rounded-xl border"
            src={url}
          />
          <div className="flex gap-2">
            {capture ? (
              <button
                className="bg-butter text-ink h-9 rounded-full px-4 text-[13px] font-semibold"
                onClick={() => {
                  viewer.current?.close();
                  play();
                }}
                type="button"
              >
                Play from {capture.time}
              </button>
            ) : null}
            <button
              className="border-line-strong text-text h-9 rounded-full border px-4 text-[13px] font-medium"
              onClick={() => viewer.current?.close()}
              type="button"
            >
              Close · Esc
            </button>
          </div>
        </div>
      </dialog>
    </NodeViewWrapper>
  );
}

/** Markdown images, shown from the vault (captures, pasted pictures). */
export const NoteImage = Image.extend({
  addNodeView() {
    return ReactNodeViewRenderer(NoteImageView, {
      // On the block itself, so a small picture floats and the next paragraph wraps.
      attrs: ({ node }) => ({
        "data-layout": imageLayout(
          (node.attrs.alt as string | null) ?? null,
          (node.attrs.title as string | null) ?? null
        ),
      }),
    });
  },
}).configure({ inline: false, allowBase64: false });
