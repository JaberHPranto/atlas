import { useCallback, useState } from "react";

const KEY = "atlas.explorer.expanded.v1";

function load(): Set<string> {
  try {
    const raw = localStorage.getItem(KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

function persist(set: Set<string>) {
  try {
    localStorage.setItem(KEY, JSON.stringify([...set]));
  } catch {
    // Storage can be unavailable; expanded folders just won't be remembered.
  }
}

/** Which folders are open, remembered between launches. */
export function useExpanded() {
  const [expanded, setExpanded] = useState<Set<string>>(load);

  const update = useCallback((fn: (next: Set<string>) => void) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      fn(next);
      persist(next);
      return next;
    });
  }, []);

  return { expanded, update };
}
