import { ArrowUp02Icon } from "@hugeicons/core-free-icons";
import { useEffect, useRef } from "react";
import { cx, Icon } from "@/design";

interface ComposerProps {
  busy: boolean;
  disabled: boolean;
  onChange: (text: string) => void;
  onSend: () => void;
  value: string;
}

/**
 * The message box: Enter sends, Shift+Enter starts a new line. It grows with
 * the text (CSS `field-sizing`), up to a limit, then scrolls.
 */
export function Composer({
  value,
  onChange,
  onSend,
  busy,
  disabled,
}: ComposerProps) {
  const ref = useRef<HTMLTextAreaElement>(null);

  // Ready to type again once an answer is in.
  useEffect(() => {
    if (!busy) {
      ref.current?.focus();
    }
  }, [busy]);

  const canSend = !(busy || disabled) && value.trim().length > 0;

  return (
    <form
      className="border-line-strong bg-raised focus-within:border-aqua flex items-end gap-2 rounded-[20px] border p-2 pl-4 transition-colors duration-(--dur)"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSend) {
          onSend();
        }
      }}
    >
      <textarea
        aria-label="Message"
        className="placeholder:text-faint field-sizing-content max-h-[220px] min-h-[24px] flex-1 resize-none bg-transparent py-1.5 text-[15px] leading-6 outline-none"
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (canSend) {
              onSend();
            }
          }
        }}
        placeholder="Ask anything, or ask to explain something"
        ref={ref}
        rows={1}
        value={value}
      />
      <button
        aria-label="Send"
        className={cx(
          "grid size-9 shrink-0 place-items-center rounded-full transition-opacity duration-(--dur)",
          canSend ? "bg-aqua text-ink" : "bg-hover text-faint"
        )}
        disabled={!canSend}
        title="Send (Enter)"
        type="submit"
      >
        <Icon icon={ArrowUp02Icon} size={17} />
      </button>
    </form>
  );
}
