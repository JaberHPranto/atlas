import { AiMagicIcon } from "@hugeicons/core-free-icons";
import { Link } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useAiStatus } from "@/core/ai/queries";
import type { NoteAction } from "@/core/platform/types";
import { cx, Icon } from "@/design";
import type { AiSession } from "./use-ai-session";

const ACTIONS: { action: NoteAction; label: string; note: string }[] = [
  {
    action: "cleanUp",
    label: "Clean up",
    note: "Fix typos, tidy lists, keep your words",
  },
  { action: "summarize", label: "Summarize", note: "A short summary on top" },
  {
    action: "diagram",
    label: "Diagram from note",
    note: "A Mermaid diagram of what it describes",
  },
];

/** The header's AI button (Ctrl J, in its tooltip) and its menu of note actions. */
export function AiMenu({
  session,
  selection,
}: {
  session: AiSession;
  /** Whether text is selected, so the actions work on just that part. */
  selection: boolean;
}) {
  const [open, setOpen] = useState(false);
  const status = useAiStatus();
  const ready = status.data?.ready ?? false;
  const box = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey && !event.shiftKey && event.code === "KeyJ") {
        event.preventDefault();
        if (!session.busy) {
          setOpen((current) => !current);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [session.busy]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointer = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointer, true);
    return () => window.removeEventListener("pointerdown", onPointer, true);
  }, [open]);

  useLayoutEffect(() => {
    if (open) {
      menu.current
        ?.querySelector<HTMLButtonElement>("[role=menuitem]:not([disabled])")
        ?.focus({ preventScroll: true });
    }
  }, [open]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    const items = [
      ...(menu.current?.querySelectorAll<HTMLButtonElement>(
        "[role=menuitem]:not([disabled])"
      ) ?? []),
    ];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      items[(index + step + items.length) % items.length]?.focus();
    }
  };

  const pick = (action: NoteAction) => {
    setOpen(false);
    session.run(action);
  };

  return (
    <div className="relative" ref={box}>
      <button
        aria-expanded={open}
        aria-haspopup="menu"
        className={cx(
          "flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-semibold transition-colors duration-(--dur) disabled:opacity-45",
          open ? "bg-hover text-text" : "text-muted hover:text-text"
        )}
        disabled={session.busy}
        onClick={() => setOpen((current) => !current)}
        title="AI actions for this note (Ctrl J)"
        type="button"
      >
        <Icon className="text-aqua" icon={AiMagicIcon} size={14} />
        AI
      </button>
      {open ? (
        <div
          aria-label="AI"
          className="border-line-strong bg-raised absolute top-10 right-0 z-30 w-76 rounded-2xl border p-1.5 shadow-[0_18px_40px_rgb(0_0_0/0.45)]"
          onKeyDown={onKeyDown}
          ref={menu}
          role="menu"
        >
          <div className="text-faint px-2.5 pt-2 pb-1.5 text-[11px] font-semibold tracking-[0.08em] uppercase">
            {selection ? "Selected text" : "Whole note"}
          </div>
          {ACTIONS.map((item) => (
            <button
              className="hover:bg-hover focus-visible:bg-hover block w-full rounded-[10px] px-2.5 py-2 text-left outline-none disabled:opacity-45"
              disabled={!ready}
              key={item.action}
              onClick={() => pick(item.action)}
              role="menuitem"
              type="button"
            >
              <span className="block text-[13.5px] font-medium">
                {item.label}
              </span>
              <span className="text-muted block text-xs">{item.note}</span>
            </button>
          ))}
          <div className="border-line text-faint mx-1 mt-1.5 border-t px-1.5 pt-2 pb-1 text-xs">
            {ready ? (
              "Select text first to work on just that part."
            ) : (
              <>
                AI isn't set up yet.{" "}
                <Link className="text-aqua underline" to="/settings">
                  Open Settings
                </Link>
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
