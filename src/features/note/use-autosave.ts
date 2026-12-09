import { useEffect, useMemo, useRef, useState } from "react";
import { debounce } from "@/core/debounce";
import { registerPendingSave } from "@/core/vault/pending-saves";

export type SaveStatus = "idle" | "pending" | "saving" | "saved" | "error";

/**
 * Saves `value` a moment after typing stops, immediately when the note is left
 * (unmount), and on demand before the explorer renames or moves the note, so
 * nothing typed is ever lost.
 */
export function useAutosave(
  save: (value: string) => Promise<unknown>,
  delayMs = 600
) {
  const [status, setStatus] = useState<SaveStatus>("idle");
  const saveRef = useRef(save);
  saveRef.current = save;
  const inflight = useRef<Promise<unknown>>(Promise.resolve());

  const debounced = useMemo(
    () =>
      debounce((value: string) => {
        setStatus("saving");
        const attempt = saveRef.current(value).then(
          () => setStatus("saved"),
          () => setStatus("error")
        );
        inflight.current = attempt;
      }, delayMs),
    [delayMs]
  );

  useEffect(() => {
    const unregister = registerPendingSave(async () => {
      debounced.flush();
      await inflight.current;
    });
    return () => {
      unregister();
      debounced.flush();
    };
  }, [debounced]);

  const queue = (value: string) => {
    setStatus("pending");
    debounced(value);
  };

  return { status, queue };
}
