import {
  ArrowUp02Icon,
  Attachment01Icon,
  Cancel01Icon,
  StopIcon,
} from "@hugeicons/core-free-icons";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { MAX_PICTURES, PICTURE_TYPES } from "@/core/chat/pictures";
import { cx, Icon } from "@/design";

interface ComposerProps {
  /** What sits under the box, left of the hint (the model picker). */
  below: ReactNode;
  /** Why sending is held back right now, if it is. */
  blocked: string | null;
  busy: boolean;
  disabled: boolean;
  onAddFiles: (files: File[]) => void;
  onChange: (text: string) => void;
  onRemovePicture: (index: number) => void;
  onSend: () => void;
  /** Cuts the answer that is streaming short. */
  onStop: () => void;
  pictures: string[];
  value: string;
}

/** The pictures waiting to go, each with a button to take it out. */
function Tray({
  pictures,
  onRemove,
}: {
  pictures: string[];
  onRemove: (index: number) => void;
}) {
  return (
    <ul
      aria-label="Pictures to send"
      className="flex flex-wrap gap-2 px-2 pt-2"
    >
      {pictures.map((src, i) => (
        <li className="relative" key={src.slice(-48) + String(i)}>
          <img
            alt={`Attachment ${i + 1}`}
            className="border-line-strong size-16 rounded-xl border object-cover"
            height={64}
            src={src}
            width={64}
          />
          <button
            aria-label={`Remove picture ${i + 1}`}
            className="bg-panel border-line-strong text-muted hover:text-text absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full border"
            onClick={() => onRemove(i)}
            type="button"
          >
            <Icon icon={Cancel01Icon} size={11} />
          </button>
        </li>
      ))}
    </ul>
  );
}

const imageFiles = (list: FileList | null | undefined) =>
  [...(list ?? [])].filter((f) => f.type.startsWith("image/"));

/**
 * The message box: Enter sends, Shift+Enter starts a new line. Pictures come
 * from the clip button, a paste or a drop. The box grows with the text (CSS
 * `field-sizing`), up to a limit, then scrolls.
 */
export function Composer(props: ComposerProps) {
  const { value, onChange, onSend, busy, disabled, blocked, pictures } = props;
  const ref = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  // Ready to type the next question as soon as one is sent.
  useEffect(() => {
    ref.current?.focus();
  }, []);

  const hasContent = value.trim().length > 0 || pictures.length > 0;
  const canSend = !(busy || disabled || blocked) && hasContent;
  const full = pictures.length >= MAX_PICTURES;

  return (
    <div>
      {/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: a drop target for pictures; the clip button does the same from the keyboard */}
      <form
        className={cx(
          "bg-raised rounded-[20px] border transition-colors duration-(--dur)",
          dragging
            ? "border-aqua border-dashed"
            : "border-line-strong focus-within:border-aqua"
        )}
        onDragLeave={() => setDragging(false)}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
            setDragging(true);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          props.onAddFiles(imageFiles(e.dataTransfer.files));
        }}
        onSubmit={(e) => {
          e.preventDefault();
          if (canSend) {
            onSend();
          }
        }}
      >
        {pictures.length > 0 ? (
          <Tray onRemove={props.onRemovePicture} pictures={pictures} />
        ) : null}
        <div className="flex items-end gap-1.5 p-2">
          <button
            aria-label="Add pictures"
            className="text-muted hover:bg-hover hover:text-text grid size-9 shrink-0 place-items-center rounded-full disabled:opacity-40"
            disabled={disabled || full}
            onClick={() => fileInput.current?.click()}
            title={
              full
                ? `Up to ${MAX_PICTURES} pictures`
                : "Add pictures (or paste, or drop)"
            }
            type="button"
          >
            <Icon icon={Attachment01Icon} size={17} />
          </button>
          <input
            accept={PICTURE_TYPES.join(",")}
            className="hidden"
            multiple
            onChange={(e) => {
              props.onAddFiles(imageFiles(e.target.files));
              e.target.value = "";
            }}
            ref={fileInput}
            type="file"
          />
          <textarea
            aria-label="Message"
            className="placeholder:text-faint field-sizing-content max-h-[220px] min-h-[24px] flex-1 resize-none bg-transparent py-1.5 text-[15px] leading-6 outline-none"
            disabled={disabled}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                if (canSend) {
                  onSend();
                }
              }
            }}
            onPaste={(e) => {
              const files = imageFiles(e.clipboardData.files);
              if (files.length > 0) {
                e.preventDefault();
                props.onAddFiles(files);
              }
            }}
            placeholder="Ask anything, or paste a picture"
            ref={ref}
            rows={1}
            value={value}
          />
          {busy ? (
            <button
              aria-label="Stop"
              className="bg-text text-ink grid size-9 shrink-0 place-items-center rounded-full"
              onClick={props.onStop}
              title="Stop the answer here"
              type="button"
            >
              <Icon icon={StopIcon} size={15} />
            </button>
          ) : (
            <button
              aria-label="Send"
              className={cx(
                "grid size-9 shrink-0 place-items-center rounded-full transition-opacity duration-(--dur)",
                canSend ? "bg-aqua text-ink" : "bg-hover text-faint"
              )}
              disabled={!canSend}
              title={blocked ?? "Send (Enter)"}
              type="submit"
            >
              <Icon icon={ArrowUp02Icon} size={17} />
            </button>
          )}
        </div>
      </form>
      <div className="mt-1.5 flex items-center gap-3">
        {props.below}
        <p
          className={cx(
            "ml-auto text-[11px]",
            blocked ? "text-coral" : "text-faint"
          )}
        >
          {blocked ?? "Enter to send, Shift+Enter for a new line"}
        </p>
      </div>
    </div>
  );
}
