import type { ReactNode } from "react";
import { useEffect, useRef } from "react";
import { Button } from "./button";

interface ConfirmDialogProps {
  children: ReactNode;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
  open: boolean;
  title: string;
}

/** A modal confirmation built on <dialog>, so focus trapping and Escape come for free. */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) {
      return;
    }
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      aria-labelledby="confirm-title"
      className="border-line-strong bg-panel text-text shadow-pop m-auto w-[400px] rounded-[20px] border p-6 backdrop:bg-black/55 backdrop:backdrop-blur-sm"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      ref={ref}
    >
      <h2 className="font-display text-xl font-semibold" id="confirm-title">
        {title}
      </h2>
      <div className="text-muted mt-2 text-sm leading-relaxed">{children}</div>
      <div className="mt-6 flex justify-end gap-2.5">
        <Button onClick={onCancel} variant="ghost">
          Cancel
        </Button>
        <Button autoFocus onClick={onConfirm} tone="coral">
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}
