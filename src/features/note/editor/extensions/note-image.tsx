import { PlayIcon } from "@hugeicons/core-free-icons";
import { Extension } from "@tiptap/core";
import { Image } from "@tiptap/extension-image";
import type { NodeViewProps } from "@tiptap/react";
import { NodeViewWrapper, ReactNodeViewRenderer } from "@tiptap/react";
import { useEffect, useRef } from "react";
import { vault } from "@/core/platform";
import { resolveNoteRelative } from "@/core/vault/paths";
import { useVaultInfo } from "@/core/vault/queries";
import { parseTime } from "@/core/video/youtube";
import { cx, Icon } from "@/design";
import { activePlayer } from "../../video/player";
import { imageLayout } from "./image-layout";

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

function NoteImageView({ node, editor, selected }: NodeViewProps) {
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
  // A capture's alt text is its time: its play button seeks the video there.
  const seconds = alt ? parseTime(alt) : null;
  const wrapper = useRef<HTMLDivElement>(null);
  const viewer = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = wrapper.current;
    const open = () => viewer.current?.showModal();
    el?.addEventListener(OPEN_IMAGE_EVENT, open);
    return () => el?.removeEventListener(OPEN_IMAGE_EVENT, open);
  }, []);

  const play = () => {
    if (seconds !== null) {
      activePlayer()?.seek(seconds);
    }
  };

  return (
    <NodeViewWrapper
      className="note-image"
      data-drag-handle=""
      data-layout={layout}
      ref={wrapper}
    >
      {layout === "small" ? (
        <button
          aria-label={`Open ${alt ? `the capture at ${alt}` : "the picture"} full size`}
          className="note-image-open"
          contentEditable={false}
          onClick={() => viewer.current?.showModal()}
          type="button"
        >
          {/* biome-ignore lint/correctness/useImageSize: sizes of pictures in notes aren't known; CSS sets the width */}
          <img
            alt={alt ?? ""}
            className={cx(selected && "note-image-selected")}
            draggable={false}
            loading="lazy"
            src={url}
          />
        </button>
      ) : (
        // biome-ignore lint/correctness/useImageSize: sizes of pictures in notes aren't known; CSS caps the width
        <img
          alt={alt ?? ""}
          className={cx(selected && "note-image-selected")}
          draggable={false}
          loading="lazy"
          src={url}
        />
      )}
      {seconds === null ? null : (
        <button
          className="note-image-play"
          contentEditable={false}
          onClick={play}
          title="Play the video from this frame"
          type="button"
        >
          <Icon icon={PlayIcon} size={11} />
          {alt}
        </button>
      )}
      <dialog
        aria-label={alt ? `Capture at ${alt}` : "Picture"}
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
            {seconds === null ? null : (
              <button
                className="bg-butter text-ink h-9 rounded-full px-4 text-[13px] font-semibold"
                onClick={() => {
                  viewer.current?.close();
                  play();
                }}
                type="button"
              >
                Play from {alt}
              </button>
            )}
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
