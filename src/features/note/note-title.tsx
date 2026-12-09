import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { flushPendingSaves } from "@/core/vault/pending-saves";
import { useRenameEntry } from "@/core/vault/queries";
import { cx } from "@/design";

interface NoteTitleProps {
  /** Smaller, for the narrow note column beside a video. */
  compact?: boolean;
  path: string;
  title: string;
}

/**
 * Editable note title. Committing (Enter, or leaving the field) renames the
 * file and its frontmatter title together, then follows the note to its new path.
 * Enter or Arrow Down at the end moves into the body.
 */
export function NoteTitle({ path, title, compact = false }: NoteTitleProps) {
  const navigate = useNavigate();
  const rename = useRenameEntry();
  const [value, setValue] = useState(title);
  const [error, setError] = useState<string>();
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => setValue(title), [title]);

  // Grow with the text instead of scrolling.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure whenever the text changes
  useEffect(() => {
    const el = ref.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    }
  }, [value]);

  const focusBody = () =>
    document.querySelector<HTMLElement>(".atlas-prose")?.focus();

  const commit = async () => {
    const next = (ref.current?.value ?? value).replace(/\s+/gu, " ").trim();
    if (!next || next === title) {
      setValue(title);
      return;
    }
    try {
      await flushPendingSaves();
      const newPath = await rename.mutateAsync({ path, newName: next });
      setError(undefined);
      if (newPath !== path) {
        navigate({ to: "/note/$", params: { _splat: newPath }, replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div>
      <textarea
        aria-invalid={Boolean(error)}
        aria-label="Note title"
        className={cx(
          "font-display text-text placeholder:text-faint block w-full resize-none overflow-hidden bg-transparent font-semibold outline-none",
          compact
            ? "text-[30px] leading-[37px] tracking-[-0.02em]"
            : "text-[40px] leading-[48px] tracking-[-0.03em]"
        )}
        onBlur={commit}
        onChange={(e) => {
          setValue(e.target.value);
          setError(undefined);
        }}
        onKeyDown={(e) => {
          const atEnd =
            e.currentTarget.selectionStart === e.currentTarget.value.length;
          if (e.key === "Enter" || (e.key === "ArrowDown" && atEnd)) {
            e.preventDefault();
            focusBody();
          } else if (e.key === "Escape") {
            setValue(title);
            focusBody();
          }
        }}
        placeholder="Untitled"
        ref={ref}
        rows={1}
        spellCheck={false}
        value={value}
      />
      {error ? (
        <p className="text-coral mt-1 text-xs" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
