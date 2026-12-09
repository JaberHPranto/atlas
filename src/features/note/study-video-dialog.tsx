import { PlayIcon } from "@hugeicons/core-free-icons";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { TreeNode } from "@/core/platform";
import { onStudyVideoRequest } from "@/core/ui/requests";
import {
  useCreateVideoNote,
  useVaultTree,
  useVideoLookup,
} from "@/core/vault/queries";
import { videoId } from "@/core/video/youtube";
import { Button, Icon } from "@/design";

/** Every folder path in the tree, depth-first, for the "Save in" picker. */
function folderPaths(nodes: TreeNode[]): string[] {
  return nodes.flatMap((n) =>
    n.type === "folder" ? [n.path, ...folderPaths(n.children)] : []
  );
}

/**
 * "Study a video": paste a YouTube link, check the title, pick a folder. The
 * new note opens beside the player. Opened from home, the palette, or by
 * pasting a link (via `requestStudyVideo`).
 */
export function StudyVideoDialog() {
  const ref = useRef<HTMLDialogElement>(null);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState<string | null>(null);
  const [folder, setFolder] = useState("");
  const tree = useVaultTree();
  const lookup = useVideoLookup(url);
  const create = useCreateVideoNote();
  const id = videoId(url);
  const shownTitle = title ?? lookup.data?.title ?? "";

  useEffect(
    () =>
      onStudyVideoRequest(() => {
        setUrl("");
        setTitle(null);
        create.reset();
        setOpen(true);
      }),
    [create.reset]
  );

  useEffect(() => {
    const dialog = ref.current;
    if (open && dialog && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog?.open) {
      dialog.close();
    }
  }, [open]);

  const submit = async () => {
    if (!id) {
      return;
    }
    const note = await create.mutateAsync({ folder, url, title: shownTitle });
    setOpen(false);
    navigate({ to: "/note/$", params: { _splat: note.path } });
  };

  return (
    <dialog
      aria-labelledby="study-title"
      className="border-line-strong bg-panel text-text shadow-pop m-auto w-[520px] max-w-[calc(100vw-32px)] rounded-[20px] border p-6 backdrop:bg-black/55 backdrop:backdrop-blur-sm"
      onCancel={(e) => {
        e.preventDefault();
        setOpen(false);
      }}
      ref={ref}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <h2
          className="font-display flex items-center gap-2 text-xl font-semibold"
          id="study-title"
        >
          <Icon className="text-aqua" icon={PlayIcon} size={20} />
          Study a video
        </h2>
        <p className="text-muted mt-1 text-sm">
          The video plays beside your note. Alt+T drops a timestamp.
        </p>

        <label
          className="mt-5 block text-[13px] font-medium"
          htmlFor="study-url"
        >
          YouTube link
        </label>
        <input
          aria-invalid={url.trim() !== "" && !id}
          autoFocus
          className="border-line-strong bg-window focus:border-aqua aria-invalid:border-coral mt-1.5 h-10 w-full rounded-xl border px-3 text-[14px] outline-none"
          id="study-url"
          onChange={(e) => {
            setUrl(e.target.value);
            setTitle(null);
          }}
          placeholder="https://www.youtube.com/watch?v=…"
          value={url}
        />
        {url.trim() !== "" && !id ? (
          <p className="text-coral mt-1 text-xs">
            That doesn't look like a YouTube video link.
          </p>
        ) : null}

        <label
          className="mt-4 block text-[13px] font-medium"
          htmlFor="study-title-input"
        >
          Note title
        </label>
        <input
          className="border-line-strong bg-window focus:border-aqua mt-1.5 h-10 w-full rounded-xl border px-3 text-[14px] outline-none"
          id="study-title-input"
          onChange={(e) => setTitle(e.target.value)}
          placeholder={
            lookup.isFetching ? "Looking up the title…" : "Name this note"
          }
          value={shownTitle}
        />
        {lookup.data?.channel ? (
          <p className="text-faint mt-1 text-xs">by {lookup.data.channel}</p>
        ) : null}

        <label
          className="mt-4 block text-[13px] font-medium"
          htmlFor="study-folder"
        >
          Save in
        </label>
        <select
          className="border-line-strong bg-window focus:border-aqua mt-1.5 h-10 w-full rounded-xl border px-3 text-[14px] outline-none"
          id="study-folder"
          onChange={(e) => setFolder(e.target.value)}
          value={folder}
        >
          <option value="">Library (top level)</option>
          {folderPaths(tree.data ?? []).map((path) => (
            <option key={path} value={path}>
              {path}
            </option>
          ))}
        </select>

        {create.isError ? (
          <p className="text-coral mt-3 text-xs" role="alert">
            {create.error.message}
          </p>
        ) : null}

        <div className="mt-6 flex justify-end gap-2.5">
          <Button onClick={() => setOpen(false)} type="button" variant="ghost">
            Cancel
          </Button>
          <Button disabled={!id || create.isPending} type="submit">
            Start studying
          </Button>
        </div>
      </form>
    </dialog>
  );
}
