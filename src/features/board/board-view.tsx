import { Download04Icon, NoteAddIcon } from "@hugeicons/core-free-icons";
import { useNavigate } from "@tanstack/react-router";
import { lazy, Suspense, useState } from "react";
import { resolvedTheme, useUiPref } from "@/core/ui/prefs";
import { useAddBoardToNote, useBoardScene } from "@/core/vault/queries";
import type { SaveStatus } from "@/core/vault/use-autosave";
import { Icon, SaveIndicator } from "@/design";
import type { BoardActions } from "./board-canvas";
import { NotePicker } from "./note-picker";

const BOARD_EXT = /\.excalidraw$/u;

const BoardCanvas = lazy(() => import("./board-canvas"));

/** The theme on screen, following the "system" choice too. */
function useScreenTheme() {
  useUiPref("theme");
  return resolvedTheme();
}

/** Downloads `blob` as a file named `name`. */
function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Centred quiet text while the board loads or can't. */
function BoardMessage({ children }: { children: string }) {
  return (
    <div className="text-muted grid size-full place-items-center text-sm">
      {children}
    </div>
  );
}

/** The board body: Excalidraw once the scene is read. */
export function BoardSurface({
  path,
  onReady,
  onStatus,
}: {
  path: string;
  onReady?: (actions: BoardActions) => void;
  onStatus?: (status: SaveStatus) => void;
}) {
  const scene = useBoardScene(path);
  const theme = useScreenTheme();
  if (scene.isPending) {
    return <BoardMessage>Opening the board…</BoardMessage>;
  }
  if (scene.isError) {
    return (
      <BoardMessage>{`Couldn't open the board: ${scene.error.message}`}</BoardMessage>
    );
  }
  return (
    <Suspense fallback={<BoardMessage>Opening the board…</BoardMessage>}>
      <BoardCanvas
        onReady={onReady}
        onStatus={onStatus}
        path={path}
        scene={scene.data}
        theme={theme}
      />
    </Suspense>
  );
}

/** A board on its own page: `/board/<path>.excalidraw`. */
export function BoardView({ path }: { path: string }) {
  const navigate = useNavigate();
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [actions, setActions] = useState<BoardActions | null>(null);
  const [picking, setPicking] = useState(false);
  const addToNote = useAddBoardToNote();

  const parts = path.split("/");
  const title = (parts.pop() ?? path).replace(BOARD_EXT, "");

  const exportPng = async () => {
    const blob = await actions?.exportPng();
    if (blob) {
      download(blob, `${title}.png`);
    }
  };

  const pick = async (notePath: string) => {
    setPicking(false);
    // The note shows the board's picture, so the latest must be on disk first.
    await actions?.saveNow();
    await addToNote.mutateAsync({ notePath, boardPath: path, title });
    navigate({ to: "/note/$", params: { _splat: notePath } });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="border-line flex h-16 shrink-0 items-center gap-2.5 border-b px-6 text-[13.5px]">
        {parts.map((part) => (
          <span className="text-faint" key={part}>
            {part} <span className="px-1">/</span>
          </span>
        ))}
        <span className="font-semibold">{title}</span>
        <span className="flex-1" />
        {addToNote.isError ? (
          <span className="text-coral text-xs" role="alert">
            Couldn't add it: {addToNote.error.message}
          </span>
        ) : null}
        <SaveIndicator status={status} />
        <button
          className="border-line-strong hover:bg-hover flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-medium disabled:opacity-50"
          disabled={!actions}
          onClick={exportPng}
          type="button"
        >
          <Icon icon={Download04Icon} size={15} />
          Export PNG
        </button>
        <button
          className="bg-butter text-ink flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold disabled:opacity-50"
          disabled={!actions || addToNote.isPending}
          onClick={() => setPicking(true)}
          type="button"
        >
          <Icon icon={NoteAddIcon} size={15} />
          Add to a note
        </button>
      </header>
      <div className="relative min-h-0 flex-1">
        <BoardSurface onReady={setActions} onStatus={setStatus} path={path} />
      </div>
      <NotePicker
        onClose={() => setPicking(false)}
        onPick={pick}
        open={picking}
      />
    </div>
  );
}
