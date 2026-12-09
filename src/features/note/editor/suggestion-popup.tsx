import {
  autoUpdate,
  computePosition,
  flip,
  offset,
  shift,
} from "@floating-ui/dom";
import { ReactRenderer } from "@tiptap/react";
import type {
  SuggestionKeyDownProps,
  SuggestionOptions,
  SuggestionProps,
} from "@tiptap/suggestion";
import type { ComponentType, ReactNode, Ref } from "react";
import { useEffect, useImperativeHandle, useRef, useState } from "react";
import { cx } from "@/design";

/** What a suggestion list exposes so the editor can forward arrow keys to it. */
export interface SuggestionListHandle {
  onKeyDown: (event: KeyboardEvent) => boolean;
}

interface SuggestionListProps<T> {
  /** Lay items out as a grid (emoji) instead of a list. */
  columns?: number;
  /** Picks an item: inserts it where the trigger was typed. */
  command: (item: T) => void;
  empty: string;
  itemKey: (item: T) => string;
  items: T[];
  label: string;
  ref?: Ref<SuggestionListHandle>;
  renderItem: (item: T, active: boolean) => ReactNode;
}

/** Keyboard-driven list for suggestion popups: arrows move, Enter/Tab pick, Escape closes. */
export function SuggestionList<T>({
  items,
  command,
  renderItem,
  itemKey,
  empty,
  label,
  columns,
  ref,
}: SuggestionListProps<T>) {
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  // A new query means a new list: start from the top.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when the items change
  useEffect(() => setActive(0), [items]);

  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);

  useImperativeHandle(ref, () => ({
    onKeyDown: (event) => {
      const step = columns ?? 1;
      const move = (delta: number) => {
        if (items.length > 0) {
          setActive((i) => (i + delta + items.length) % items.length);
        }
        return true;
      };
      switch (event.key) {
        case "ArrowDown":
          return move(step);
        case "ArrowUp":
          return move(-step);
        case "ArrowRight":
          return columns ? move(1) : false;
        case "ArrowLeft":
          return columns ? move(-1) : false;
        case "Enter":
        case "Tab": {
          const item = items[active];
          if (item) {
            command(item);
            return true;
          }
          return false;
        }
        default:
          return false;
      }
    },
  }));

  return (
    <div
      aria-label={label}
      className="border-line-strong bg-glass shadow-pop max-h-[320px] w-[300px] overflow-y-auto rounded-[14px] border p-1.5 backdrop-blur-xl"
      ref={listRef}
      role="listbox"
    >
      {items.length === 0 ? (
        <div className="text-faint px-2.5 py-2 text-xs">{empty}</div>
      ) : (
        <div
          className={columns ? "grid gap-0.5" : "flex flex-col gap-0.5"}
          style={
            columns
              ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }
              : undefined
          }
        >
          {items.map((item, index) => (
            <button
              aria-selected={index === active}
              className={cx(
                "rounded-lg text-left outline-none",
                index === active ? "bg-hover" : "hover:bg-hover/60"
              )}
              data-index={index}
              key={itemKey(item)}
              onClick={() => command(item)}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(index)}
              role="option"
              type="button"
            >
              {renderItem(item, index === active)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Builds TipTap suggestion `render` callbacks that mount `Component` in a
 * floating popup under the caret and keep it positioned while typing.
 */
export function popupRenderer<I, P extends object>(
  Component: ComponentType<P & { ref?: Ref<SuggestionListHandle> }>,
  toProps: (props: SuggestionProps<I>) => P
): SuggestionOptions<I>["render"] {
  return () => {
    let renderer: ReactRenderer<SuggestionListHandle, P> | null = null;
    let element: HTMLDivElement | null = null;
    let stopAutoUpdate: (() => void) | null = null;
    let anchor: SuggestionProps<I>["clientRect"] = null;

    const place = () => {
      const rect = anchor?.();
      if (!(element && rect)) {
        return;
      }
      const virtual = { getBoundingClientRect: () => rect };
      computePosition(virtual, element, {
        placement: "bottom-start",
        middleware: [offset(8), flip(), shift({ padding: 8 })],
      }).then(({ x, y }) => {
        if (element) {
          element.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
        }
      });
    };

    return {
      onStart: (props) => {
        anchor = props.clientRect;
        renderer = new ReactRenderer(Component, {
          props: toProps(props),
          editor: props.editor,
        });
        element = document.createElement("div");
        element.className = "fixed top-0 left-0 z-50";
        element.append(renderer.element);
        document.body.append(element);
        const reference = props.decorationNode;
        stopAutoUpdate = reference
          ? autoUpdate(reference, element, place)
          : null;
        place();
      },
      onUpdate: (props) => {
        anchor = props.clientRect;
        renderer?.updateProps(toProps(props));
        place();
      },
      onKeyDown: (props: SuggestionKeyDownProps) => {
        if (props.event.key === "Escape") {
          return false;
        }
        return renderer?.ref?.onKeyDown(props.event) ?? false;
      },
      onExit: () => {
        stopAutoUpdate?.();
        renderer?.destroy();
        element?.remove();
        renderer = null;
        element = null;
      },
    };
  };
}
