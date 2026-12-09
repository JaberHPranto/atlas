import { useEffect, useMemo, useRef, useState } from "react";
import { debounce } from "@/core/debounce";

export type SaveStatus = "idle" | "pending" | "saving" | "saved" | "error";

/**
 * Saves `value` a moment after typing stops, and immediately when the note is
 * left (unmount), so nothing typed is ever lost.
 */
export function useAutosave(
  save: (value: string) => Promise<unknown>,
  delayMs = 600
) {
  const [status, setStatus] = useState<SaveStatus>("idle");
  const saveRef = useRef(save);
  saveRef.current = save;

  const debounced = useMemo(
    () =>
      debounce((value: string) => {
        setStatus("saving");
        saveRef.current(value).then(
          () => setStatus("saved"),
          () => setStatus("error")
        );
      }, delayMs),
    [delayMs]
  );

  useEffect(() => () => debounced.flush(), [debounced]);

  const queue = (value: string) => {
    setStatus("pending");
    debounced(value);
  };

  return { status, queue, flush: debounced.flush };
}
