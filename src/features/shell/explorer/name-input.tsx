import { useEffect, useRef, useState } from "react";

interface NameInputProps {
  initial: string;
  label: string;
  onCancel: () => void;
  /** Resolves to an error message to show, or undefined when the name was accepted. */
  onCommit: (name: string) => Promise<string | undefined>;
}

/** VS Code-style inline name field: Enter or blur commits, Escape cancels. */
export function NameInput({
  initial,
  label,
  onCommit,
  onCancel,
}: NameInputProps) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string>();
  const busy = useRef<boolean>(false);
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const commit = async () => {
    if (busy.current) {
      return;
    }
    // Read the DOM value: a fast Enter can arrive before React re-renders with the last keys.
    const name = (ref.current?.value ?? value).trim();
    if (!name) {
      onCancel();
      return;
    }
    busy.current = true;
    const problem = await onCommit(name);
    busy.current = false;
    if (problem) {
      setError(problem);
      ref.current?.focus();
    }
  };

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <input
        aria-invalid={Boolean(error)}
        aria-label={label}
        className="border-aqua bg-window text-text h-6 min-w-0 rounded-md border px-1.5 text-[13px] outline-none"
        onBlur={commit}
        onChange={(e) => {
          setValue(e.target.value);
          setError(undefined);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          }
        }}
        ref={ref}
        spellCheck={false}
        value={value}
      />
      {error ? (
        <span
          className="mt-1 rounded-md bg-(--soft-coral) px-1.5 py-1 text-[11.5px] text-(--on-soft-coral)"
          role="alert"
        >
          {error}
        </span>
      ) : null}
    </div>
  );
}
