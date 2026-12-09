import { Tick02Icon } from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cx } from "../cx";
import { Icon } from "./icon";
import { Kbd } from "./pill";

export type MenuItem =
  | {
      label: string;
      icon?: IconSvgElement;
      shortcut?: string;
      danger?: boolean;
      disabled?: boolean;
      /** A choice that is on now (a radio-style option): shows a tick. */
      checked?: boolean;
      onSelect: () => void;
    }
  | "separator";

interface ContextMenuProps {
  items: MenuItem[];
  label: string;
  onClose: () => void;
  x: number;
  y: number;
}

/**
 * A floating context menu at a pointer position. Arrow keys move, Enter picks,
 * Escape or a click outside closes. It keeps itself inside the window.
 */
export function ContextMenu({ x, y, items, onClose, label }: ContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });
  const actionable = items.filter((i) => i !== "separator" && !i.disabled);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) {
      return;
    }
    const rect = el.getBoundingClientRect();
    setPos({
      x: Math.min(x, window.innerWidth - rect.width - 8),
      y: Math.min(y, window.innerHeight - rect.height - 8),
    });
    el.querySelector<HTMLButtonElement>(
      "[role=menuitem]:not([disabled])"
    )?.focus();
  }, [x, y]);

  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) {
        onClose();
      }
    };
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    const buttons = [
      ...(ref.current?.querySelectorAll<HTMLButtonElement>(
        "[role=menuitem]:not([disabled])"
      ) ?? []),
    ];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      buttons[(index + step + buttons.length) % buttons.length]?.focus();
    }
  };

  return (
    <div
      aria-label={label}
      className="border-line-strong bg-glass shadow-pop fixed z-50 min-w-[220px] rounded-[14px] border p-1.5 backdrop-blur-xl"
      onKeyDown={onKeyDown}
      ref={ref}
      role="menu"
      style={{ left: pos.x, top: pos.y }}
    >
      {items.map((item, i) => {
        if (item === "separator") {
          const before = items[i - 1];
          return (
            <hr
              className="border-line my-1 border-0 border-t"
              key={`after-${before === "separator" || !before ? i : before.label}`}
            />
          );
        }
        return (
          <button
            className={cx(
              "flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] outline-none focus:bg-hover disabled:opacity-40",
              item.danger ? "text-coral" : "text-text"
            )}
            disabled={item.disabled}
            key={item.label}
            onClick={() => {
              onClose();
              item.onSelect();
            }}
            role="menuitem"
            type="button"
          >
            {item.icon ? (
              <Icon icon={item.icon} size={15} />
            ) : (
              <span className="w-[15px]" />
            )}
            <span className="flex-1">{item.label}</span>
            {item.shortcut ? <Kbd>{item.shortcut}</Kbd> : null}
            {item.checked ? (
              <Icon className="text-aqua" icon={Tick02Icon} size={15} />
            ) : null}
          </button>
        );
      })}
      {actionable.length === 0 ? (
        <div className="text-faint px-2.5 py-1.5 text-xs">
          Nothing to do here
        </div>
      ) : null}
    </div>
  );
}
