import { useEffect, useMemo, useRef, useState } from "react";
import { useVaultTree } from "@/core/vault/queries";
import { notesIn } from "@/core/vault/tree";

const MAX_SHOWN = 50;

/** "Add to a note": pick the note a board's picture goes into. */
export function NotePicker({
  open,
  onClose,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (path: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const tree = useVaultTree();
  const [filter, setFilter] = useState("");
  const notes = useMemo(() => notesIn(tree.data ?? []), [tree.data]);
  const words = filter.trim().toLowerCase();
  const shown = notes
    .filter((n) => n.path.toLowerCase().includes(words))
    .slice(0, MAX_SHOWN);

  useEffect(() => {
    const dialog = ref.current;
    if (open && dialog && !dialog.open) {
      setFilter("");
      dialog.showModal();
    } else if (!open && dialog?.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      aria-labelledby="note-picker-title"
      className="border-line-strong bg-panel text-text shadow-pop m-auto w-[480px] max-w-[calc(100vw-32px)] rounded-[20px] border p-5 backdrop:bg-black/55 backdrop:backdrop-blur-sm"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      ref={ref}
    >
      <h2
        className="font-display mb-3 text-lg font-semibold"
        id="note-picker-title"
      >
        Add the board to a note
      </h2>
      <input
        aria-label="Find a note"
        className="border-line bg-raised focus:border-aqua mb-3 h-10 w-full rounded-xl border px-3 text-sm outline-none"
        onChange={(e) => setFilter(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && shown[0]) {
            onPick(shown[0].path);
          }
        }}
        placeholder="Find a note…"
        value={filter}
      />
      <ul className="-mx-1 max-h-72 overflow-y-auto">
        {shown.map((note) => (
          <li key={note.path}>
            <button
              className="hover:bg-hover flex w-full flex-col rounded-lg px-3 py-2 text-left"
              onClick={() => onPick(note.path)}
              type="button"
            >
              <span className="text-sm font-medium">{note.title}</span>
              <span className="text-faint text-xs">{note.path}</span>
            </button>
          </li>
        ))}
        {shown.length === 0 ? (
          <li className="text-muted px-3 py-2 text-sm">No note matches.</li>
        ) : null}
      </ul>
      <p className="text-faint mt-3 text-xs">
        The board goes at the end of the note, as a picture that stays in step
        with the board.
      </p>
    </dialog>
  );
}
