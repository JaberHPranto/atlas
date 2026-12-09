import { PlayIcon } from "@hugeicons/core-free-icons";
import { Extension } from "@tiptap/core";
import { Image } from "@tiptap/extension-image";
import type { NodeViewProps } from "@tiptap/react";
import { NodeViewWrapper, ReactNodeViewRenderer } from "@tiptap/react";
import { vault } from "@/core/platform";
import { resolveNoteRelative } from "@/core/vault/paths";
import { useVaultInfo } from "@/core/vault/queries";
import { parseTime } from "@/core/video/youtube";
import { cx, Icon } from "@/design";
import { activePlayer } from "../../video/player";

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
  // A capture's alt text is its time: its play button seeks the video there.
  const seconds = alt ? parseTime(alt) : null;
  return (
    <NodeViewWrapper className="note-image" data-drag-handle="">
      {/* biome-ignore lint/correctness/useImageSize: sizes of pictures in notes aren't known; CSS caps the width */}
      <img
        alt={alt ?? ""}
        className={cx(selected && "note-image-selected")}
        draggable={false}
        loading="lazy"
        src={url}
        title={title ?? undefined}
      />
      {seconds === null ? null : (
        <button
          className="note-image-play"
          contentEditable={false}
          onClick={() => activePlayer()?.seek(seconds)}
          title="Play the video from this frame"
          type="button"
        >
          <Icon icon={PlayIcon} size={11} />
          {alt}
        </button>
      )}
    </NodeViewWrapper>
  );
}

/** Markdown images, shown from the vault (captures, pasted pictures). */
export const NoteImage = Image.extend({
  addNodeView() {
    return ReactNodeViewRenderer(NoteImageView);
  },
}).configure({ inline: false, allowBase64: false });
