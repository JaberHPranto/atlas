import { Add01Icon } from "@hugeicons/core-free-icons";
import type { ReactNode } from "react";
import { useRef, useState } from "react";
import { expandDue } from "@/core/tasks/due";
import { Icon, Kbd } from "@/design";

/**
 * The add-a-task bar. Enter adds the line; end it with `@today`, `@tomorrow`
 * or `@2026-12-18` to give it a due date. `picker` sits at the right, for a
 * project choice.
 */
export function AddTask({
  label,
  onAdd,
  picker,
}: {
  label: string;
  onAdd: (text: string) => Promise<unknown>;
  picker?: ReactNode;
}) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);

  const submit = async () => {
    const input = ref.current;
    const text = input?.value.trim() ?? "";
    if (!(input && text) || busy) {
      return;
    }
    setBusy(true);
    try {
      await onAdd(expandDue(text));
      input.value = "";
      setError(undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <label className="bg-raised border-line-strong focus-within:border-aqua/60 flex h-12 items-center gap-3 rounded-full border pr-2 pl-[18px]">
        <span className="text-aqua">
          <Icon icon={Add01Icon} size={16} />
        </span>
        <input
          aria-label={label}
          className="placeholder:text-muted min-w-0 flex-1 bg-transparent text-[15px] outline-none"
          onChange={() => setError(undefined)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              submit();
            }
          }}
          placeholder={label}
          ref={ref}
          title="End with @today, @tomorrow or @2026-12-18 for a due date"
        />
        {picker}
        <Kbd>Enter</Kbd>
      </label>
      {error ? (
        <p className="text-coral mt-2 pl-4 text-xs" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
